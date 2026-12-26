/**
 * Onboarding APIs run in every mode. Demo mode only substitutes OTP generate
 * and validate calls with the local MOCK_OTP implementation.
 *
 * The client-side draft is encrypted so onboarding can resume after reload.
 * A real backend must: hash the password, store OTPs hashed with expiry,
 * rate-limit sends and attempts per draft/IP, verify the CAPTCHA token
 * server-side, and enforce the same validation as the client.
 *
 * DEV OTP: every code is 123456 (also logged to the console).
 */

import type {
  CompanyDetails,
  DraftSnapshot,
  OnboardingStep,
  OtpChallenge,
  OtpChannel,
} from '../types/onboarding';
import {
  isEmail,
  maskEmail,
  maskPhone,
  normalizeEmail,
  normalizeUaeMobile,
  passwordChecks,
  validateCompany,
} from '../services/validation';
import {
  apiClient,
  IS_DEMO_LOGIN_ACCOUNT,
  secureLocalStorageGet,
  secureLocalStorageRemove,
  secureLocalStorageSet,
  type ApiResponse,
} from './apiClient';
import { getOrCreateClientSessionId } from './clientSession';
import { notify } from './notificationService';

export type ApiErrorCode =
  | 'CAPTCHA_INVALID'
  | 'EMAIL_TAKEN'
  | 'DRAFT_EXISTS'
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'INVALID_OTP'
  | 'OTP_EXPIRED'
  | 'LOCKED'
  | 'RATE_LIMITED'
  | 'SEND_LIMIT'
  | 'INCOMPLETE';

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly meta: { attemptsLeft?: number; retryAfterSec?: number };

  constructor(
    code: ApiErrorCode,
    message: string,
    meta: { attemptsLeft?: number; retryAfterSec?: number } = {}
  ) {
    super(message);
    this.code = code;
    this.meta = meta;
  }
}

/* ---- client-side pointer to the draft: ONLY the opaque id is stored ---- */
const DRAFT_KEY = 'pc.onboarding.draftId';
const LIVE_DRAFT_KEY = 'pc.onboarding.liveDraft';
const LIVE_PASSWORD_KEY = 'pc.onboarding.password';
const LIVE_CAPTCHA_KEY = 'pc.onboarding.captchaToken';
export const draftStore = {
  read: async () => secureLocalStorageGet(DRAFT_KEY),
  write: async (id: string) => secureLocalStorageSet(DRAFT_KEY, id),
  clear: async () => secureLocalStorageRemove(DRAFT_KEY),
};

async function isDemoMode(): Promise<boolean> {
  try {
    return (await secureLocalStorageGet(IS_DEMO_LOGIN_ACCOUNT)) === 'true';
  } catch {
    return false;
  }
}

async function readLiveDraft(): Promise<DraftSnapshot | null> {
  const raw = await secureLocalStorageGet(LIVE_DRAFT_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as DraftSnapshot;
  } catch {
    await secureLocalStorageRemove(LIVE_DRAFT_KEY);
    return null;
  }
}

async function writeLiveDraft(draft: DraftSnapshot): Promise<void> {
  await secureLocalStorageSet(LIVE_DRAFT_KEY, JSON.stringify(draft));
}

async function clearLiveDraft(): Promise<void> {
  await Promise.all([
    secureLocalStorageRemove(LIVE_DRAFT_KEY),
    secureLocalStorageRemove(LIVE_PASSWORD_KEY),
    secureLocalStorageRemove(LIVE_CAPTCHA_KEY),
    secureLocalStorageRemove('pc.onboarding.otp.email'),
    secureLocalStorageRemove('pc.onboarding.otp.phone'),
    secureLocalStorageRemove('pc.onboarding.otp.resume'),
  ]);
}

const OTP_VALIDITY_MINUTES = Math.max(
  1,
  Number(import.meta.env.VITE_OTP_VALIDITY_MINUTES) || 5
);
const OTP_GENERATE_ENDPOINT =
  import.meta.env.VITE_OTP_GENERATE_ENDPOINT || 'v1/user/otp/generate';
const OTP_VALIDATE_ENDPOINT =
  import.meta.env.VITE_OTP_VALIDATE_ENDPOINT || 'v1/user/otp/validate';
