import { useSyncExternalStore } from 'react';
import { createStore } from './createStore';

/**
 * User-inactivity session manager: tracks genuine user activity (throttled DOM
 * events + active API traffic), syncs it across tabs via BroadcastChannel +
 * localStorage so activity in any tab keeps the session alive everywhere, and
 * exposes the countdown state the root-mounted warning modal renders.
 *
 * 15-minute hard idle timeout; warning at T-60s. Sign-out runs through the
 * host app's signOut callback so cleanup happens in one place.
 */

export const IDLE_TIMEOUT_MS = 15 * 60 * 1000;
export const WARNING_LEAD_MS = 60 * 1000; // countdown starts at T-60s

const ACTIVITY_STORAGE_KEY = 'wps_connect_last_activity';
const CHANNEL_NAME = 'wps_connect_session_activity';
/** Throttle window for high-frequency DOM events and storage writes. */
const THROTTLE_MS = 10_000;
/** Backstop tick for the countdown display. */
const TICK_MS = 1_000;
/** Periodic inactivity sweep; logout only fires past the full idle window. */
const SWEEP_MS = 20_000;

export interface SessionActivityState {
  /** True while the pre-logout warning modal is showing. */
  warning: boolean;
  /** Seconds left on the countdown while `warning` is true. */
  secondsLeft: number;
}

const IDLE_STATE: SessionActivityState = {
  warning: false,
  secondsLeft: WARNING_LEAD_MS / 1000,
};

const store = createStore<SessionActivityState>(IDLE_STATE);

let started = false;
let channel: BroadcastChannel | null = null;
let tickHandle: ReturnType<typeof setInterval> | undefined;
let sweepHandle: ReturnType<typeof setInterval> | undefined;
let warningTimer: ReturnType<typeof setTimeout> | undefined;
let logoutTimer: ReturnType<typeof setTimeout> | undefined;
let lastActivityAt = Date.now();
let lastPersist = 0;
let signOutFn: (() => Promise<void> | void) | null = null;

/** Marks that a critical operation (upload, multi-step submit) is running. */
let criticalOps = 0;
export function beginCriticalOperation(): void {
  criticalOps += 1;
  markActive();
}
export function endCriticalOperation(): void {
  criticalOps = Math.max(0, criticalOps - 1);
}

/** True when any tab recorded activity within the idle window. */
export function isUserActive(): boolean {
  return Date.now() - lastActivityAt < IDLE_TIMEOUT_MS;
}

function resetStore() {
  if (store.get().warning) store.set(IDLE_STATE);
}

/** Records user activity: throttled, broadcast to other tabs. */
export function markActive(broadcast = true): void {
  const now = Date.now();
  if (now - lastActivityAt < THROTTLE_MS && now - lastPersist < THROTTLE_MS)
    return;
  lastActivityAt = now;
  lastPersist = now;
  scheduleTimers();
  resetStore();
  if (broadcast) {
    try {
      localStorage.setItem(ACTIVITY_STORAGE_KEY, String(now));
    } catch {
      /* storage may be disabled */
    }
    channel?.postMessage(now);
  }
}

function adoptExternalActivity(ts: number): void {
  if (ts <= lastActivityAt) return;
  lastActivityAt = ts;
  lastPersist = ts;
  scheduleTimers();
  resetStore();
}

function scheduleTimers() {
  const idleMs = Date.now() - lastActivityAt;
  const untilWarning = IDLE_TIMEOUT_MS - WARNING_LEAD_MS - idleMs;
  const untilLogout = IDLE_TIMEOUT_MS - idleMs;
  if (warningTimer) clearTimeout(warningTimer);
  if (logoutTimer) clearTimeout(logoutTimer);
  warningTimer = setTimeout(showWarning, Math.max(0, untilWarning));
  logoutTimer = setTimeout(hardLogout, Math.max(0, untilLogout));
}

