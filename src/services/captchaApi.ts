/**
 * MOCK CAPTCHA API. Swap the bodies of `generate` and `verify` for real HTTP
 * calls later; the signatures are the contract the <Captcha> component uses.
 *  - generate(): POST /captcha            -> { challengeId, image, length }
 *  - verify():   POST /captcha/verify     -> { valid, token?, expired? }
 * The returned token is sent with the login / registration request and must be
 * re-verified (single use) by the backend.
 */
import type { CaptchaChallenge } from '../types/onboarding';

const CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LENGTH = 5;
const MAX_TRIES = 5;
const TTL_MS = 5 * 60_000;

const challenges = new Map<
  string,
  { answer: string; tries: number; expiresAt: number }
>();
const tokens = new Set<string>();
const delay = (ms = 250) => new Promise((r) => setTimeout(r, ms));

function randomInts(n: number, max: number) {
  const buf = new Uint32Array(n);
  crypto.getRandomValues(buf);
  return Array.from(buf, (v) => v % max);
}

function renderSvg(code: string, jitter: number[]) {
  const w = 190,
    h = 58,
    step = w / (code.length + 1);
  const paths = [0, 1, 2, 3]
    .map(
      (i) =>
        `<path fill="none" stroke="#18A7B5" stroke-opacity=".45" stroke-width="1.6" d="M0 ${8 + jitter[i] * 42} C ${50 + jitter[i + 4] * 30} ${jitter[i + 8] * h}, ${110 + jitter[i + 8] * 30} ${jitter[i + 4] * h}, ${w} ${8 + jitter[i + 8] * 42}"/>`
    )
    .join('');
  const text = code
    .split('')
    .map((ch, i) => {
      const r = (jitter[i + 12] - 0.5) * 34;
      const x = step * (i + 1);
      const y = 38 + (jitter[i + 12 + code.length] - 0.5) * 10;
      return `<text x="${x}" y="${y}" text-anchor="middle" font-size="30" font-weight="800" font-family="Inter, Arial, sans-serif" fill="${i % 2 ? '#264B56' : '#367588'}" transform="rotate(${r} ${x} ${y})">${ch}</text>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#eef9fa"/>${paths}${text}</svg>`;
}

export const captchaApi = {
  async generate(): Promise<CaptchaChallenge> {
    await delay();
    const code = randomInts(LENGTH, CHARS.length)
      .map((i) => CHARS[i])
      .join('');
    const jitter = randomInts(LENGTH * 2 + 12, 1000).map((v) => v / 1000);
    const challengeId = crypto.randomUUID();
    challenges.set(challengeId, {
      answer: code,
      tries: 0,
      expiresAt: Date.now() + TTL_MS,
    });
    return {
      challengeId,
      image: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(renderSvg(code, jitter))}`,
      length: LENGTH,
    };
  },

  async verify(
    challengeId: string,
    answer: string
  ): Promise<{ valid: boolean; expired?: boolean; token?: string }> {
    await delay(200);
    const c = challenges.get(challengeId);
    if (!c || c.expiresAt < Date.now()) {
      challenges.delete(challengeId);
      return { valid: false, expired: true };
    }
    if (answer.trim().toUpperCase() === c.answer) {
      challenges.delete(challengeId);
      const token = `mock-captcha-${crypto.randomUUID()}`;
      tokens.add(token);
      return { valid: true, token };
    }
    if (++c.tries >= MAX_TRIES) {
      challenges.delete(challengeId);
      return { valid: false, expired: true };
    }
    return { valid: false };
  },
};

/** MOCK-SERVER ONLY: stands in for the backend re-checking a single-use token. */
export function mockConsumeCaptchaToken(token?: string) {
  if (!token || !tokens.has(token)) return false;
  tokens.delete(token);
  return true;
}
