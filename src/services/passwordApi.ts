/**
 * Have I Been Pwned "Pwned Passwords" range check (k-anonymity):
 * only the first 5 hex chars of the SHA-1 hash leave the browser; the match is
 * done locally against the returned suffixes. The password is never sent.
 *
 * Production: point HIBP_RANGE_URL at your own backend proxy (caching, audit,
 * CSP-friendly, and it can add the `Add-Padding: true` header).
 * The check is advisory: any failure resolves to 'unavailable' and never blocks.
 */
export type BreachResult =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'clean' }
  | { status: 'found'; count: number }
  | { status: 'unavailable' };

export const HIBP_MODE = 'live' as 'live' | 'mock'; // set to 'mock' for offline demos
const HIBP_RANGE_URL = 'https://api.pwnedpasswords.com/range/';
const TIMEOUT_MS = 4000;

async function sha1Upper(text: string) {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export const passwordApi = {
  async checkBreach(password: string): Promise<BreachResult> {
    if (HIBP_MODE === 'mock') {
      await new Promise((r) => setTimeout(r, 400));
      return /password|123456|qwerty|welcome|admin/i.test(password) ? { status: 'found', count: 5704 } : { status: 'clean' };
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      if (!globalThis.crypto?.subtle) return { status: 'unavailable' }; // needs HTTPS / localhost
      const hash = await sha1Upper(password);
      const res = await fetch(HIBP_RANGE_URL + hash.slice(0, 5), { signal: ctrl.signal });
      if (!res.ok) return { status: 'unavailable' };
      const suffix = hash.slice(5);
      for (const line of (await res.text()).split('\n')) {
        const [candidate, n] = line.trim().split(':');
        if (candidate === suffix) {
          const count = parseInt(n, 10);
          return count > 0 ? { status: 'found', count } : { status: 'clean' }; // 0 = padding row
        }
      }
      return { status: 'clean' };
    } catch {
      return { status: 'unavailable' };
    } finally {
      clearTimeout(timer);
    }
  },
};