function showWarning() {
  if (Date.now() - lastActivityAt < IDLE_TIMEOUT_MS - WARNING_LEAD_MS) return;
  store.set({
    warning: true,
    secondsLeft: Math.max(
      0,
      Math.ceil((IDLE_TIMEOUT_MS - (Date.now() - lastActivityAt)) / 1000)
    ),
  });
}

function hardLogout() {
  if (Date.now() - lastActivityAt < IDLE_TIMEOUT_MS) {
    // Stale timer (a newer activity arrived): re-arm.
    scheduleTimers();
    return;
  }
  if (criticalOps > 0) {
    // Never log out mid-operation: keep the session alive until it ends.
    logoutTimer = setTimeout(hardLogout, 30_000);
    return;
  }
  void signOutFn?.();
}

/**
 * Periodic sweep that independently compares elapsed inactivity against the
 * idle window, so logout cannot be missed if a timeout was dropped (throttled
 * background tabs, timer clamping). It re-checks elapsed time before firing.
 */
function sweep(): void {
  if (Date.now() - lastActivityAt >= IDLE_TIMEOUT_MS) hardLogout();
}

function onTick(): void {
  if (criticalOps > 0) {
    markActive();
    return;
  }
  const remaining = IDLE_TIMEOUT_MS - (Date.now() - lastActivityAt);
  if (remaining <= 0) return; // logoutTimer owns the hard exit
  if (!store.get().warning) return;
  const left = Math.max(0, Math.ceil(remaining / 1000));
  if (store.get().secondsLeft !== left)
    store.set((s) => ({ ...s, secondsLeft: left }));
}

/** Wires the actual sign-out; called by the session layer at startup. */
export function configureSessionActivity(
  signOut: () => Promise<void> | void
): void {
  signOutFn = signOut;
}

export function startSessionActivityTracking(): void {
  if (started) return;
  started = true;
  lastActivityAt = Date.now();
  lastPersist = 0;
  try {
    const stored = Number(localStorage.getItem(ACTIVITY_STORAGE_KEY) ?? '');
    if (Number.isFinite(stored) && stored > 0) lastActivityAt = stored;
  } catch {
    /* storage may be disabled */
  }
  scheduleTimers();
  tickHandle = setInterval(onTick, TICK_MS);
  sweepHandle = setInterval(sweep, SWEEP_MS);

  const throttled = () => markActive();
  const events = [
    'mousemove',
    'mousedown',
    'keydown',
    'scroll',
    'touchstart',
    'click',
  ] as const;
  for (const e of events)
    window.addEventListener(e, throttled, { passive: true, capture: true });
  listenersActive = () => {
    for (const e of events)
      window.removeEventListener(e, throttled, { capture: true });
  };

  try {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (e: MessageEvent) => {
      const ts = Number(e.data);
      if (Number.isFinite(ts)) adoptExternalActivity(ts);
    };
  } catch {
    channel = null;
  }
  window.addEventListener('storage', onStorage);
}

function onStorage(e: StorageEvent): void {
  if (e.key === ACTIVITY_STORAGE_KEY && e.newValue) {
    const ts = Number(e.newValue);
    if (Number.isFinite(ts)) adoptExternalActivity(ts);
  }
}

let listenersActive: (() => void) | null = null;

export function stopSessionActivityTracking(): void {
  if (!started) return;
  try {
    localStorage.removeItem(ACTIVITY_STORAGE_KEY);
  } catch {
    /* storage may be disabled */
  }
  channel?.close();
  channel = null;
  if (tickHandle) clearInterval(tickHandle);
  tickHandle = undefined;
  if (sweepHandle) clearInterval(sweepHandle);
  sweepHandle = undefined;
  if (warningTimer) clearTimeout(warningTimer);
  warningTimer = undefined;
  if (logoutTimer) clearTimeout(logoutTimer);
  logoutTimer = undefined;
  listenersActive?.();
  listenersActive = null;
  window.removeEventListener('storage', onStorage);
  started = false;
  store.set(IDLE_STATE);
}

export function useSessionActivity(): SessionActivityState {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
