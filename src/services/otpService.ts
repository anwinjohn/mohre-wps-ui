import {
  apiClient,
  IS_DEMO_LOGIN_ACCOUNT,
  secureLocalStorageGet,
  type RequestOptions,
} from './apiClient';

export type OtpApiChannel = 'EMAIL' | 'SMS';

export interface OtpGenerateInput {
  identifier: string;
  channel: OtpApiChannel;
  eventType: string;
  metadata?: Record<string, unknown>;
}

export interface OtpChallengeResult {
  requestId: string;
  expiresInSec: number;
  cooldownSec: number;
  remainingDailyQuota: number;
}

type RawOtpChallenge = {
  request_id?: string;
  requestId?: string;
  expires_in?: number;
  expires_in_seconds?: number;
  expiresInSec?: number;
  expires_at?: string;
  cooldown?: number;
  cooldown_seconds?: number;
  cooldown_in_seconds?: number;
  cooldownSec?: number;
  remaining_daily_quota?: number;
  daily_quota_remaining?: number;
  remainingDailyQuota?: number;
  remaining_quota?: number;
  remaining_daily_attempts?: number;
};

type RawOtpError = {
  code?: string;
  message?: string;
  remaining_attempts?: number;
  remainingAttempts?: number;
};

export class OtpServiceError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly remainingAttempts?: number;

  constructor(
    message: string,
    status: number,
    code?: string,
    remainingAttempts?: number
  ) {
    super(
      typeof remainingAttempts === 'number'
        ? `${message} ${remainingAttempts} ${remainingAttempts === 1 ? 'attempt' : 'attempts'} remaining.`
        : message
    );
    this.name = 'OtpServiceError';
    this.status = status;
    this.code = code;
    this.remainingAttempts = remainingAttempts;
  }
}

type DemoOtpRequest = {
  identifier: string;
  eventType: string;
  expiresAt: number;
};
const demoRequests = new Map<string, DemoOtpRequest>();

export async function isDemoMode(): Promise<boolean> {
  try {
    return (await secureLocalStorageGet(IS_DEMO_LOGIN_ACCOUNT)) === 'true';
  } catch {
    return false;
  }
}

function unwrap<T>(response: {
  status: number;
  statusMessage: string;
  data: T;
}): T {
  let body: unknown = response.data;
  if (body && typeof body === 'object' && 'data' in body) {
    const nested = (body as { data?: unknown }).data;
    if (nested !== undefined) body = nested;
  }

  const error =
    body && typeof body === 'object' && 'error' in body
      ? ((body as { error?: RawOtpError }).error ?? undefined)
      : undefined;
  if (response.status < 200 || response.status >= 300 || error) {
    const message =
      error?.message ||
      (body && typeof body === 'object' && 'message' in body
        ? String((body as { message: unknown }).message)
        : response.statusMessage) ||
      `OTP API returned HTTP ${response.status}.`;
    throw new OtpServiceError(
      message,
      response.status,
      error?.code,
      error?.remainingAttempts ?? error?.remaining_attempts
    );
  }
  return body as T;
}

function normalizeChallenge(raw: RawOtpChallenge): OtpChallengeResult {
  const requestId = raw.requestId ?? raw.request_id;
  if (!requestId) throw new Error('OTP API did not return a request ID.');
  let expiresInSec =
    raw.expiresInSec ?? raw.expires_in ?? raw.expires_in_seconds ?? 300;
  if (raw.expires_at) {
    const expiry = Date.parse(raw.expires_at);
    if (Number.isFinite(expiry))
      expiresInSec = Math.max(0, Math.floor((expiry - Date.now()) / 1000));
  }
  return {
    requestId,
    expiresInSec,
    cooldownSec:
      raw.cooldownSec ??
      raw.cooldown_seconds ??
      raw.cooldown_in_seconds ??
      raw.cooldown ??
      30,
    remainingDailyQuota:
      raw.remainingDailyQuota ??
      raw.remaining_daily_quota ??
      raw.remaining_daily_attempts ??
      raw.daily_quota_remaining ??
      raw.remaining_quota ??
      0,
  };
}

/** Shared encrypted OTP endpoints used by onboarding, recovery, and login. */
export const otpService = {
  async generate(
    input: OtpGenerateInput,
    options?: RequestOptions
  ): Promise<OtpChallengeResult> {
    if (await isDemoMode()) {
      const requestId = crypto.randomUUID();
      demoRequests.set(requestId, {
        identifier: input.identifier,
        eventType: input.eventType,
        expiresAt: Date.now() + 5 * 60_000,
      });
      return {
        requestId,
        expiresInSec: 300,
        cooldownSec: 30,
        remainingDailyQuota: 2,
      };
    }
    const response = await apiClient.post<RawOtpChallenge>(
      '/api/v1/otp/generate',
      {
        identifier: input.identifier,
        channel: input.channel,
        event_type: input.eventType,
        ...(input.metadata ? { metadata: input.metadata } : {}),
      },
      options
    );
    console.log(JSON.stringify(response));
    return normalizeChallenge(unwrap(response));
  },

  async validate(
    input: {
      identifier: string;
      eventType: string;
      otp: string;
      requestId: string;
    },
    options?: RequestOptions
  ): Promise<unknown> {
    if (await isDemoMode()) {
      const request = demoRequests.get(input.requestId);
      if (
        !request ||
        request.expiresAt < Date.now() ||
        request.identifier !== input.identifier ||
        request.eventType !== input.eventType
      ) {
        throw new Error('This code has expired. Request a new one.');
      }
      if (input.otp !== '123456')
        throw new Error('Incorrect verification code.');
      demoRequests.delete(input.requestId);
      return { valid: true };
    }
    const response = await apiClient.post<unknown>(
      '/api/v1/otp/validate',
      {
        identifier: input.identifier,
        event_type: input.eventType,
        otp: input.otp,
        request_id: input.requestId,
      },
      options
    );
    return unwrap(response);
  },
};
