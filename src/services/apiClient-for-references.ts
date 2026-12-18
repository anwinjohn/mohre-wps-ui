import {
  secureLocalStorageGet,
  secureLocalStorageRemove,
  secureLocalStorageSet,
} from './secureStorage';

export {
  secureLocalStorageGet,
  secureLocalStorageRemove,
  secureLocalStorageSet,
} from './secureStorage';

export interface ApiClientConfig {
  baseUrl?: string;
  serverPublicKey?: string;
  clientId?: string;
  validateTls?: boolean;
  timeoutMs?: number;
  retries?: number;
  demoMode?: boolean;
}

const runtimeConfig: Required<ApiClientConfig> = {
  baseUrl: import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000',
  serverPublicKey: import.meta.env.VITE_SERVER_ECDH_PUBLIC_KEY || '',
  clientId: import.meta.env.VITE_CLIENT_ID || '',
  validateTls: String(import.meta.env.VITE_VALIDATE_TLS).toLowerCase() !== 'false',
  timeoutMs: 30_000,
  retries: 2,
  demoMode: import.meta.env.VITE_DEMO_MODE !== 'false',
};

/** Configure the shared client before mounting the SDK provider. */
export function configureApiClient(config: ApiClientConfig): void {
  const publicKeyChanged = config.serverPublicKey !== undefined &&
    config.serverPublicKey !== runtimeConfig.serverPublicKey;
  Object.assign(runtimeConfig, config);
  if (publicKeyChanged) cachedServerKey = null;
}

export function getApiClientConfig(): Readonly<Required<ApiClientConfig>> {
  return { ...runtimeConfig };
}
/** Server's ECDH P-256 public key, raw uncompressed point, Base64.
 *  PUBLIC value — not a secret. Set via VITE_SERVER_ECDH_PUBLIC_KEY. */