const EMAIL_CHECK_ENDPOINT =
  import.meta.env.VITE_EMAIL_AVAILABILITY_ENDPOINT ||
  'v1/user/email-availability';

function isApiResponse<T>(value: unknown): value is ApiResponse<T> {
  return (
    !!value &&
    typeof value === 'object' &&
    'status' in value &&
    typeof (value as { status?: unknown }).status === 'number' &&
    'statusMessage' in value &&
    'data' in value
  );
}

function unwrapApiData<T extends object>(response: T | ApiResponse<T>): T {
  const body: unknown = isApiResponse<T>(response) ? response.data : response;
  if (body && typeof body === 'object' && 'data' in body) {
    const nested = (body as { data?: unknown }).data;
    if (nested && typeof nested === 'object') return nested as T;
  }
  return body as T;
}

function responseErrorMessage(response: ApiResponse<unknown>): string {
  const body = response.data;
  if (typeof body === 'string' && body) return body;
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    for (const key of ['message', 'detail', 'reason', 'statusMessage']) {
      if (typeof record[key] === 'string' && record[key])
        return record[key] as string;
    }
  }
  return response.statusMessage || `API ${response.status}`;
}

function requireSuccessfulResponse(response: ApiResponse<unknown>): void {
  if (response.status < 200 || response.status >= 300) {
    throw new ApiError('VALIDATION', responseErrorMessage(response));
  }
}

function liveStep(draft: DraftSnapshot): OnboardingStep {
  if (draft.reference) return 'submitted';
  if (!draft.emailVerified) return 'verify-email';
  if (!draft.phone) return 'mobile';
  if (!draft.phoneVerified) return 'verify-mobile';
  return Object.keys(validateCompany(draft.company)).length
    ? 'company'
    : 'review';
}

async function updateLiveDraft(
  update: (draft: DraftSnapshot) => DraftSnapshot
): Promise<DraftSnapshot> {
  const current = await readLiveDraft();
  if (!current)
    throw new ApiError(
      'NOT_FOUND',
      'Your saved registration has expired. Please start again.'
    );
  const next = update({ ...current, company: { ...current.company } });
  next.updatedAt = Date.now();
  next.expiresAt = next.updatedAt + DRAFT_TTL_MS;
  next.step = liveStep(next);
  await writeLiveDraft(next);
  return next;
}

/* ---- demo OTP internals ---- */
const MOCK_OTP = '123456';
const OTP_TTL_MS = 5 * 60_000;
const RESEND_MS = 30_000;
const MAX_ATTEMPTS = 5; // wrong-code attempts per code
const MAX_SENDS = 3; // OTP notifications per draft + channel per window
const SEND_WINDOW_MS = 60 * 60_000;
const LOCK_MS = 15 * 60_000;
const DRAFT_TTL_MS = 7 * 24 * 3600_000;
const client_id = import.meta.env.VITE_CLIENT_ID;
type OtpKey = `${string}:${OtpChannel | 'resume'}`;
type OtpEntry = {
  code: string;
  expiresAt: number;
  sentAt: number;
  attempts: number;
  lockedUntil?: number;
};
const otps = new Map<OtpKey, OtpEntry>();

/**
 * Send quota, persisted so a page refresh can't reset it in the mock.
 * Real backend: an atomic counter with TTL (e.g. Redis INCR + EXPIRE) keyed by
 * draft + channel, and additionally by destination (email/phone) and client IP,
 * so changing the number or opening a new draft cannot bypass the limit.
 */
const LOG_KEY = 'onboarding.sendLog';
type SendLog = Record<string, { count: number; windowStart: number }>;
const loadLog = async (): Promise<SendLog> => {
  try {
    const raw = await secureLocalStorageGet(LOG_KEY);
    return JSON.parse(raw || '{}');
  } catch {
    return {};
  }
};
const saveLog = (l: SendLog) => {
  try {
    secureLocalStorageSet(LOG_KEY, JSON.stringify(l));
    // localStorage.setItem(LOG_KEY, JSON.stringify(l));
  } catch {
    /* ignore */
  }
};

