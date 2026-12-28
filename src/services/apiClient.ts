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
import { RetryCircuit } from './requestResilience';
import { markActive } from './sessionActivityService';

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

const CONFIG_CIRCUIT_KEY = 'wps_connect_config_sync_circuit_v1';
const CONFIG_RETRY_POLICY = { maxRetries: 3, delaysMs: [1000, 3000, 7000] };
const configBootstrapCircuit = new RetryCircuit<ClientConfig>();
let configFailureReported = false;

function isTransientConfigFailure(error: unknown): boolean {
  const status =
    error instanceof ApiError
      ? error.status
      : Number((error as { status?: number })?.status ?? 0);
  return status === 0 || status >= 500;
}

function bootstrapWithResilience(
  suppressAutoReport = false
): Promise<ClientConfig> {
  return configBootstrapCircuit.run(
    () => bootstrapClient(true),
    isTransientConfigFailure,
    CONFIG_RETRY_POLICY,
    (error) => {
      try {
        sessionStorage.setItem(CONFIG_CIRCUIT_KEY, 'open');
      } catch {
        /* storage may be disabled */
      }
      if (!suppressAutoReport && !configFailureReported) {
        configFailureReported = true;
        void bugReport.submitException(error, {
          source: 'config-bootstrap',
          url: apiUrl('/v1/config/sync'),
        });
      }
    }
  );
}

try {
  if (sessionStorage.getItem(CONFIG_CIRCUIT_KEY) === 'open') {
    configBootstrapCircuit.trip(
      new ApiError(
        0,
        undefined,
        'Automatic config sync is paused. Use Retry connection.'
      )
    );
  }
} catch {
  /* session storage may be disabled */
}

/* ---------- Token store + refresh coordination ---------- */

const SYNC_TOKEN_KEY = 'wps_connect_sync';
export const ONBOARDING_APPROVAL_REQUIRES_KEY = 'wps_connect_onboarding';
export const HIBP_VALIDATION_REQUIRES_KEY = 'wps_connect_hibp';
export const IS_DEMO_LOGIN_ACCOUNT = 'wps_connect_demo';

let userAccessToken: string | null = null;
let userAccessTokenExpiresAt = 0;
let syncAccessToken: string | null = null;
let syncAccessTokenExpiresAt = 0;
let userRefreshToken: string | null = null;
let onAuthenticationFailure: (() => void) | null = null;
let refreshPromise: Promise<string> | null = null;

/** ISO timestamp of the current access token's expiry, if known. */
export function getAuthTokenExpiresAt(): number {
  return userAccessTokenExpiresAt;
}

/**
 * Proactive silent refresh for the activity layer: returns the new token
 * payload only when a refresh actually ran (token within 2 minutes of
 * expiring and a refresh token exists). Single-flight via refreshPromise.
 */
export async function silentTokenRefresh(currentExpiresAtIso: string): Promise<{
  accessToken: string;
  expiresAt: string;
  refreshToken?: string;
} | null> {
  if (!userRefreshToken) return null;
  const expiry =
    userAccessTokenExpiresAt > 0
      ? userAccessTokenExpiresAt
      : Date.parse(currentExpiresAtIso);
  if (Number.isNaN(expiry)) return null;
  if (expiry - Date.now() > 2 * 60 * 1000) return null;
  let token: string;
  try {
    token = await refreshAccessToken(true);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401)
      onAuthenticationFailure?.();
    return null;
  }
  const refreshedExpiry = userAccessTokenExpiresAt;
  return {
    accessToken: token,
    expiresAt:
      refreshedExpiry > 0
        ? new Date(refreshedExpiry).toISOString()
        : new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    refreshToken: userRefreshToken ?? undefined,
  };
}

