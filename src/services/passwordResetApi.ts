/**
 * MOCK PASSWORD-RESET API.  POST /auth/password-reset/request
 *
 * Contract: the response is identical whether or not an account exists for the
 * email, so the endpoint can't be used to discover registered users. Backend
 * checklist: single-use reset token, stored hashed, short expiry; email sent
 * asynchronously (queue) so response time doesn't leak existence; throttle per
 * email and per IP; invalidate older tokens when a new one is issued.
 */
import { ApiError } from './onboardingApi';
import { mockConsumeCaptchaToken } from './captchaApi';
import { normalizeEmail } from '../services/validation';

const LOG_KEY = 'mock.passwordReset.log';
const MAX_REQUESTS = 3; // per email per window
const WINDOW_MS = 60 * 60_000;

type Log = Record<string, { count: number; windowStart: number }>;
const load = (): Log => {
  try {
    return JSON.parse(localStorage.getItem(LOG_KEY) || '{}');
  } catch {
    return {};
  }
};
const save = (l: Log) => {
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(l));
  } catch {
    /* ignore */
  }
};

export const passwordResetApi = {
  async requestReset(input: {
    email: string;
    captchaToken: string;
  }): Promise<{ accepted: true }> {
    await new Promise((r) => setTimeout(r, 700)); // constant latency, regardless of outcome
    if (!mockConsumeCaptchaToken(input.captchaToken))
      throw new ApiError(
        'CAPTCHA_INVALID',
        'Security check expired. Enter the new code and try again.'
      );

    const email = normalizeEmail(input.email);
    const now = Date.now();
    const log = load();
    let q = log[email];
    if (!q || now - q.windowStart >= WINDOW_MS)
      q = { count: 0, windowStart: now };
    if (q.count < MAX_REQUESTS) {
      q.count += 1;
      log[email] = q;
      save(log);
      console.info(
        `[mock] password reset link "sent" to ${email} (${q.count} of ${MAX_REQUESTS})`
      );
    } // over the limit: silently skip sending, still answer the same way
    return { accepted: true };
  },
};