function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${runtimeConfig.baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_GET_RETRIES = 2;
const TOKEN_EXPIRY_BUFFER_S = 60;

/** AES-256-GCM standard nonce size. MUST be unique per message. */
const GCM_IV_LENGTH = 12;
/** Uncompressed P-256 point: 0x04 ‖ X(32) ‖ Y(32). */
const EC_POINT_LENGTH = 65;

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, body: unknown, message?: string) {
    super(message || `API ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

/* ---------- Token store + refresh coordination ---------- */

const ACCESS_TOKEN_STORAGE_KEY = 'efr_access_token';
let authToken: string | null = null;
let refreshToken: string | null = null;
let onAuthenticationFailure: (() => void) | null = null;
let refreshPromise: Promise<string> | null = null;

export async function setAuthToken(token: string | null): Promise<void> {
  authToken = token;
  if (token) await secureLocalStorageSet(ACCESS_TOKEN_STORAGE_KEY, token);
  else secureLocalStorageRemove(ACCESS_TOKEN_STORAGE_KEY);
}
export function setRefreshToken(token: string | null) {
  refreshToken = token;
}
export function setAuthFailureHandler(handler: (() => void) | null) {
  onAuthenticationFailure = handler;
}
export function getAuthToken(): string | null {
  return authToken;
}

/* ---------- Session context bridge ---------- */

export interface SessionContextValue {
  userId: string | null;
  organisationId: string | null;
}

let sessionContext: SessionContextValue = {
  userId: null,
  organisationId: null,
};

/**
 * Pushed in by the SessionProvider so the HTTP interceptor can stamp
 * tenant/user identity into every request body without calling useSession()
 * (a React hook) outside a component.
 */
export function setSessionContext(value: SessionContextValue): void {
  sessionContext = value;
}
export function getSessionContext(): SessionContextValue {
  return sessionContext;
}

/* ---------- Hybrid crypto: ECDH(P-256) + HKDF + AES-256-GCM ---------- */

let cachedServerKey: CryptoKey | null = null;

/**
 * Imports the server's raw uncompressed P-256 public key once. The value
 * is public by design; a missing or malformed key is a configuration
 * error and fails hard.
 */
async function getServerPublicKey(): Promise<CryptoKey> {
  if (cachedServerKey) return cachedServerKey;

  if (!runtimeConfig.serverPublicKey) {
    throw new ApiError(
      0,
      undefined,
      'Server public key not configured (VITE_SERVER_ECDH_PUBLIC_KEY)'
    );
  }
  const raw = base64ToBytes(runtimeConfig.serverPublicKey);
  if (raw.length !== EC_POINT_LENGTH || raw[0] !== 0x04) {
    throw new ApiError(
      0,
      undefined,
      'Server public key must be a 65-byte uncompressed P-256 point (Base64)'
    );
  }
  cachedServerKey = await crypto.subtle.importKey(
    'raw',
    toABView(raw),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  return cachedServerKey;
}

/**
 * TS 5.7+ made Uint8Array generic over its buffer type, so a plain
 * Uint8Array can be inferred as Uint8Array<ArrayBufferLike> (which
 * includes SharedArrayBuffer). crypto.subtle only accepts
 * ArrayBuffer-backed BufferSource. This copies any typed array into a
 * guaranteed ArrayBuffer-backed view so the type-checker is satisfied
 * with zero runtime cost for already-ArrayBuffer-backed inputs.
 */
function toABView(src: Uint8Array): Uint8Array<ArrayBuffer> {
  if (src.buffer instanceof ArrayBuffer) {
    return src as Uint8Array<ArrayBuffer>;
  }
  const buf = new ArrayBuffer(src.byteLength);
  const out = new Uint8Array(buf);
  out.set(src);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function strToBytes(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

function bytesToStr(b: Uint8Array): string {
  return new TextDecoder().decode(b);
}

function isEnvelope(value: unknown): value is { data: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { data?: unknown }).data === 'string' &&
    Object.keys(value as Record<string, unknown>).length === 1
  );
}

/**
 * Generates a fresh 12-byte nonce as a 24-char hex string (the AES-GCM IV,
 * also surfaced as the X-Nonce header so the backend can bind the response
 * to this specific request and the client can validate the echo to detect
 * tampering or replay).
 */
function generateNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(GCM_IV_LENGTH));
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * ECDH shared secret (32 bytes for P-256) is stretched with HKDF-SHA256
 * into the AES-256-GCM key. The HKDF info string binds the derivation to
 * this protocol version and the request timestamp, so a shared secret
 * derived for another context or timestamp can't be replayed here.
 */
async function deriveAesKey(
  sharedBits: ArrayBuffer,
  timestamp: string,
  infoPrefix = 'api-encryption:v1:'
): Promise<CryptoKey> {
  const hkdfKey = await crypto.subtle.importKey(
    'raw',
    toABView(new Uint8Array(sharedBits)),
    'HKDF',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(0),
      info: toABView(strToBytes(`${infoPrefix}${timestamp}`)),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts a JSON string with hybrid ECDH + AES-256-GCM.
 * - Uses the request's ephemeral P-256 keypair, shared with the response header.
 * - ECDH(ephemeral priv, server pub) -> HKDF-SHA256 -> AES-256-GCM key.
 * - `timestamp` (unix seconds) is bound as AAD and into HKDF info, so it
 *   is authenticated without being encrypted and the server can reject
 *   stale/forged timestamps before trusting the payload.
 * - Wire format: Base64( ephemeralPub(65) ‖ IV(12) ‖ ciphertext ‖ tag(16) ).
 * - Returns the ephemeral private key so the matching response can be
 *   decrypted with the same keypair.
 */
async function encryptPayload(
  plainJson: string,
  timestamp: string,
  kp: CryptoKeyPair,
  requestNonce = generateNonce()
): Promise<{ ciphertext: string; nonce: string }> {
  const serverPub = await getServerPublicKey();
  const nonce = requestNonce;
  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: serverPub },
    kp.privateKey,
    256
  );
  const aesKey = await deriveAesKey(sharedBits, timestamp);

  const iv = toABView(
    (() => {
      const bytes = new Uint8Array(GCM_IV_LENGTH);
      for (let i = 0; i < GCM_IV_LENGTH; i++) {
        bytes[i] = parseInt(nonce.slice(i * 2, i * 2 + 2), 16);
      }
      return bytes;
    })()
  );
  const aad = toABView(strToBytes(timestamp));

  const payloadObj: Record<string, unknown> = plainJson
    ? JSON.parse(plainJson)
    : {};
  payloadObj.client = runtimeConfig.clientId;
  const updatedJson = JSON.stringify(payloadObj);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 },
      aesKey,
      toABView(strToBytes(updatedJson))
    )
  );

  const ephemeralRaw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const combined = new Uint8Array(EC_POINT_LENGTH + GCM_IV_LENGTH + ct.length);
  combined.set(ephemeralRaw, 0);
  combined.set(iv, EC_POINT_LENGTH);
  combined.set(ct, EC_POINT_LENGTH + GCM_IV_LENGTH);
  return {
    ciphertext: bytesToBase64(combined),
    nonce,
  };
}

/**
 * Decrypts a response envelope using the ephemeral keypair generated for
 * the matching request. The server picks a fresh ephemeral keypair and
 * derives ECDH(serverEphemeralPriv, ourEphemeralPub); we derive the same
 * secret via ECDH(ourEphemeralPriv, serverEphemeralPub), stretch with the
 * same HKDF parameters, and decrypt.
 * `timestamp` MUST be the value the server used as AAD (the response
 * X-Timestamp header).
 */
async function decryptEnvelope(
  envelope: string,
  timestamp: string,
  ourEphemeralPriv: CryptoKey,
  infoPrefix = 'api-encryption:v1:response:'
): Promise<unknown> {
  const combined = base64ToBytes(envelope);

  if (combined.length < EC_POINT_LENGTH + GCM_IV_LENGTH + 16) {
    throw new ApiError(0, undefined, 'Encrypted payload too short');
  }

  const serverEphemeralRaw = combined.slice(0, EC_POINT_LENGTH);
  if (serverEphemeralRaw[0] !== 0x04) {
    throw new ApiError(0, undefined, 'Invalid ephemeral public key');
  }

  const serverEphemeralPub = await crypto.subtle.importKey(
    'raw',
    toABView(serverEphemeralRaw),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: serverEphemeralPub },
    ourEphemeralPriv,
    256
  );
  const aesKey = await deriveAesKey(sharedBits, timestamp, infoPrefix);

  const iv = toABView(
    combined.slice(EC_POINT_LENGTH, EC_POINT_LENGTH + GCM_IV_LENGTH)
  );
  const ct = toABView(combined.slice(EC_POINT_LENGTH + GCM_IV_LENGTH));
  const aad = toABView(strToBytes(timestamp));

  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 },
      aesKey,
      ct
    );
  } catch {
    // GCM tag mismatch, wrong key, or tampered AAD.
    throw new ApiError(0, undefined, 'Payload authentication failed');
  }
  return JSON.parse(bytesToStr(new Uint8Array(plain)));
}

/* ---------- JWT expiry check ---------- */

function isTokenExpired(token: string): boolean {
  try {
    const base64Url = token.split('.')[1];
    if (!base64Url) return true;
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64)) as { exp?: number };
    if (!payload.exp) return true;
    return payload.exp < Math.floor(Date.now() / 1000) + TOKEN_EXPIRY_BUFFER_S;
  } catch {
    return true;
  }
}

function generateRequestId(): string {
  return crypto.randomUUID();
}

async function refreshAccessToken(): Promise<string> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      if (!refreshToken) throw new ApiError(401, undefined, 'No refresh token');
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const clientEph = await crypto.subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        ['deriveBits']
      );
      const clientEphPub = bytesToBase64(
        new Uint8Array(await crypto.subtle.exportKey('raw', clientEph.publicKey))
      );
      const {
        ciphertext: encryptedBody,
        nonce,
      } = await encryptPayload(
        JSON.stringify({ refresh_token: refreshToken }),
        timestamp,
        clientEph
      );
      const response = await fetch(apiUrl('/auth/refresh'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Encrypted': 'true',
          'X-Timestamp': timestamp,
          'X-Nonce': nonce,
          'X-Request-ID': generateRequestId(),
          'X-Client-Ephemeral-Pub': clientEphPub,
        },
        body: JSON.stringify({ data: encryptedBody }),
      });
      // Validate the nonce echo to detect tampering on the refresh flow.
      const respNonce = response.headers.get('X-Nonce');
      if (respNonce && respNonce !== nonce) {
        throw new ApiError(
          0,
          undefined,
          'Response nonce mismatch — possible tampering detected'
        );
      }
      const text = await response.text().catch(() => '');
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
      // The refresh endpoint uses the same encryption contract; the
      // response envelope is decrypted with the request's ephemeral key.
      const respTs = response.headers.get('X-Timestamp') ?? timestamp;
      const decrypted = isEnvelope(parsed)
        ? await decryptEnvelope(
          (parsed as { data: string }).data,
          respTs,
          clientEph.privateKey
        )
        : parsed;
      const body = decrypted as
        | { access_token?: string; refresh_token?: string }
        | undefined;
      if (!response.ok || !body?.access_token || !body?.refresh_token) {
        throw new ApiError(response.status, body, 'Token refresh failed');
      }
      await setAuthToken(body.access_token);
      refreshToken = body.refresh_token;
      return body.access_token;
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status !== 0 &&
        onAuthenticationFailure
      ) {
        onAuthenticationFailure();
      }
      throw err;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise!;
}

export interface ClientConfig {
  token_type?: string;
  access_token: string;
  expires_in?: number;
  refresh_token?: string;
  [key: string]: unknown;
}

/** Encrypts the client proof value to the configured server ECDH key, then
 * exchanges the bootstrap envelope before any bearer token is available. */
export async function bootstrapClient(): Promise<ClientConfig> {
  if (!runtimeConfig.clientId)
    throw new ApiError(0, undefined, 'VITE_CLIENT_ID is not configured');
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonce = generateNonce();
  const request_id = generateRequestId();
  const clientEph = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  );
  const clientEphPub = bytesToBase64(
    new Uint8Array(await crypto.subtle.exportKey('raw', clientEph.publicKey))
  );
  const encrypted = await encryptPayload(
    JSON.stringify({
      client_id: runtimeConfig.clientId,
      time_stamp: Number(timestamp),
      nonce,
      request_id: request_id,
    }),
    timestamp,
    clientEph,
    nonce
  );
  const response = await fetch(apiUrl('/v1/config/sync'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Timestamp': timestamp,
      'X-Nonce': nonce,
      'X-Request-ID': request_id,
      'X-Client-Ephemeral-Pub': clientEphPub,
    },
    body: JSON.stringify({
      client_id: runtimeConfig.clientId,
      signature: encrypted.ciphertext,
    }),
  });
  const parsed = await parseBody(response);
  
  let result: unknown = parsed;
  if (isEnvelope(parsed)) {
    const responseNonce = response.headers.get('X-Nonce');
    if (responseNonce !== nonce) {
      throw new ApiError(0, undefined, 'Bootstrap response nonce mismatch');
    }
    result = await decryptEnvelope(
      parsed.data,
      response.headers.get('X-Timestamp') ?? timestamp,
      clientEph.privateKey,
      'api-encryption:v1:response:'
    );
    // console.log('config/sync', JSON.stringify(result));
  }
  if (!response.ok)
    throw new ApiError(
      response.status,
      result,
      'Client config bootstrap failed'
    );
  const data =
    result && typeof result === 'object' && 'data' in result
      ? (result as { data: unknown }).data
      : result;
  if (
    !data ||
    typeof data !== 'object' ||
    typeof (data as ClientConfig).access_token !== 'string'
  ) {
    throw new ApiError(
      0,
      data,
      'Config response did not include an access_token'
    );
  }
  const config = data as ClientConfig;
  await setAuthToken(config.access_token);
  if (typeof config.refresh_token === 'string')
    setRefreshToken(config.refresh_token);
  return config;
}

let bootstrapPromise: Promise<ClientConfig> | null = null;
let storedTokenLoadPromise: Promise<void> | null = null;
export async function ensureClientAuthenticated(): Promise<void> {
  if (!authToken && !storedTokenLoadPromise) {
    storedTokenLoadPromise = (async () => {
      const storedToken = await secureLocalStorageGet(ACCESS_TOKEN_STORAGE_KEY);
      if (storedToken) {
        authToken = storedToken;
        if (
          !localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY)?.startsWith('enc:v1:')
        ) {
          await secureLocalStorageSet(ACCESS_TOKEN_STORAGE_KEY, storedToken);
        }
      }
    })().finally(() => {
      storedTokenLoadPromise = null;
    });
  }
  if (storedTokenLoadPromise) await storedTokenLoadPromise;
  if (!authToken || isTokenExpired(authToken)) {
    if (!bootstrapPromise) {
      bootstrapPromise = bootstrapClient().finally(() => {
        bootstrapPromise = null;
      });
    }
    await bootstrapPromise;
  }
}

/* ---------- Core request plumbing ---------- */

export interface RequestOptions {
  method?: HttpMethod;
  body?: unknown;
  query?: Record<string, string | number | boolean | null | undefined>;
  headers?: Record<string, string>;
  timeoutMs?: number;
  retries?: number;
  /** Disable the automatic refresh/replay for a request that must run once. */
  retryAuth?: boolean;
  /** Reject a successful response unless its HTTP status is exactly this value. */
  expectedStatus?: number;
  /** Include the actual HTTP status and status text with the parsed response body. */
  includeResponseMetadata?: boolean;
  signal?: AbortSignal;
}

interface InternalRequest extends RequestOptions {
  _retry?: boolean;
}

function assertHttps(url: string): void {
  if (!runtimeConfig.validateTls) {
    return;
  }

  // Refuse plaintext HTTP so a misconfigured base URL can't silently bypass
  // TLS. Allow http only for localhost during development.
  if (url.startsWith('https://')) return;
  if (url.startsWith('http://')) {
    const host = url.slice('http://'.length).split('/')[0].split(':')[0];
    if (host === 'localhost' || host === '127.0.0.1') return;
  }
  throw new ApiError(
    0,
    undefined,
    `Refusing non-HTTPS request to ${url} — TLS is required`
  );
}

function buildUrl(path: string, query?: RequestOptions['query']): string {
  const base = apiUrl(path);
  assertHttps(base);
  if (!query) return base;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== null && value !== undefined)
      params.append(key, String(value));
  }
  const qs = params.toString();
  if (!qs) return base;
  return `${base}${base.includes('?') ? '&' : '?'}${qs}`;
}

/* ---------- Interceptor pipeline stages ---------- */

function applyAuthHeaders(headers: Record<string, string>): {
  headers: Record<string, string>;
  timestamp: string;
} {
  const next = { ...headers };
  if (authToken && !next['Authorization']) {
    next['Authorization'] = `Bearer ${authToken}`;
  }
  // Generate request metadata for every HTTP request, including requests
  // without a body.
  const timestamp = Math.floor(Date.now() / 1000).toString();
  next['X-Timestamp'] = timestamp;
  next['X-Nonce'] = generateNonce();
  next['X-Request-ID'] = generateRequestId();
  // Always stamp tenant/user identity on the headers so the backend can
  // scope requests that carry no body (GET/DELETE). The encrypted body also
  // carries these fields for POST/PUT/PATCH; headers are the fallback.
  if (sessionContext.userId && !next['X-User-Id']) {
    next['X-User-Id'] = sessionContext.userId;
  }
  if (sessionContext.organisationId && !next['X-Organisation-Id']) {
    next['X-Organisation-Id'] = sessionContext.organisationId;
  }
  return { headers: next, timestamp: next['X-Timestamp'] };
}

interface EncryptedRequest {
  body: { data: string };
  headers: Record<string, string>;
  nonce: string;
  ephemeralPriv: CryptoKey;
}

async function encryptRequestBody(
  body: unknown,
  headers: Record<string, string>,
  timestamp: string,
  clientEph: CryptoKeyPair
): Promise<EncryptedRequest> {
  const withSession = { ...(body as Record<string, unknown>) };
  if (
    sessionContext.userId &&
    !('user_id' in withSession) &&
    !('userId' in withSession)
  ) {
    withSession.user_id = sessionContext.userId;
  }
  if (
    sessionContext.organisationId &&
    !('organisation_id' in withSession) &&
    !('organisationId' in withSession)
  ) {
    withSession.organisation_id = sessionContext.organisationId;
  }

  const plainJson = JSON.stringify(withSession);
  const { ciphertext, nonce } = await encryptPayload(plainJson, timestamp, clientEph);
  return {
    body: { data: ciphertext },
    headers: {
      ...headers,
      'X-Encrypted': 'true',
      'X-Nonce': nonce,
    },
    nonce,
    ephemeralPriv: clientEph.privateKey,
  };
}

async function decryptResponseBody(
  parsed: unknown,
  timestamp: string,
  ephemeralPriv?: CryptoKey | null
): Promise<unknown> {
  if (!isEnvelope(parsed)) return parsed;
  if (!ephemeralPriv) {
    throw new ApiError(
      0,
      undefined,
      'No ephemeral key available to decrypt response'
    );
  }
  return decryptEnvelope(parsed.data, timestamp, ephemeralPriv);
}

function assertOkStatus(response: Response, parsed: unknown): void {
  if (response.ok) return;
  const message =
    parsed && typeof parsed === 'object' && ('message' in parsed || 'detail' in parsed)
      ? String((parsed as { message?: unknown; detail?: unknown }).message ?? (parsed as { detail?: unknown }).detail)
      : undefined;
  throw new ApiError(response.status, parsed, message);
}

/* ---------- Request execution ---------- */

async function parseBody(response: Response): Promise<unknown> {
  if (
    response.status === 204 ||
    response.headers.get('Content-Length') === '0'
  ) {
    return undefined;
  }
  const text = await response.text().catch(() => '');
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function executeWithInterceptors<T>(
  url: string,
  init: InternalRequest,
  timestamp: string
): Promise<T> {
  const method = init.method || 'GET';
  const hasBody = init.body !== undefined && init.body !== null;
  const isJsonBody =
    hasBody &&
    !(init.body instanceof FormData) &&
    typeof init.body !== 'string';

  let headers = { ...init.headers };
  let body: unknown = init.body;
  let nonce = headers['X-Nonce'];

  const clientEph = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false,                                   // non-exportable private
    ['deriveBits']
  );
  const clientEphPriv: CryptoKey = clientEph.privateKey;
  const clientEphPubRaw = new Uint8Array(
    await crypto.subtle.exportKey('raw', clientEph.publicKey)
  );
  const clientEphPubB64 = bytesToBase64(clientEphPubRaw);
  headers['X-Client-Ephemeral-Pub'] = clientEphPubB64;

  if (isJsonBody) {
    if (!headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const enc = await encryptRequestBody(body, headers, timestamp, clientEph);
    body = enc.body;
    headers = enc.headers;
    nonce = enc.nonce;
  }

  const wireBody = !hasBody
    ? undefined
    : body instanceof FormData || typeof body === 'string'
      ? body
      : JSON.stringify(body);

  const controller = new AbortController();
  const timeoutMs = init.timeoutMs ?? runtimeConfig.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onOuterAbort = () => controller.abort();
  init.signal?.addEventListener('abort', onOuterAbort);

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: wireBody,
      signal: controller.signal,
    });
    const respTs = response.headers.get('X-Timestamp') ?? timestamp;

    // For encrypted payloads, validate that the server echoed our X-Nonce
    // back. A mismatch (or missing echo when we sent one) means the response
    // was not bound to this request — possible tampering or replay.
    if (nonce) {
      const respNonce = response.headers.get('X-Nonce');
      if (!respNonce || respNonce !== nonce) {
        throw new ApiError(
          0,
          undefined,
          'Response nonce mismatch — possible tampering detected'
        );
      }
    }
    let parsed = await parseBody(response);

    parsed = await decryptResponseBody(parsed, respTs, clientEphPriv);
    if (init.expectedStatus !== undefined && response.status !== init.expectedStatus) {
      const message =
        parsed && typeof parsed === 'object' && ('message' in parsed || 'detail' in parsed)
          ? String((parsed as { message?: unknown; detail?: unknown }).message ?? (parsed as { detail?: unknown }).detail)
          : `Expected HTTP ${init.expectedStatus}, received ${response.status}.`;
      throw new ApiError(response.status, parsed, message);
    }
    assertOkStatus(response, parsed);
    if (init.includeResponseMetadata) {
      return {
        ...(parsed && typeof parsed === 'object' ? parsed : { data: parsed }),
        status: response.status,
        statusMessage: response.statusText,
      } as T;
    }
    return parsed as T;
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', onOuterAbort);
  }
}

async function requestOnce<T>(
  path: string,
  options: RequestOptions
): Promise<T> {
  const url = buildUrl(path, options.query);
  const init = options as InternalRequest;
  try {
    if (!authToken || isTokenExpired(authToken))
      await ensureClientAuthenticated();
    const { headers, timestamp } = applyAuthHeaders({ ...init.headers });
    init.headers = headers;
    try {
      return await executeWithInterceptors<T>(url, init, timestamp);
    } catch (e) {
      if (
        e instanceof ApiError &&
        e.status === 401 &&
        init.retryAuth !== false &&
        !init._retry
      ) {
        init._retry = true;
        if (refreshToken) await refreshAccessToken();
        else {
          await setAuthToken(null);
          await ensureClientAuthenticated();
        }
        const refreshed = applyAuthHeaders({ ...init.headers });
        init.headers = refreshed.headers;
        return await executeWithInterceptors<T>(url, init, refreshed.timestamp);
      }
      throw e;
    }
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(
      0,
      undefined,
      e instanceof Error ? e.message : 'Network error'
    );
  }
}

function isTransientError(e: unknown, method: string): boolean {
  if (!(e instanceof ApiError)) return false;
  if (method !== 'GET') return false;
  return e.status === 0 || e.status >= 500;
}

export async function request<T>(
  path: string,
  options: RequestOptions = {}
): Promise<T> {
  const method = options.method || 'GET';
  const maxRetries =
    options.retries ?? (method === 'GET' ? runtimeConfig.retries ?? MAX_GET_RETRIES : 0);

  let attempt = 0;
  for (; ;) {
    try {
      return await requestOnce<T>(path, options);
    } catch (e) {
      if (attempt >= maxRetries || !isTransientError(e, method)) throw e;
      await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
      attempt += 1;
    }
  }
}

/* ---------- Binary helpers (upload + download) ---------- */

async function requestBlob(
  path: string,
  init: RequestOptions = {}
): Promise<Blob> {
  const controller = new AbortController();
  const timeoutMs = init.timeoutMs ?? runtimeConfig.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onOuterAbort = () => controller.abort();
  init.signal?.addEventListener('abort', onOuterAbort);
  try {
    const { headers } = applyAuthHeaders({ ...init.headers });
    const clientEph = await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits']
    );
    headers['X-Client-Ephemeral-Pub'] = bytesToBase64(
      new Uint8Array(await crypto.subtle.exportKey('raw', clientEph.publicKey))
    );
    const response = await fetch(buildUrl(path, init.query), {
      method: init.method || 'GET',
      headers,
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new ApiError(response.status, undefined, `API ${response.status}`);
    }
    return await response.blob();
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(
      0,
      undefined,
      e instanceof Error ? e.message : 'Network error'
    );
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', onOuterAbort);
  }
}

async function requestUpload<T>(
  path: string,
  formData: FormData,
  options: RequestOptions = {}
): Promise<T> {
  return request<T>(path, {
    ...options,
    method: options.method || 'POST',
    body: formData,
  });
}

/* ---------- Verb helpers ---------- */

export const apiClient = {
  get: <T>(path: string, options?: RequestOptions) =>
    request<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>(path, { ...options, method: 'POST', body }),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>(path, { ...options, method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>(path, { ...options, method: 'PATCH', body }),
  delete: <T>(path: string, options?: RequestOptions) =>
    request<T>(path, { ...options, method: 'DELETE' }),
  download: (path: string, options?: RequestOptions) =>
    requestBlob(path, options),
  upload: <T>(path: string, formData: FormData, options?: RequestOptions) =>
    requestUpload<T>(path, formData, options),
};