/** Sets only the active user's in-memory access token. Session persistence belongs to userSessionStore. */
export async function setAuthToken(
  token: string | null,
  expiresAt?: number
): Promise<void> {
  userAccessToken = token;
  userAccessTokenExpiresAt = token ? (expiresAt ?? 0) : 0;
}
export function setRefreshToken(token: string | null) {
  userRefreshToken = token;
}
export function setAuthFailureHandler(handler: (() => void) | null) {
  onAuthenticationFailure = handler;
}
export function getAuthToken(): string | null {
  return userAccessToken;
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
 * Pushed in by AuthProvider so the HTTP interceptor can stamp
 * the active tenant and user onto requests without reading React context
 * directly inside the API client.
 */
export function setSessionContext(value: SessionContextValue): void {
  sessionContext = value;
}
export function getSessionContext(): SessionContextValue {
  return sessionContext;
}

/**
 * Correlation id for one logged-in session: stamped on every request so the
 * backend can tie all API activity to the same login session. Set when a
 * session becomes active, cleared on sign-out/timeout. Callers may still
 * override the header explicitly (e.g. the login flow's per-attempt id).
 */
let clientSessionId: string | null = null;

export function setClientSessionId(id: string | null): void {
  clientSessionId = id;
}
export function getClientSessionId(): string | null {
  return clientSessionId;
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
  ephemeralPublicKey: string;
}

/**
 * Encrypts a JSON string with hybrid ECDH + AES-256-GCM.
 * - Uses a fresh ephemeral P-256 keypair for each request attempt (forward secrecy).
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
  keyPair?: CryptoKeyPair,
  requestNonce = generateNonce()
): Promise<EncryptedPayload> {
  const serverPub = await getServerPublicKey();
  const nonce = requestNonce;
  const ephemeral =
    keyPair ??
    (await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits']
    ));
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

  const parsedPayload: unknown = plainJson ? JSON.parse(plainJson) : {};
  const payloadObj: Record<string, unknown> =
    parsedPayload &&
    typeof parsedPayload === 'object' &&
    !Array.isArray(parsedPayload)
      ? { ...(parsedPayload as Record<string, unknown>) }
      : { value: parsedPayload };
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
    ephemeralPublicKey: bytesToBase64(ephemeralRaw),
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

function isCurrentTokenExpired(token: string, expiresAt = 0): boolean {
  if (expiresAt > 0)
    return Date.now() >= expiresAt - TOKEN_EXPIRY_BUFFER_S * 1000;
  return isTokenExpired(token);
}

function generateRequestId(): string {
  return crypto.randomUUID();
}

async function refreshAccessToken(suppressAutoReport = false): Promise<string> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    let requestHeaders: Record<string, string> = {};
    try {
      if (!userRefreshToken)
        throw new ApiError(401, undefined, 'No refresh token');
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const {
        ciphertext: encryptedBody,
        nonce,
        ephemeralPriv,
        ephemeralPublicKey,
      } = await encryptPayload(
        JSON.stringify({ refresh_token: userRefreshToken }),
        timestamp
      );
      const requestId = generateRequestId();
      requestHeaders = {
        'Content-Type': 'application/json',
        'X-Encrypted': 'true',
        'X-Timestamp': timestamp,
        'X-Nonce': nonce,
        'X-Request-ID': requestId,
        'X-Client-Ephemeral-Pub': ephemeralPublicKey,
      };
      const response = await fetch(apiUrl('/auth/refresh'), {
        method: 'POST',
        headers: requestHeaders,
        body: JSON.stringify({ data: encryptedBody }),
        __skipApiRecorder: true,
      } as RequestInit & { __skipApiRecorder: boolean });
      // Validate the nonce echo to detect tampering on the refresh flow.
      const respNonce = response.headers.get('X-Nonce');
      if (!respNonce || respNonce !== nonce) {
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
      if (parsed !== undefined && !isEnvelope(parsed)) {
        throw new ApiError(0, parsed, 'Expected an encrypted refresh response');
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
        | {
            access_token?: string;
            refresh_token?: string;
            expires_in?: number;
          }
        | undefined;
      if (!response.ok || !body?.access_token || !body?.refresh_token) {
        throw new ApiError(response.status, body, 'Token refresh failed');
      }
      const expiresAt =
        typeof body.expires_in === 'number' && body.expires_in > 0
          ? Date.now() + body.expires_in * 1000
          : 0;
      await setAuthToken(body.access_token, expiresAt);
      userRefreshToken = body.refresh_token;
      return body.access_token;
    } catch (err) {
      if (!suppressAutoReport && err instanceof ApiError)
        void bugReport.submitException(err, {
          method: 'POST',
          url: apiUrl('/auth/refresh'),
          request: { refresh_token: '[present]' },
          requestHeaders,
          status: err.status,
          statusText: err.message,
          response: err.body,
          source: 'token-refresh',
        });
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

function isLoginPage(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.location.pathname.replace(/\/+$/, '') === '/login'
  );
}

/** Encrypts client proof and exchanges bootstrap data only while Login is active. */
async function bootstrapClient(
  suppressAutoReport = false
): Promise<ClientConfig> {
  const url = apiUrl('/v1/config/sync');
  const started = performance.now();
  let requestBody: unknown = { client_id: CLIENT_ID ?? '' };
  let response: Response | undefined;
  let responseBody: unknown;
  let exchangeRecorded = false;
  let requestHeaders: Record<string, string> = {};
  try {
    if (!isLoginPage())
      throw new ApiError(
        401,
        undefined,
        'Config sync is available only on the Login page'
      );
    if (userAccessToken)
      throw new ApiError(
        401,
        undefined,
        'Config sync is not available during an authenticated session'
      );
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
      timestamp,
      undefined,
      nonce
    );
    assertHttps(url);
    requestHeaders = {
      'Content-Type': 'application/json',
      'X-Encrypted': 'true',
      'X-Timestamp': timestamp,
      'X-Nonce': nonce,
      'X-Request-ID': request_id,
      'X-Client-Ephemeral-Pub': encrypted.ephemeralPublicKey,
    };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: requestHeaders,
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
    const responseNonce = response.headers.get('X-Nonce');
    if (!responseNonce || responseNonce !== nonce) {
      throw new ApiError(0, parsed, 'Bootstrap response nonce mismatch');
    }
    if (parsed !== undefined && !isEnvelope(parsed)) {
      throw new ApiError(0, parsed, 'Expected an encrypted bootstrap response');
    }
    if (isEnvelope(parsed)) {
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
        headers: requestHeaders,
        body: requestBody,
      },
      response: {
        status: response.status,
        statusText: response.statusText,
        headers: Object.fromEntries(response.headers.entries()),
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

    syncAccessToken = config.access_token;
    syncAccessTokenExpiresAt =
      typeof config.expires_in === 'number' && config.expires_in > 0
        ? Date.now() + config.expires_in * 1000
        : 0;
    await secureLocalStorageSet(SYNC_TOKEN_KEY, config.access_token);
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
          headers: requestHeaders,
          body: requestBody,
        },
        response: {
          status,
          statusText: response?.statusText ?? apiError.message,
          headers: response
            ? Object.fromEntries(response.headers.entries())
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
        requestHeaders,
        statusText: response?.statusText ?? apiError.message,
        status,
        response: details ?? { message: apiError.message },
      });
    throw apiError;
  }
}

