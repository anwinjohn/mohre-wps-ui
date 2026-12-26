import { apiClient } from '../services/apiClient';
import type { LoginResponse, SessionToken } from '../types/login';
import { collectPassiveDeviceSignals } from './deviceSecurityPayloads';
import { readStoredDeviceKey, sha256Email } from './deviceKeyStore';

export type EnrollmentReason = 'NEW_DEVICE_OTP' | 'GEO_STEP_UP';

export interface OtpRequiredLoginResponse {
  pre_auth_token: string;
  enrollment_reason: EnrollmentReason;
  user: LoginResponse['user'];
  organizations: LoginResponse['organizations'];
}

export type LoginAttemptResponse = LoginResponse | OtpRequiredLoginResponse;

export interface LoginChallenge {
  nonce?: string;
  expiresIn?: number;
  expires_in?: number;
}

export interface OtpVerificationResponse {
  token: LoginResponse['token'];
  user_id: string;
  deviceEnrollmentToken: string;
}

export function normalizeFullAccessToken(token: SessionToken): SessionToken {
  const expiry = Date.parse(token.expiresAt);
  return {
    ...token,
    expiresAt:
      token.expiresAt && Number.isFinite(expiry)
        ? token.expiresAt
        : new Date(
            Date.now() + Math.max(1, token.expiresIn || 900) * 1000
          ).toISOString(),
  };
}

function encodeBase64Url(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let binary = '';
  for (const byte of view) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export interface LoginDeviceProof {
  sha256Email: string | null;
  deviceId: string | null;
  deviceKeyId: string | null;
  signature: string | null;
  nonce: string | null;
  timestamp: string;
  signals: Awaited<ReturnType<typeof collectPassiveDeviceSignals>>;
}

export async function createLoginDeviceProof(
  email: string,
  clientSessionId: string
): Promise<LoginDeviceProof> {
  // Device proof is additive. Hashing, IndexedDB, challenge, telemetry, or
  // signing failures must never prevent the password-login request.
  let shaEmail: string | null = null;
  let signals: LoginDeviceProof['signals'];
  try {
    shaEmail = await sha256Email(email);
  } catch {
    shaEmail = null;
  }
  try {
    signals = await collectPassiveDeviceSignals();
  } catch {
    signals = {
      userAgent: '',
      platform: '',
      timezone: '',
      language: '',
      languages: [],
      hardwareConcurrency: null,
      deviceMemory: null,
      maxTouchPoints: 0,
      webglVendor: null,
      webglRenderer: null,
      screenResolution: '',
      colorDepth: null,
      pixelRatio: 1,
      webdriver: false,
      pdfViewerEnabled: false,
    };
  }
  let storedDevice: Awaited<ReturnType<typeof readStoredDeviceKey>>;
  try {
    storedDevice = await readStoredDeviceKey(email);
  } catch {
    storedDevice = undefined;
  }
  let nonce: string | null = null;
  if (shaEmail) {
    try {
      console.log('... ', { shaEmail, storedDevice });
      const challenge = await apiClient.post<LoginChallenge>(
        '/api/v1/security/device/auth/challenge',
        {
          sha256_email: shaEmail,
          deviceKeyId: storedDevice?.deviceKeyId ?? null,
        },
        {
          headers: {
            'X-Client-Session-Id': clientSessionId,
            'Content-Type': 'application/json',
          },
          retries: 0,
          reportErrors: false,
          suppressAuthFailure: true,
        }
      );

      console.log('CH challenge :', challenge);
      if (challenge.status === 200 && challenge.data?.nonce) {
        nonce = challenge.data.nonce;
      }
    } catch {
      // Continue to /v1/user/auth without a device challenge.
    }
  }

  let deviceId: string | null = null;
  let deviceKeyId: string | null = null;
  let signature: string | null = null;
  if (storedDevice?.deviceKeyId && nonce && shaEmail) {
    deviceId = storedDevice.deviceId;
    deviceKeyId = storedDevice.deviceKeyId;
    const timestamp = Date.now().toString();
    const canonical = `${nonce}:${shaEmail}:${timestamp}`;
    try {
      const signed = await window.crypto.subtle.sign(
        { name: 'ECDSA', hash: 'SHA-256' },
        storedDevice.privateKey,
        new TextEncoder().encode(canonical)
      );
      signature = encodeBase64Url(signed);
    } catch {
      signature = null;
    }
    return {
      sha256Email: shaEmail,
      deviceId,
      deviceKeyId,
      signature,
      nonce,
      timestamp,
      signals,
    };
  }

  return {
    sha256Email: shaEmail,
    deviceId,
    deviceKeyId,
    signature,
    nonce,
    timestamp: Date.now().toString(),
    signals,
  };
}

/**
 * POST /v1/user/auth — password plus optional device proof.
 * Sent through apiClient so the request inherits the encrypted envelope,
 * bearer-token refresh handling and timeout/retry behaviour used app-wide.
 */
export async function authenticateUser(
  email: string,
  password: string,
  captchaToken: string,
  clientSessionId: string,
  proof: LoginDeviceProof
): Promise<{ status: number; data: LoginAttemptResponse }> {
  const response = await apiClient.post<LoginAttemptResponse>(
    '/v1/user/auth',
    {
      email,
      password,
      captcha_token: captchaToken,
      device_id: proof.deviceId,
      deviceKeyId: proof.deviceKeyId,
      signature: proof.signature,
      nonce: proof.nonce,
      timestamp: proof.timestamp,
      signals: proof.signals,
    },
    {
      headers: { 'X-Client-Session-Id': clientSessionId },
      reportErrors: false,
      suppressAuthFailure: true,
      skipSessionContextBody: true,
    }
  );
  return { status: response.status, data: response.data };
}

export async function verifyLoginOtp(
  otpCode: string,
  preAuthToken: string,
  clientSessionId: string
): Promise<OtpVerificationResponse> {
  const response = await apiClient.post<OtpVerificationResponse>(
    '/api/auth/verify-otp',
    { otp_code: otpCode },
    {
      headers: { 'X-Client-Session-Id': clientSessionId },
      authTokenOverride: preAuthToken,
      reportErrors: false,
      suppressAuthFailure: true,
      skipSessionContextBody: true,
    }
  );
  if (response.status !== 200) {
    throw new Error('The one-time code could not be verified.');
  }
  return {
    ...response.data,
    token: normalizeFullAccessToken(response.data.token),
  };
}
