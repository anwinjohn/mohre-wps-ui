const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000';
import {
  secureLocalStorageGet,
  secureLocalStorageRemove,
  secureLocalStorageSet,
} from './secureStorage';
import { bugReport } from './bugReportService';
import { recordApiCall } from '../shared/apiRecorder';
import { redact, redactUrl } from '../shared/redact';

export {
  secureLocalStorageGet,
  secureLocalStorageRemove,
  secureLocalStorageSet,
} from './secureStorage';

/** Server's ECDH P-256 public key, raw uncompressed point, Base64.
 *  PUBLIC value — not a secret. Set via VITE_SERVER_ECDH_PUBLIC_KEY. */
const SERVER_PUBLIC_KEY_B64 = import.meta.env.VITE_SERVER_ECDH_PUBLIC_KEY;
const VALIDATE_TLS =
  String(import.meta.env.VITE_VALIDATE_TLS).toLowerCase() !== 'false';

const CLIENT_ID = import.meta.env.VITE_CLIENT_ID;
const BUG_REPORT_URL = import.meta.env.VITE_BUG_REPORT_URL;

function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE_URL.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

function isBugReportRequest(url: string): boolean {
  if (BUG_REPORT_URL && apiUrl(BUG_REPORT_URL) === url) return true;
  try {
    return /(?:^|\/)bug-reports?(?:\/|$)/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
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

const ACCESS_TOKEN_STORAGE_KEY = 'wps_connect_access_token';
export const ONBOARDING_APPROVAL_REQUIRES_KEY =
  'wps_connect_onboarding_approval';
export const HIBP_VALIDATION_REQUIRES_KEY = 'wps_connect_hibp_flag';
export const IS_DEMO_LOGIN_ACCOUNT = 'wps_connect_is_demo_login';

let authToken: string | null = null;
let authTokenExpiresAt = 0;
let refreshToken: string | null = null;
let onAuthenticationFailure: (() => void) | null = null;
let refreshPromise: Promise<string> | null = null;

export async function setAuthToken(token: string | null): Promise<void> {
  authToken = token;
  authTokenExpiresAt = 0;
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

  if (!SERVER_PUBLIC_KEY_B64) {
    throw new ApiError(
      0,
      undefined,
      'Server public key not configured (VITE_SERVER_ECDH_PUBLIC_KEY)'
    );
  }
  const raw = base64ToBytes(SERVER_PUBLIC_KEY_B64);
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

interface EncryptedPayload {
  ciphertext: string;
  nonce: string;
  ephemeralPriv: CryptoKey;
}

/**
 * Encrypts a JSON string with hybrid ECDH + AES-256-GCM.
 * - Fresh ephemeral P-256 keypair per call (forward secrecy per message).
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
  timestamp: string
): Promise<EncryptedPayload> {
  const serverPub = await getServerPublicKey();
  const nonce = generateNonce();
  const ephemeral = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  );
  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: serverPub },
    ephemeral.privateKey,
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
  payloadObj.client = CLIENT_ID;
  const updatedJson = JSON.stringify(payloadObj);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 },
      aesKey,
      toABView(strToBytes(updatedJson))
    )
  );

  const ephemeralRaw = new Uint8Array(
    await crypto.subtle.exportKey('raw', ephemeral.publicKey)
  );
  const combined = new Uint8Array(EC_POINT_LENGTH + GCM_IV_LENGTH + ct.length);
  combined.set(ephemeralRaw, 0);
  combined.set(iv, EC_POINT_LENGTH);
  combined.set(ct, EC_POINT_LENGTH + GCM_IV_LENGTH);
  return {
    ciphertext: bytesToBase64(combined),
    nonce,
    ephemeralPriv: ephemeral.privateKey,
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
  const plaintext = bytesToStr(new Uint8Array(plain));
  try {
    return JSON.parse(plaintext);
  } catch {
    return plaintext;
  }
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

function isCurrentTokenExpired(token: string): boolean {
  if (authTokenExpiresAt > 0)
    return Date.now() >= authTokenExpiresAt - TOKEN_EXPIRY_BUFFER_S * 1000;
  return isTokenExpired(token);
}

function generateRequestId(): string {
  return crypto.randomUUID();
}

async function refreshAccessToken(suppressAutoReport = false): Promise<string> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      if (!refreshToken) throw new ApiError(401, undefined, 'No refresh token');
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const {
        ciphertext: encryptedBody,
        nonce,
        ephemeralPriv,
      } = await encryptPayload(
        JSON.stringify({ refresh_token: refreshToken }),
        timestamp
      );
      const response = await fetch(apiUrl('/auth/refresh'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Encrypted': 'true',
          'X-Timestamp': timestamp,
          'X-Nonce': nonce,
          'X-Request-ID': generateRequestId(),
        },
        body: JSON.stringify({ data: encryptedBody }),
        __skipApiRecorder: true,
      } as RequestInit & { __skipApiRecorder: boolean });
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
            ephemeralPriv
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
      if (!suppressAutoReport && err instanceof ApiError)
        void bugReport.submitException(err, {
          method: 'POST',
          url: apiUrl('/auth/refresh'),
          request: { refresh_token: '[present]' },
          status: err.status,
          statusText: err.message,
          response: err.body,
          source: 'token-refresh',
        });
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
  service_configurations?: ServiceConfig[];
  [key: string]: unknown;
}

export interface ServiceConfig {
  id: number;
  service_type?: string;
  service_description?: string;
  is_allowed?: boolean;
}
const TARGET_SERVICE_TYPE = 'onboarding_approval_requires';

/** Reads whether onboarding requires client approval; missing/invalid values default to false. */
export async function getOnboardingApprovalRequires(): Promise<boolean> {
  return (
    (await secureLocalStorageGet(ONBOARDING_APPROVAL_REQUIRES_KEY)) === 'true'
  );
}

/** Encrypts the client proof value to the configured server ECDH key, then
 * exchanges the bootstrap envelope before any bearer token is available. */
export async function bootstrapClient(
  suppressAutoReport = false
): Promise<ClientConfig> {
  const url = apiUrl('/v1/config/sync');
  const started = performance.now();
  let requestBody: unknown = { client_id: CLIENT_ID ?? '' };
  let response: Response | undefined;
  let responseBody: unknown;
  let exchangeRecorded = false;
  try {
    if (!CLIENT_ID)
      throw new ApiError(0, undefined, 'VITE_CLIENT_ID is not configured');
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const nonce = generateNonce();
    const request_id = generateRequestId();
    requestBody = {
      client_id: CLIENT_ID,
      time_stamp: Number(timestamp),
      nonce,
      request_id,
    };
    const encrypted = await encryptPayload(
      JSON.stringify(requestBody),
      timestamp
    );
    assertHttps(url);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Timestamp': timestamp,
          'X-Nonce': nonce,
          'X-Request-ID': request_id,
        },
        body: JSON.stringify({
          client_id: CLIENT_ID,
          signature: encrypted.ciphertext,
        }),
        signal: controller.signal,
      });
    } catch (error) {
      throw new ApiError(
        0,
        undefined,
        error instanceof Error ? error.message : 'Config sync request failed'
      );
    } finally {
      clearTimeout(timeout);
    }
    const parsed = await parseBody(response);
    let result: unknown = parsed;
    if (isEnvelope(parsed)) {
      const responseNonce = response.headers.get('X-Nonce');
      if (responseNonce !== nonce) {
        throw new ApiError(0, parsed, 'Bootstrap response nonce mismatch');
      }
      result = await decryptEnvelope(
        parsed.data,
        response.headers.get('X-Timestamp') ?? timestamp,
        encrypted.ephemeralPriv,
        'api-encryption:v1:response:'
      );
    }
    responseBody = result;
    recordApiCall({
      durationMs: Math.round(performance.now() - started),
      correlationId:
        response.headers.get('x-request-id') ??
        response.headers.get('x-correlation-id') ??
        undefined,
      request: {
        method: 'POST',
        url,
        headers: { 'content-type': 'application/json' },
        body: requestBody,
      },
      response: {
        status: response.status,
        statusText: response.statusText,
        headers: { 'content-type': response.headers.get('content-type') ?? '' },
        body: result,
      },
    });
    exchangeRecorded = true;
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
    const approvalConfig = Array.isArray(config.service_configurations)
      ? config.service_configurations.find(
          (item) => item?.service_type === TARGET_SERVICE_TYPE
        )
      : undefined;
    await secureLocalStorageSet(
      ONBOARDING_APPROVAL_REQUIRES_KEY,
      String(approvalConfig?.is_allowed === true)
    );
    const hibpConfig = Array.isArray(config.service_configurations)
      ? config.service_configurations.find(
          (item) => item?.service_type === 'is_hibp_active'
        )
      : undefined;
    await secureLocalStorageSet(
      HIBP_VALIDATION_REQUIRES_KEY,
      String(hibpConfig?.is_allowed === true)
    );
    const demoConfig = Array.isArray(config.service_configurations)
      ? config.service_configurations.find(
          (item) => item?.service_type === 'is_demo_login'
        )
      : undefined;
    await secureLocalStorageSet(
      IS_DEMO_LOGIN_ACCOUNT,
      String(demoConfig?.is_allowed === true)
    );

    await setAuthToken(config.access_token);
    authTokenExpiresAt =
      typeof config.expires_in === 'number' && config.expires_in > 0
        ? Date.now() + config.expires_in * 1000
        : 0;
    if (typeof config.refresh_token === 'string')
      setRefreshToken(config.refresh_token);
    return config;
  } catch (error) {
    const apiError =
      error instanceof ApiError
        ? error
        : new ApiError(
            0,
            undefined,
            error instanceof Error
              ? error.message
              : 'Config sync request failed'
          );
    const status = response?.status ?? apiError.status;
    const details = responseBody ?? apiError.body;
    if (!exchangeRecorded) {
      recordApiCall({
        durationMs: Math.round(performance.now() - started),
        request: {
          method: 'POST',
          url,
          headers: { 'content-type': 'application/json' },
          body: requestBody,
        },
        response: {
          status,
          statusText: response?.statusText ?? apiError.message,
          headers: response
            ? { 'content-type': response.headers.get('content-type') ?? '' }
            : undefined,
          body: details ?? { message: apiError.message },
        },
      });
    }
    if (!suppressAutoReport)
      void bugReport.submitException(apiError, {
        source: 'config-bootstrap',
        method: 'POST',
        url,
        request: requestBody,
        status,
        response: details ?? { message: apiError.message },
      });
    throw apiError;
  }
}

