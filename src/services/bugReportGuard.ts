import {
  secureLocalStorageGet,
  secureLocalStorageRemove,
  secureLocalStorageSet,
} from './secureStorage.ts';

export const BUG_REPORT_LIMITS = {
  duplicateCooldownMs: 5 * 60 * 1000,
  rateWindowMs: 60 * 1000,
  maxPerMinute: 5,
  sessionWindowMs: 12 * 60 * 60 * 1000,
  maxPerSession: 20,
  circuitOpenMs: 15 * 60 * 1000,
} as const;

const STATE_KEY = 'wps_connect_bug_report_guard_v1';
const LOCK_KEY = `${STATE_KEY}:lock`;
const LOCK_LEASE_MS = 2 * 60 * 1000;

export interface StorageLike {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

interface GuardState {
  recent: number[];
  fingerprints: Record<string, number>;
  sessionStartedAt: number;
  sessionCount: number;
  circuitUntil: number;
}

export type GuardBlockReason =
  | 'in-flight'
  | 'duplicate'
  | 'rate'
  | 'session'
  | 'circuit';

export interface GuardReservation {
  allowed: boolean;
  reason?: GuardBlockReason;
  retryAfterMs?: number;
  release(): Promise<void>;
  tripCircuit(status: number, now?: number): Promise<void>;
}

const EMPTY_STATE = (): GuardState => ({
  recent: [],
  fingerprints: {},
  sessionStartedAt: 0,
  sessionCount: 0,
  circuitUntil: 0,
});

const encryptedStorage: StorageLike = {
  getItem: secureLocalStorageGet,
  setItem: secureLocalStorageSet,
  removeItem: async (key) => secureLocalStorageRemove(key),
};

function parseState(raw: string | null): GuardState {
  if (!raw) return EMPTY_STATE();
  try {
    const value = JSON.parse(raw) as Partial<GuardState>;
    return {
      recent: Array.isArray(value.recent)
        ? value.recent.filter((at): at is number => Number.isFinite(at))
        : [],
      fingerprints:
        value.fingerprints && typeof value.fingerprints === 'object'
          ? value.fingerprints
          : {},
      sessionStartedAt: Number(value.sessionStartedAt) || 0,
      sessionCount: Number(value.sessionCount) || 0,
      circuitUntil: Number(value.circuitUntil) || 0,
    };
  } catch {
    return EMPTY_STATE();
  }
}

function makeToken(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

/** Cross-tab dedupe, sliding-window/session caps, and report-endpoint circuit breaker. */
export class BugReportGuard {
  private readonly storage: StorageLike | null;
  private memoryState = EMPTY_STATE();
  private inFlight = false;

  constructor(storage: StorageLike | null = encryptedStorage) {
    this.storage = storage;
  }

  async reserve(
    fingerprint: string | null,
    now = Date.now()
  ): Promise<GuardReservation> {
    if (this.inFlight) return this.blocked('in-flight');
    const lease = await this.acquireLease(now);
    if (this.storage && !lease) return this.blocked('in-flight');

    const state = this.normalizeState(await this.readState(), now);
    if (state.circuitUntil > now) {
      await this.writeState(state);
      await this.releaseLease(lease);
      return this.blocked('circuit', state.circuitUntil - now);
    }
    const lastFingerprintTime = fingerprint
      ? state.fingerprints[fingerprint]
      : undefined;
    if (
      fingerprint &&
      lastFingerprintTime !== undefined &&
      now - lastFingerprintTime < BUG_REPORT_LIMITS.duplicateCooldownMs
    ) {
      await this.writeState(state);
      await this.releaseLease(lease);
      return this.blocked(
        'duplicate',
        BUG_REPORT_LIMITS.duplicateCooldownMs - (now - lastFingerprintTime)
      );
    }
    if (state.recent.length >= BUG_REPORT_LIMITS.maxPerMinute) {
      const retryAfter = state.recent[0] + BUG_REPORT_LIMITS.rateWindowMs - now;
      await this.writeState(state);
      await this.releaseLease(lease);
      return this.blocked('rate', Math.max(1, retryAfter));
    }
    if (state.sessionCount >= BUG_REPORT_LIMITS.maxPerSession) {
      await this.writeState(state);
      await this.releaseLease(lease);
      return this.blocked(
        'session',
        Math.max(
          1,
          state.sessionStartedAt + BUG_REPORT_LIMITS.sessionWindowMs - now
        )
      );
    }

    state.recent.push(now);
    state.sessionCount += 1;
    if (fingerprint) state.fingerprints[fingerprint] = now;
    await this.writeState(state);
    this.inFlight = true;
    let released = false;
    return {
      allowed: true,
      release: async () => {
        if (released) return;
        released = true;
        this.inFlight = false;
        await this.releaseLease(lease);
      },
      tripCircuit: async (status, at = Date.now()) => {
        if (status !== 403 && status !== 429 && status < 500) return;
        const latest = await this.readState();
        latest.circuitUntil = Math.max(
          latest.circuitUntil,
          at + BUG_REPORT_LIMITS.circuitOpenMs
        );
        await this.writeState(latest);
      },
    };
  }

  async reset(now = Date.now()): Promise<void> {
    this.memoryState = { ...EMPTY_STATE(), sessionStartedAt: now };
    try {
      await this.storage?.removeItem(STATE_KEY);
      await this.storage?.removeItem(LOCK_KEY);
    } catch {
      // Keep the in-memory guard available when storage is disabled.
    }
  }

  private blocked(
    reason: GuardBlockReason,
    retryAfterMs?: number
  ): GuardReservation {
    return {
      allowed: false,
      reason,
      retryAfterMs,
      async release() {},
      async tripCircuit() {},
    };
  }

  private async acquireLease(now: number): Promise<string | null> {
    if (!this.storage) return 'memory';
    try {
      const current = await this.storage.getItem(LOCK_KEY);
      if (current) {
        const lease = JSON.parse(current) as { token?: string; until?: number };
        if (typeof lease.until === 'number' && lease.until > now) return null;
      }
      const token = makeToken();
      await this.storage.setItem(
        LOCK_KEY,
        JSON.stringify({ token, until: now + LOCK_LEASE_MS })
      );
      const confirmed = JSON.parse((await this.storage.getItem(LOCK_KEY)) ?? '{}') as {
        token?: string;
      };
      return confirmed.token === token ? token : null;
    } catch {
      return 'memory';
    }
  }

  private async releaseLease(token: string | null): Promise<void> {
    if (!token || token === 'memory') return;
    try {
      const lease = JSON.parse((await this.storage?.getItem(LOCK_KEY)) ?? '{}') as {
        token?: string;
      };
      if (lease.token === token) await this.storage?.removeItem(LOCK_KEY);
    } catch {
      // The lease expires automatically if storage becomes unavailable.
    }
  }

  private async readState(): Promise<GuardState> {
    if (!this.storage) return { ...this.memoryState };
    try {
      const raw = await this.storage.getItem(STATE_KEY);
      return parseState(raw);
    } catch {
      return { ...this.memoryState };
    }
  }

  private async writeState(state: GuardState): Promise<void> {
    this.memoryState = state;
    try {
      await this.storage?.setItem(STATE_KEY, JSON.stringify(state));
    } catch {
      // Enforce per-instance limits even when persistent storage is blocked.
    }
  }

  private normalizeState(state: GuardState, now: number): GuardState {
    const sessionExpired =
      !state.sessionStartedAt ||
      now - state.sessionStartedAt >= BUG_REPORT_LIMITS.sessionWindowMs;
    if (sessionExpired) {
      state.sessionStartedAt = now;
      state.sessionCount = 0;
      state.recent = [];
      state.fingerprints = {};
      state.circuitUntil = 0;
    }
    state.recent = state.recent
      .filter((at) => now - at < BUG_REPORT_LIMITS.rateWindowMs)
      .sort((a, b) => a - b);
    for (const [key, at] of Object.entries(state.fingerprints)) {
      if (now - at >= BUG_REPORT_LIMITS.duplicateCooldownMs) {
        delete state.fingerprints[key];
      }
    }
    if (state.circuitUntil <= now) state.circuitUntil = 0;
    return state;
  }
}

export function createExceptionFingerprint(input: {
  name: string;
  message: string;
  stack?: string;
  route: string;
  now?: number;
}): string {
  const day = new Date(input.now ?? Date.now()).toISOString().slice(0, 10);
  const topFrame =
    input.stack
      ?.split('\n')
      .map((line) => line.trim())
      .find((line) => line.startsWith('at ') || line.includes('@'))
      ?.slice(0, 500) ?? '';
  const source = [
    day,
    input.name.slice(0, 100),
    input.message.slice(0, 500),
    topFrame,
    input.route,
  ].join('|');
  let hash = 0x811c9dc5;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${day}:${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export function isBugReportFailure(
  error: unknown,
  exchange?: { source?: string; url?: string },
  configuredEndpoint?: string
): boolean {
  const source = exchange?.source?.toLowerCase() ?? '';
  if (/bug[-_ ]?report|bugreportservice|report[-_ ]?transport/.test(source))
    return true;
  const stack =
    error instanceof Error ? (error.stack?.toLowerCase() ?? '') : '';
  if (/bugreportservice|httptransport/.test(stack)) return true;

  if (exchange?.url) {
    try {
      const url = new URL(exchange.url, globalThis.location?.href);
      if (/(?:^|\/)bug-reports?(?:\/|$)/i.test(url.pathname)) return true;
      if (configuredEndpoint) {
        const configured = new URL(
          configuredEndpoint,
          globalThis.location?.href
        );
        if (
          configured.origin === url.origin &&
          configured.pathname === url.pathname
        )
          return true;
      }
    } catch {
      if (configuredEndpoint && exchange.url === configuredEndpoint)
        return true;
    }
  }
  return false;
}

export function getReportFailureStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const status = (error as { status?: unknown }).status;
  return typeof status === 'number' && Number.isFinite(status) ? status : null;
}