let storedSyncTokenLoadPromise: Promise<string | null> | null = null;

/** Ensures Login has a valid pre-login token before any anonymous API request is sent. */
export async function ensureLoginSyncToken(): Promise<string> {
  if (!isLoginPage())
    throw new ApiError(
      401,
      undefined,
      'Pre-login requests require the Login page'
    );
  if (userAccessToken)
    throw new ApiError(
      401,
      undefined,
      'An authenticated session is already active'
    );

  if (!syncAccessToken && !storedSyncTokenLoadPromise) {
    storedSyncTokenLoadPromise = secureLocalStorageGet(SYNC_TOKEN_KEY).then(
      async (token) => {
        if (token) syncAccessToken = token;
        // secureLocalStorageGet supports legacy plaintext migration; rewrite
        // the value through the encrypted setter before using it.
        if (token) await secureLocalStorageSet(SYNC_TOKEN_KEY, token);
        return token;
      }
    );
  }
  const storedToken =
    syncAccessToken ??
    (storedSyncTokenLoadPromise ? await storedSyncTokenLoadPromise : null);
  if (
    storedToken &&
    !isCurrentTokenExpired(storedToken, syncAccessTokenExpiresAt)
  ) {
    syncAccessToken = storedToken;
    return storedToken;
  }

  const config = await bootstrapWithResilience();
  return config.access_token;
}