const delay = () =>
  new Promise((r) => setTimeout(r, 250 + Math.random() * 250));

/** Issues a code and returns how many further sends are allowed in this window. */
function issue(key: OtpKey): number {
  const now = Date.now();
  const prev = otps.get(key);
  if (prev?.lockedUntil && prev.lockedUntil > now)
    throw new ApiError(
      'LOCKED',
      'Too many incorrect codes. Try again in 15 minutes.',
      {
        retryAfterSec: Math.ceil((prev.lockedUntil - now) / 1000),
      }
    );

  const log = loadLog();
  let q = log[key];
  if (!q || now - q.windowStart >= SEND_WINDOW_MS)
    q = { count: 0, windowStart: now };
  if (q.count >= MAX_SENDS) {
    const retryAfterSec = Math.ceil(
      (q.windowStart + SEND_WINDOW_MS - now) / 1000
    );
    throw new ApiError(
      'SEND_LIMIT',
      `You've requested the maximum of ${MAX_SENDS} codes. Try again in ${Math.ceil(retryAfterSec / 60)} minutes, or contact support.`,
      { retryAfterSec }
    );
  }
  if (prev && now - prev.sentAt < RESEND_MS)
    throw new ApiError(
      'RATE_LIMITED',
      'Please wait a moment before requesting another code.',
      {
        retryAfterSec: Math.ceil((RESEND_MS - (now - prev.sentAt)) / 1000),
      }
    );

  q.count += 1;
  log[key] = q;
  saveLog(log);
  otps.set(key, {
    code: MOCK_OTP,
    expiresAt: now + OTP_TTL_MS,
    sentAt: now,
    attempts: 0,
    lockedUntil: prev?.lockedUntil,
  });
  console.info(
    `[mock] OTP for ${key}: ${MOCK_OTP} (send ${q.count} of ${MAX_SENDS})`
  );
  return MAX_SENDS - q.count;
}
function check(key: OtpKey, code: string): void {
  const now = Date.now();
  const o = otps.get(key);
  if (o?.lockedUntil && o.lockedUntil > now)
    throw new ApiError(
      'LOCKED',
      'Too many incorrect codes. Try again in 15 minutes.',
      {
        retryAfterSec: Math.ceil((o.lockedUntil - now) / 1000),
      }
    );
  if (!o || o.expiresAt < now)
    throw new ApiError(
      'OTP_EXPIRED',
      'This code has expired. Request a new one.'
    );
  if (code !== o.code) {
    o.attempts += 1;
    if (o.attempts >= MAX_ATTEMPTS) {
      o.lockedUntil = now + LOCK_MS;
      throw new ApiError(
        'LOCKED',
        'Too many incorrect codes. Try again in 15 minutes.',
        { retryAfterSec: LOCK_MS / 1000 }
      );
    }
    const attemptsLeft = MAX_ATTEMPTS - o.attempts;
    throw new ApiError(
      'INVALID_OTP',
      `Incorrect code. ${attemptsLeft} ${attemptsLeft === 1 ? 'attempt' : 'attempts'} left.`,
      { attemptsLeft }
    );
  }
  otps.delete(key);
}
const challenge = (
  destinationMasked: string,
  sendsRemaining: number
): OtpChallenge => ({
  destinationMasked,
  expiresInSec: OTP_TTL_MS / 1000,
  resendInSec: RESEND_MS / 1000,
  sendsRemaining,
  maxSends: MAX_SENDS,
});