let bootstrapPromise: Promise<ClientConfig> | null = null;
let storedTokenLoadPromise: Promise<void> | null = null;
let startupBootstrapPromise: Promise<ClientConfig> | null = null;

/** Always perform a fresh client config sync once for this application startup. */
export function initializeClientAuthentication(): Promise<ClientConfig> {
  if (!startupBootstrapPromise) {
    authToken = null;
    refreshToken = null;
    startupBootstrapPromise = bootstrapClient().finally(() => {
      startupBootstrapPromise = null;
    });
  }
  return startupBootstrapPromise;
}

export async function ensureClientAuthenticated(
  suppressAutoReport = false
): Promise<void> {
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
  if (!authToken || isCurrentTokenExpired(authToken)) {
    if (!bootstrapPromise) {
      bootstrapPromise = bootstrapClient(suppressAutoReport).finally(() => {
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
  signal?: AbortSignal;
  credentials?: RequestCredentials;
  /** Disable background bug reporting for the report transport itself. */
  reportErrors?: boolean;
}

/** Decrypted response data together with the original HTTP response metadata. */
export interface ApiResponse<T> {
  data: T;
  status: number;
  statusMessage: string;
  headers: Record<string, string>;
  durationMs?: number;
  correlationId?: string;
  requestHeaders?: Record<string, string>;
}

interface InternalRequest extends RequestOptions {
  _retry?: boolean;
}

function assertHttps(url: string): void {
  if (!VALIDATE_TLS) {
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
  const timestamp = Math.floor(Date.now() / 1000).toString();
  if (!next['X-Timestamp']) {
    next['X-Timestamp'] = timestamp;
  }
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
  timestamp: string
): Promise<EncryptedRequest> {
  // Inject tenant/user identity into every JSON object body so the backend
  // consistently receives it for authorization scoping. Existing keys win —
  // explicit per-call overrides are not silently clobbered.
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
  const { ciphertext, nonce, ephemeralPriv } = await encryptPayload(
    plainJson,
    timestamp
  );
  return {
    body: { data: ciphertext },
    headers: {
      ...headers,
      'X-Encrypted': 'true',
      'X-Nonce': nonce,
      'X-Request-ID': generateRequestId(),
    },
    nonce,
    ephemeralPriv,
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
): Promise<ApiResponse<T>> {
  const started = performance.now();
  const method = init.method || 'GET';
  const hasBody = init.body !== undefined && init.body !== null;
  const isJsonBody =
    hasBody &&
    !(init.body instanceof FormData) &&
    typeof init.body !== 'string';

  let headers = { ...init.headers };
  let body: unknown = init.body;
  let nonce = '';
  let ephemeralPriv: CryptoKey | null = null;
  let exchangeRecorded = false;
  if (isJsonBody) {
    if (!headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    const enc = await encryptRequestBody(body, headers, timestamp);
    body = enc.body;
    headers = enc.headers;
    nonce = enc.nonce;
    ephemeralPriv = enc.ephemeralPriv;
  }
  const wireBody = hasBody
    ? body instanceof FormData || typeof body === 'string'
      ? body
      : JSON.stringify(body)
    : undefined;

  const controller = new AbortController();
  const timeoutMs = init.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onOuterAbort = () => controller.abort();
  init.signal?.addEventListener('abort', onOuterAbort);

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: wireBody,
      credentials: init.credentials,
      signal: controller.signal,
      __skipApiRecorder: true,
    } as RequestInit & { __skipApiRecorder: boolean });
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
    parsed = await decryptResponseBody(parsed, respTs, ephemeralPriv);
    const responseHeaders = Object.fromEntries(response.headers.entries());
    const requestId =
      response.headers.get('x-request-id') ??
      response.headers.get('x-correlation-id') ??
      undefined;
    const durationMs = Math.round(performance.now() - started);
    if (!isBugReportRequest(url))
      recordApiCall({
        durationMs,
        correlationId: requestId,
        request: {
          method,
          url,
          headers,
          body: isJsonBody ? init.body : undefined,
        },
        response: {
          status: response.status,
          statusText: response.statusText,
          headers: responseHeaders,
          body: parsed,
        },
      });
    exchangeRecorded = true;
    return {
      data: parsed as T,
      status: response.status,
      statusMessage: response.statusText,
      headers: responseHeaders,
      durationMs,
      correlationId: requestId,
      requestHeaders: headers,
    };
  } catch (error) {
    // The outer fetch recorder sees the encrypted envelope. Record exceptions
    // here so the trace contains the caller's plaintext payload and failure.
    if (!exchangeRecorded && !isBugReportRequest(url))
      recordApiCall({
        durationMs: Math.round(performance.now() - started),
        request: {
          method,
          url,
          headers,
          body: isJsonBody ? init.body : undefined,
        },
        response: {
          status: error instanceof ApiError ? error.status : 0,
          statusText: error instanceof Error ? error.message : 'Request failed',
          body: error instanceof ApiError ? error.body : undefined,
        },
      });
    throw error;
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', onOuterAbort);
  }
}

async function requestOnce<T>(
  path: string,
  options: RequestOptions
): Promise<ApiResponse<T>> {
  const url = buildUrl(path, options.query);
  const init = options as InternalRequest;
  try {
    if (!authToken || isCurrentTokenExpired(authToken))
      await ensureClientAuthenticated(
        options.reportErrors === false || isBugReportRequest(url)
      );
    const { headers, timestamp } = applyAuthHeaders({ ...init.headers });
    init.headers = headers;
    const response = await executeWithInterceptors<T>(url, init, timestamp);
    if (response.status === 401 && !init._retry) {
      init._retry = true;
      if (refreshToken)
        await refreshAccessToken(
          options.reportErrors === false || isBugReportRequest(url)
        );
      else {
        await setAuthToken(null);
        await ensureClientAuthenticated(
          options.reportErrors === false || isBugReportRequest(url)
        );
      }
      const refreshed = applyAuthHeaders({ ...init.headers });
      init.headers = refreshed.headers;
      return await executeWithInterceptors<T>(url, init, refreshed.timestamp);
    }
    return response;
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
  const url = buildUrl(path, options.query);
  const reportErrors = options.reportErrors !== false && !isBugReportRequest(url);
  try {
    const response = await requestWithResponse<T>(path, {
      ...options,
      reportErrors: false,
    });
    if (response.status >= 200 && response.status < 300) return response.data;

    const body = response.data;
    const message =
      body && typeof body === 'object' && 'message' in body
        ? String((body as { message: unknown }).message)
        : response.statusMessage || undefined;
    const error = new ApiError(response.status, body, message);
    if (reportErrors) {
      void bugReport.submitException(error, {
        source: 'apiClient.request',
        method: options.method || 'GET',
        url: redactUrl(url),
        request: redact(options.body),
        requestHeaders: response.requestHeaders,
        status: response.status,
        statusText: response.statusMessage,
        durationMs: response.durationMs,
        correlationId: response.correlationId,
        responseHeaders: response.headers,
        response: redact(body),
      });
    }
    throw error;
  } catch (error) {
    if (
      reportErrors &&
      error instanceof ApiError &&
      error.status === 0
    ) {
      void bugReport.submitException(error, {
        source: 'apiClient.request',
        method: options.method || 'GET',
        url: redactUrl(url),
        request: redact(options.body),
        requestHeaders: options.headers,
        status: error.status,
        statusText: error.message,
        response: redact(error.body),
      });
    }
    throw error;
  }
}

/** Returns HTTP metadata for success and error statuses; body envelopes are decrypted first. */
export async function requestWithResponse<T>(
  path: string,
  options: RequestOptions = {}
): Promise<ApiResponse<T>> {
  const method = options.method || 'GET';
  const url = buildUrl(path, options.query);
  const maxRetries =
    options.retries ?? (method === 'GET' ? MAX_GET_RETRIES : 0);
  const reportErrors =
    options.reportErrors !== false && !isBugReportRequest(url);

  let attempt = 0;
  for (;;) {
    try {
      const response = await requestOnce<T>(path, options);
      if (method === 'GET' && response.status >= 500 && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
        attempt += 1;
        continue;
      }
      const isSuccess = response.status >= 200 && response.status < 300;
      if (reportErrors && !isSuccess) {
        const error = new ApiError(response.status, response.data, response.statusMessage);
        void bugReport.submitException(error, {
          source: 'apiClient',
          method,
          url: redactUrl(url),
          request: redact(options.body),
          requestHeaders: response.requestHeaders,
          status: response.status,
          statusText: response.statusMessage,
          durationMs: response.durationMs,
          correlationId: response.correlationId,
          responseHeaders: response.headers,
          response: redact(response.data),
        });
      }
      return response;
    } catch (e) {
      if (attempt >= maxRetries || !isTransientError(e, method)) {
        if (
          reportErrors &&
          e instanceof ApiError &&
          (e.status === 0 || e.status >= 500)
        ) {
          void bugReport.submitException(e, {
            source: 'apiClient',
            method,
            url: redactUrl(url),
            request: redact(options.body),
            requestHeaders: options.headers,
            status: e.status,
            statusText: e.message,
            response: redact(e.body),
          });
        }
        throw e;
      }
      await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
      attempt += 1;
    }
  }
}

/* ---------- Binary helpers (upload + download) ---------- */

async function requestBlob(
  path: string,
  init: RequestOptions = {}
): Promise<ApiResponse<Blob>> {
  const url = buildUrl(path, init.query);
  const controller = new AbortController();
  const timeoutMs = init.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onOuterAbort = () => controller.abort();
  init.signal?.addEventListener('abort', onOuterAbort);
  try {
    const { headers } = applyAuthHeaders({ ...init.headers });
    const response = await fetch(url, {
      method: init.method || 'GET',
      headers,
      signal: controller.signal,
      __skipApiRecorder: true,
    } as RequestInit & { __skipApiRecorder: boolean });
    const result: ApiResponse<Blob> = {
      data: await response.blob(),
      status: response.status,
      statusMessage: response.statusText,
      headers: Object.fromEntries(response.headers.entries()),
    };
    if (
      init.reportErrors !== false &&
      !isBugReportRequest(url) &&
      (result.status < 200 || result.status >= 300)
    ) {
      void bugReport.submitException(
        new ApiError(result.status, result.data, result.statusMessage),
        {
          source: 'apiClient.download',
          method: init.method || 'GET',
          url: redactUrl(buildUrl(path, init.query)),
          status: result.status,
          response: '[binary response]',
        }
      );
    }
    return result;
  } catch (e) {
    const apiError =
      e instanceof ApiError
        ? e
        : new ApiError(
            0,
            undefined,
            e instanceof Error ? e.message : 'Network error'
          );
    if (
      init.reportErrors !== false &&
      !isBugReportRequest(url) &&
      (apiError.status === 0 || apiError.status >= 500)
    ) {
      void bugReport.submitException(apiError, {
        source: 'apiClient.download',
        method: init.method || 'GET',
        url: redactUrl(url),
        status: apiError.status,
        response: redact(apiError.body),
      });
    }
    throw apiError;
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', onOuterAbort);
  }
}

async function requestUpload<T>(
  path: string,
  formData: FormData,
  options: RequestOptions = {}
): Promise<ApiResponse<T>> {
  return requestWithResponse<T>(path, {
    ...options,
    method: options.method || 'POST',
    body: formData,
  });
}

/* ---------- Verb helpers ---------- */

export const apiClient = {
  get: <T>(path: string, options?: RequestOptions) =>
    requestWithResponse<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    requestWithResponse<T>(path, { ...options, method: 'POST', body }),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    requestWithResponse<T>(path, { ...options, method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    requestWithResponse<T>(path, { ...options, method: 'PATCH', body }),
  delete: <T>(path: string, options?: RequestOptions) =>
    requestWithResponse<T>(path, { ...options, method: 'DELETE' }),
  download: (path: string, options?: RequestOptions) =>
    requestBlob(path, options),
  upload: <T>(path: string, formData: FormData, options?: RequestOptions) =>
    requestUpload<T>(path, formData, options),
};