/** Login page mount entry point; the resilience circuit deduplicates concurrent callers. */
export function initializeLoginConfigSync(): Promise<string> {
  if (!isLoginPage())
    return Promise.reject(
      new ApiError(401, undefined, 'Config sync is available only on Login')
    );
  if (userAccessToken)
    return Promise.reject(
      new ApiError(
        401,
        undefined,
        'Config sync is not available during an authenticated session'
      )
    );
  return bootstrapWithResilience().then((config) => config.access_token);
}

/** Explicit user Retry is the only operation that clears the sync circuit. */
export async function retryLoginConfigSync(): Promise<string> {
  if (!isLoginPage())
    throw new ApiError(
      401,
      undefined,
      'Config sync retry is available only on Login'
    );
  configBootstrapCircuit.reset();
  configFailureReported = false;
  storedSyncTokenLoadPromise = null;
  syncAccessToken = null;
  syncAccessTokenExpiresAt = 0;
  try {
    sessionStorage.removeItem(CONFIG_CIRCUIT_KEY);
  } catch {
    /* storage may be disabled */
  }
  try {
    secureLocalStorageRemove(SYNC_TOKEN_KEY);
  } catch {
    /* Continue with a fresh sync even if the old value cannot be cleared. */
  }
  return bootstrapWithResilience().then((config) => config.access_token);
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
  /** Keep additive device-token failures from invalidating the app session. */
  suppressAuthFailure?: boolean;
  /** Keep the encrypted JSON body exactly as supplied for strict contracts. */
  skipSessionContextBody?: boolean;
  /** Explicit short-lived bearer for contracts with flow-specific tokens. */
  authTokenOverride?: string;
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

function setHeader(
  headers: Record<string, string>,
  name: string,
  value: string
): void {
  const normalized = name.toLowerCase();
  for (const existing of Object.keys(headers)) {
    if (existing.toLowerCase() === normalized) delete headers[existing];
  }
  headers[name] = value;
}

/* ---------- Interceptor pipeline stages ---------- */

function applyAuthHeaders(
  headers: Record<string, string>,
  accessToken: string
): {
  headers: Record<string, string>;
  timestamp: string;
} {
  const next = { ...headers };
  setHeader(next, 'Authorization', `Bearer ${accessToken}`);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  // These values identify one wire attempt, so replace caller-supplied or
  // previous-attempt values every time the interceptor runs.
  setHeader(next, 'X-Timestamp', timestamp);
  setHeader(next, 'X-Nonce', generateNonce());
  setHeader(next, 'X-Request-ID', generateRequestId());
  setHeader(next, 'X-Encrypted', 'true');
  // Always stamp tenant/user identity on the headers so the backend can
  // scope requests that carry no body (GET/DELETE). The encrypted body also
  // carries these fields for POST/PUT/PATCH; headers are the fallback.
  if (sessionContext.userId && !next['X-User-Id']) {
    next['X-User-Id'] = sessionContext.userId;
  }
  if (sessionContext.organisationId && !next['X-Organisation-Id']) {
    next['X-Organisation-Id'] = sessionContext.organisationId;
  }
  if (clientSessionId && !next['X-Client-Session-Id']) {
    next['X-Client-Session-Id'] = clientSessionId;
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
  keyPair: CryptoKeyPair,
  skipSessionContextBody = false
): Promise<EncryptedRequest> {
  // Inject tenant/user identity into JSON bodies by default. A small number
  // of strict contracts can opt out while retaining the encrypted envelope
  // and all normal request headers.
  const withSession: Record<string, unknown> =
    body && typeof body === 'object' && !Array.isArray(body)
      ? { ...(body as Record<string, unknown>) }
      : { value: body };
  if (
    !skipSessionContextBody &&
    sessionContext.userId &&
    !('user_id' in withSession) &&
    !('userId' in withSession)
  ) {
    withSession.user_id = sessionContext.userId;
  }
  if (
    !skipSessionContextBody &&
    sessionContext.organisationId &&
    !('organisation_id' in withSession) &&
    !('organisationId' in withSession)
  ) {
    withSession.organisation_id = sessionContext.organisationId;
  }

  const plainJson = JSON.stringify(withSession);
  const { ciphertext, nonce, ephemeralPriv } = await encryptPayload(
    plainJson,
    timestamp,
    keyPair,
    headers['X-Nonce']
  );
  return {
    body: { data: ciphertext },
    headers: {
      ...headers,
      'X-Encrypted': 'true',
      'X-Nonce': nonce,
    },
    nonce,
    ephemeralPriv,
  };
}

async function serializeRequestBody(body: unknown): Promise<unknown> {
  if (body instanceof FormData) {
    const fields = Object.create(null) as Record<string, string | string[]>;
    const files: Array<{
      fieldName: string;
      fileName: string;
      mimeType: string;
      base64: string;
    }> = [];
    for (const [fieldName, value] of body.entries()) {
      if (typeof value === 'string') {
        const previous = fields[fieldName];
        fields[fieldName] = Array.isArray(previous)
          ? [...previous, value]
          : previous === undefined
            ? value
            : [previous, value];
      } else {
        files.push({
          fieldName,
          fileName: value instanceof File ? value.name : 'blob',
          mimeType: value.type || 'application/octet-stream',
          base64: bytesToBase64(new Uint8Array(await value.arrayBuffer())),
        });
      }
    }
    return { formData: { fields, files } };
  }
  if (body instanceof Blob) {
    return {
      fileName: body instanceof File ? body.name : 'blob',
      mimeType: body.type || 'application/octet-stream',
      base64: bytesToBase64(new Uint8Array(await body.arrayBuffer())),
    };
  }
  if (typeof body === 'string') {
    try {
      return JSON.parse(body) as unknown;
    } catch {
      return { value: body };
    }
  }
  return body;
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

  let headers = { ...init.headers };
  const clientEphemeralKeyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  );
  const clientEphemeralPublicKey = new Uint8Array(
    await crypto.subtle.exportKey('raw', clientEphemeralKeyPair.publicKey)
  );
  setHeader(
    headers,
    'X-Client-Ephemeral-Pub',
    bytesToBase64(clientEphemeralPublicKey)
  );
  let nonce = headers['X-Nonce'];
  let ephemeralPriv: CryptoKey | null = clientEphemeralKeyPair.privateKey;
  let encryptedBody: EncryptedRequest['body'] | undefined;
  let exchangeRecorded = false;
  if (hasBody) {
    for (const key of Object.keys(headers))
      if (key.toLowerCase() === 'content-type') delete headers[key];
    headers['Content-Type'] = 'application/json';
    const serializedBody = await serializeRequestBody(init.body);
    const enc = await encryptRequestBody(
      serializedBody,
      headers,
      timestamp,
      clientEphemeralKeyPair,
      init.skipSessionContextBody
    );
    encryptedBody = enc.body;
    headers = enc.headers;
    nonce = enc.nonce;
    ephemeralPriv = enc.ephemeralPriv;
  }
  const wireBody = hasBody ? JSON.stringify(encryptedBody) : undefined;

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
    // Every request carries a nonce, including bodyless requests. The server
    // must echo it so the response stays bound to this exact request attempt.
    const respNonce = response.headers.get('X-Nonce');
    if (!nonce || !respNonce || respNonce !== nonce) {
      throw new ApiError(
        0,
        undefined,
        'Response nonce mismatch — possible tampering detected'
      );
    }
    let parsed = await parseBody(response);
    if (parsed !== undefined && !isEnvelope(parsed)) {
      throw new ApiError(0, parsed, 'Expected an encrypted response envelope');
    }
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
          body: hasBody ? init.body : undefined,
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
          body: hasBody ? init.body : undefined,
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
  // Authenticated API traffic is evidence of an active session. The activity
  // service throttles persistence and synchronizes this across open tabs.
  if (userAccessToken) markActive();
  const url = buildUrl(path, options.query);
  const init = options as InternalRequest;
  try {
    let accessToken: string;
    if (init.authTokenOverride) {
      accessToken = init.authTokenOverride;
    } else if (userAccessToken) {
      if (isCurrentTokenExpired(userAccessToken, userAccessTokenExpiresAt)) {
        if (!userRefreshToken) {
          onAuthenticationFailure?.();
          throw new ApiError(
            401,
            undefined,
            'User session access token has expired'
          );
        }
        try {
          accessToken = await refreshAccessToken(true);
        } catch (refreshError) {
          onAuthenticationFailure?.();
          throw refreshError;
        }
      } else {
        accessToken = userAccessToken;
      }
    } else {
      accessToken = await ensureLoginSyncToken();
    }
    const { headers, timestamp } = applyAuthHeaders(
      { ...init.headers },
      accessToken
    );
    init.headers = headers;
    const response = await executeWithInterceptors<T>(url, init, timestamp);
    if (
      response.status === 401 &&
      userAccessToken &&
      !init.suppressAuthFailure
    ) {
      if (!init._retry && userRefreshToken) {
        init._retry = true;
        try {
          await refreshAccessToken(true);
        } catch (refreshError) {
          onAuthenticationFailure?.();
          throw refreshError;
        }
        const refreshedToken = userAccessToken;
        if (!refreshedToken) {
          onAuthenticationFailure?.();
          throw new ApiError(401, response.data, 'User session refresh failed');
        }
        const retry = applyAuthHeaders({ ...init.headers }, refreshedToken);
        init.headers = retry.headers;
        const retriedResponse = await executeWithInterceptors<T>(
          url,
          init,
          retry.timestamp
        );
        if (retriedResponse.status === 401) onAuthenticationFailure?.();
        return retriedResponse;
      }
      // Never retry a user-session failure using the pre-login sync token.
      if (!init.suppressAuthFailure) onAuthenticationFailure?.();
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
  const reportErrors =
    options.reportErrors !== false && !isBugReportRequest(url);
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
    if (reportErrors && error instanceof ApiError && error.status === 0) {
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
        const error = new ApiError(
          response.status,
          response.data,
          response.statusMessage
        );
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
  const response = await requestWithResponse<unknown>(path, {
    ...init,
    method: init.method || 'GET',
  });
  if (response.status < 200 || response.status >= 300) {
    return {
      ...response,
      data: new Blob([
        typeof response.data === 'string'
          ? response.data
          : JSON.stringify(response.data ?? ''),
      ]),
    };
  }

  const payload = response.data;
  if (!payload || typeof payload !== 'object') {
    const error = new ApiError(
      0,
      payload,
      'Invalid encrypted download payload'
    );
    if (init.reportErrors !== false)
      void bugReport.submitException(error, {
        source: 'apiClient.download',
        method: init.method || 'GET',
        url: redactUrl(buildUrl(path, init.query)),
        response: redact(payload),
      });
    throw error;
  }
  const file = payload as {
    content_base64?: unknown;
    base64?: unknown;
    mime_type?: unknown;
    mimeType?: unknown;
  };
  const base64 =
    typeof file.content_base64 === 'string'
      ? file.content_base64
      : typeof file.base64 === 'string'
        ? file.base64
        : undefined;
  if (!base64) {
    const error = new ApiError(
      0,
      payload,
      'Encrypted download has no base64 content'
    );
    if (init.reportErrors !== false)
      void bugReport.submitException(error, {
        source: 'apiClient.download',
        method: init.method || 'GET',
        url: redactUrl(buildUrl(path, init.query)),
        response: redact(payload),
      });
    throw error;
  }
  const bytes = base64ToBytes(base64);
  const mimeType =
    typeof file.mime_type === 'string'
      ? file.mime_type
      : typeof file.mimeType === 'string'
        ? file.mimeType
        : 'application/octet-stream';
  return { ...response, data: new Blob([toABView(bytes)], { type: mimeType }) };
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