/* ---- public contract ---- */
export const onboardingApi = {
  /** Checks for an existing account before collecting verification codes. */
  async checkEmailAvailability(emailInput: string): Promise<void> {
    const email = normalizeEmail(emailInput);
    const response = await apiClient.post<{
      exists?: boolean;
      status?: string;
    }>('/v1/user/email-availability', {
      email,
      request_id: crypto.randomUUID(),
    });
    if (response.status === 409) {
      notify.error(
        'An account exists with this email, Please login to access services.',
        { reportable: false }
      );
      throw new ApiError('EMAIL_TAKEN', 'An account exists with this email');
    }

    requireSuccessfulResponse(response);
    const result = unwrapApiData(response);
    const exists = result.exists === false;
  },

  /** Checks the email with the server and creates the encrypted local draft. */
  async startRegistration(input: {
    fullName: string;
    email: string;
    password: string;
    captchaToken: string;
  }): Promise<DraftSnapshot> {
    await this.checkEmailAvailability(input.email);
    const email = normalizeEmail(input.email);
    if (
      input.fullName.trim().length < 2 ||
      !isEmail(email) ||
      !passwordChecks(input.password).every((c) => c.ok)
    )
      throw new ApiError('VALIDATION', 'Check your details and try again.');
    const draft: DraftSnapshot = {
      draftId: crypto.randomUUID(),
      step: 'verify-email',
      fullName: input.fullName.trim(),
      email,
      emailVerified: false,
      phoneVerified: false,
      company: {},
      updatedAt: Date.now(),
      expiresAt: Date.now() + DRAFT_TTL_MS,
    };
    await Promise.all([
      writeLiveDraft(draft),
      secureLocalStorageSet(LIVE_PASSWORD_KEY, input.password),
      secureLocalStorageSet(LIVE_CAPTCHA_KEY, input.captchaToken),
    ]);
    return draft;
  },

  /** Generates an OTP through the API, except for the demo OTP stub. */
  async sendOtp(input: {
    draftId: string;
    channel: OtpChannel;
  }): Promise<OtpChallenge> {
    const draft = await readLiveDraft();
    if (!draft || draft.draftId !== input.draftId)
      throw new ApiError(
        'NOT_FOUND',
        'Your saved registration has expired. Please start again.'
      );
    const value = input.channel === 'email' ? draft.email : draft.phone;
    if (!value)
      throw new ApiError(
        'VALIDATION',
        input.channel === 'email'
          ? 'Email address is missing.'
          : 'Add your mobile number first.'
      );
    const type = input.channel === 'email' ? 'email' : 'phone';
    const requestId = crypto.randomUUID();
    const session = {
      user_id: draft.draftId,
      type,
      value,
      request_id: requestId,
    };
    await secureLocalStorageSet(
      `pc.onboarding.otp.${input.channel}`,
      JSON.stringify(session)
    );
    if (await isDemoMode()) {
      await delay();
      const left = issue(`${draft.draftId}:${input.channel}`);
      return {
        ...challenge(
          input.channel === 'email'
            ? maskEmail(draft.email)
            : maskPhone(draft.phone!),
          left
        ),
        requestId,
      };
    }
    const response = await apiClient.post<
      Partial<OtpChallenge> & {
        expires_in?: number;
        resend_in?: number;
        sends_remaining?: number;
        max_sends?: number;
        destination_masked?: string;
      }
    >(OTP_GENERATE_ENDPOINT, { ...session, validity: OTP_VALIDITY_MINUTES });
    requireSuccessfulResponse(response);
    const result = unwrapApiData(response);
    return {
      destinationMasked:
        result.destinationMasked ??
        result.destination_masked ??
        (input.channel === 'email'
          ? maskEmail(draft.email)
          : maskPhone(draft.phone!)),
      expiresInSec:
        result.expiresInSec ?? result.expires_in ?? OTP_VALIDITY_MINUTES * 60,
      resendInSec: result.resendInSec ?? result.resend_in ?? RESEND_MS / 1000,
      sendsRemaining:
        result.sendsRemaining ?? result.sends_remaining ?? MAX_SENDS - 1,
      maxSends: result.maxSends ?? result.max_sends ?? MAX_SENDS,
      requestId,
    };
  },

  /** Verifies via API, except for the demo OTP stub. */
  async verifyOtp(input: {
    draftId: string;
    channel: OtpChannel;
    code: string;
    requestId?: string;
  }): Promise<DraftSnapshot> {
    const demo = await isDemoMode();
    const key = `pc.onboarding.otp.${input.channel}`;
    const raw = await secureLocalStorageGet(key);
    let session: {
      user_id: string;
      type: string;
      value: string;
      request_id: string;
    } | null = null;
    try {
      session = raw ? JSON.parse(raw) : null;
    } catch {
      session = null;
    }
    if (
      !session ||
      session.user_id !== input.draftId ||
      (input.requestId && session.request_id !== input.requestId)
    )
      throw new ApiError(
        'OTP_EXPIRED',
        'This code is no longer current. Request a new one.'
      );
    if (demo) {
      await delay();
      check(`${input.draftId}:${input.channel}`, input.code);
    } else {
      const response = await apiClient.post(OTP_VALIDATE_ENDPOINT, {
        ...session,
        validity: OTP_VALIDITY_MINUTES,
        otp: input.code,
      });
      requireSuccessfulResponse(response);
    }
    await secureLocalStorageRemove(key);
    return updateLiveDraft((draft) => ({
      ...draft,
      emailVerified: input.channel === 'email' ? true : draft.emailVerified,
      phoneVerified: input.channel === 'phone' ? true : draft.phoneVerified,
    }));
  },

  /** Stores phone changes locally and invalidates verification when changed. */
  async savePhone(input: {
    draftId: string;
    phone: string;
  }): Promise<DraftSnapshot> {
    const phone = normalizeUaeMobile(input.phone);
    if (!phone)
      throw new ApiError('VALIDATION', 'Enter a valid UAE mobile number.');
    const current = await readLiveDraft();
    if (!current || current.draftId !== input.draftId)
      throw new ApiError(
        'NOT_FOUND',
        'Your saved registration has expired. Please start again.'
      );
    const updated = await updateLiveDraft((draft) => ({
      ...draft,
      phone,
      phoneVerified: phone === draft.phone ? draft.phoneVerified : false,
    }));
    if (phone !== current.phone)
      await secureLocalStorageRemove('pc.onboarding.otp.phone');
    return updated;
  },

  /** Stores company details in the encrypted draft. */
  async saveCompany(input: {
    draftId: string;
    company: Partial<CompanyDetails>;
  }): Promise<DraftSnapshot> {
    const draft = await readLiveDraft();
    if (!draft || draft.draftId !== input.draftId)
      throw new ApiError(
        'NOT_FOUND',
        'Your saved registration has expired. Please start again.'
      );
    if (!draft.emailVerified || !draft.phoneVerified)
      throw new ApiError(
        'INCOMPLETE',
        'Verify your email and mobile number first.'
      );
    return updateLiveDraft((current) => ({
      ...current,
      company: { ...current.company, ...input.company },
    }));
  },

  /** Submits the onboarding data to the server in every mode. */
  async submit(input: { draftId: string; approval_flag: boolean }): Promise<{
    reference: string;
    email: string;
    userId?: string;
    deviceEnrollmentToken?: string;
  }> {
    const draft = await readLiveDraft();
    const password = await secureLocalStorageGet(LIVE_PASSWORD_KEY);
    const captchaToken = await secureLocalStorageGet(LIVE_CAPTCHA_KEY);
    if (!draft || draft.draftId !== input.draftId)
      throw new ApiError(
        'NOT_FOUND',
        'Your saved registration has expired. Please start again.'
      );
    if (liveStep(draft) !== 'review')
      throw new ApiError('INCOMPLETE', 'Some required details are missing.');
    if (!password)
      throw new ApiError(
        'VALIDATION',
        'Your password was not available. Please restart registration.'
      );
    const req_reference = `WPS-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const payloadObj = {
      ...draft,
      password,
      captcha_token: captchaToken,
      approval_flag: input.approval_flag,
      client_id,
      reference: req_reference,
    };
    const clientSessionId = getOrCreateClientSessionId('onboarding');
    let createdUserId: string | undefined;
    let deviceEnrollmentToken: string | undefined;

    try {
      const response = await apiClient.post<{
        user_id?: string;
        deviceEnrollmentToken?: string;
      }>('v1/user/self/onboarding', payloadObj, {
        headers: { 'X-Client-Session-Id': clientSessionId },
      });
      if (response.status !== 200 && response.status !== 201) {
        const message = responseErrorMessage(response);
        notify.warning(`Error while processing: ${message}`);
        throw new ApiError('VALIDATION', message);
      }
      createdUserId = response.data?.user_id;
      deviceEnrollmentToken = response.data?.deviceEnrollmentToken;

      notify.success('User created successfully, Thank you for registering.');
      await clearLiveDraft();
    } catch (error) {
      if (!(error instanceof ApiError))
        notify.error(
          'Something went wrong, Please try again. Raise a bug issue if this repeats.'
        );
      throw error;
    }

    const reference = req_reference;

    return {
      reference,
      email: draft.email,
      userId: createdUserId,
      deviceEnrollmentToken,
    };
  },

  /** GET /onboarding/drafts/:id/hint  (non-sensitive, for the resume screen) */
  async getDraftHint(
    draftId: string
  ): Promise<{ emailMasked: string; step: OnboardingStep } | null> {
    const draft = await readLiveDraft();
    if (!draft || draft.draftId !== draftId || draft.expiresAt < Date.now())
      return null;
    return { emailMasked: maskEmail(draft.email), step: liveStep(draft) };
  },

  /** POST /onboarding/resume  (always answers the same way to avoid account enumeration) */
  async requestResume(ref: {
    draftId?: string;
    email?: string;
  }): Promise<OtpChallenge> {
    const draft = await readLiveDraft();
    const value =
      draft?.email ?? (ref.email ? normalizeEmail(ref.email) : undefined);
    if (!draft || !value)
      throw new ApiError(
        'NOT_FOUND',
        'We could not find a saved registration.'
      );
    const requestId = crypto.randomUUID();
    const session = {
      user_id: draft.draftId,
      type: 'email',
      value,
      request_id: requestId,
    };
    await secureLocalStorageSet(
      'pc.onboarding.otp.resume',
      JSON.stringify(session)
    );
    if (await isDemoMode()) {
      await delay();
      const left = issue(`${draft.draftId}:resume`);
      return { ...challenge(maskEmail(value), left), requestId };
    }
    const response = await apiClient.post<
      Partial<OtpChallenge> & {
        expires_in?: number;
        resend_in?: number;
        sends_remaining?: number;
        max_sends?: number;
        destination_masked?: string;
      }
    >(OTP_GENERATE_ENDPOINT, { ...session, validity: OTP_VALIDITY_MINUTES });
    requireSuccessfulResponse(response);
    const result = unwrapApiData(response);
    return {
      destinationMasked:
        result.destinationMasked ??
        result.destination_masked ??
        maskEmail(value),
      expiresInSec:
        result.expiresInSec ?? result.expires_in ?? OTP_VALIDITY_MINUTES * 60,
      resendInSec: result.resendInSec ?? result.resend_in ?? RESEND_MS / 1000,
      sendsRemaining:
        result.sendsRemaining ?? result.sends_remaining ?? MAX_SENDS - 1,
      maxSends: result.maxSends ?? result.max_sends ?? MAX_SENDS,
      requestId,
    };
  },

  /** POST /onboarding/resume/verify  -> full snapshot so the wizard reopens at the right step */
  async verifyResume(input: {
    draftId?: string;
    email?: string;
    code: string;
    requestId?: string;
  }): Promise<DraftSnapshot> {
    const raw = await secureLocalStorageGet('pc.onboarding.otp.resume');
    let session: {
      user_id: string;
      type: string;
      value: string;
      request_id: string;
    } | null = null;
    try {
      session = raw ? JSON.parse(raw) : null;
    } catch {
      session = null;
    }
    if (
      !session ||
      (input.draftId && session.user_id !== input.draftId) ||
      (input.requestId && session.request_id !== input.requestId)
    )
      throw new ApiError(
        'OTP_EXPIRED',
        'This code is no longer current. Request a new one.'
      );
    if (await isDemoMode()) {
      await delay();
      check(`${session.user_id}:resume`, input.code);
    } else {
      const response = await apiClient.post(OTP_VALIDATE_ENDPOINT, {
        ...session,
        validity: OTP_VALIDITY_MINUTES,
        otp: input.code,
      });
      requireSuccessfulResponse(response);
    }
    await secureLocalStorageRemove('pc.onboarding.otp.resume');
    return updateLiveDraft((current) => ({ ...current, emailVerified: true }));
  },

  /** DELETE /onboarding/drafts/:id */
  async discardDraft(draftId: string): Promise<void> {
    const draft = await readLiveDraft();
    if (draft?.draftId === draftId) await clearLiveDraft();
  },
};
