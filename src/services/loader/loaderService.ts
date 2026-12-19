import { useEffect, useSyncExternalStore } from 'react';
import { createStore } from '../createStore';

export interface LoaderOptions {
  message?: string;
  description?: string;
  /** 0-100 for a determinate bar; omit for an indeterminate loader. */
  progress?: number | null;
  /** Shows a Cancel button. */
  cancellable?: boolean;
  onCancel?: () => void;
  /** Skip the anti-flicker delay. Use for deliberate, user-initiated actions (sign-in, submit). */
  immediate?: boolean;
  /** Safety net: auto-clear this task after N ms (default from config). */
  maxDurationMs?: number;
}

export interface LoaderTask {
  id: string;
  message: string;
  description?: string;
  progress: number | null;
  cancellable: boolean;
  onCancel?: () => void;
  startedAt: number;
}

export interface LoaderState {
  visible: boolean;
  tasks: LoaderTask[];
}

export interface LoaderConfig {
  defaultMessage: string;
  /** Work shorter than this never shows the loader (prevents flicker). */
  showDelayMs: number;
  /** Once shown, stay visible at least this long. */
  minVisibleMs: number;
  /** Show the "taking longer than usual" hint after this long. */
  slowAfterMs: number;
  /** Default auto-clear for a forgotten stop(). */
  maxDurationMs: number;
}

export interface RunContext {
  /** Aborted when the user presses Cancel. Pass it to fetch() or check it in loops. */
  signal: AbortSignal;
  setProgress: (percent: number) => void;
  setMessage: (message: string, description?: string) => void;
}

type Timer = ReturnType<typeof setTimeout>;

export function createLoaderService(initial: Partial<LoaderConfig> = {}) {
  const config: LoaderConfig = {
    defaultMessage: 'Loading…',
    showDelayMs: 250,
    minVisibleMs: 500,
    slowAfterMs: 15_000,
    maxDurationMs: 120_000,
    ...initial,
  };
  const store = createStore<LoaderState>({ visible: false, tasks: [] });
  const guards = new Map<string, Timer>();
  let seq = 0;
  let showTimer: Timer | undefined;
  let hideTimer: Timer | undefined;
  let shownAt = 0;

  const reveal = () => {
    showTimer = undefined;
    if (!store.get().tasks.length) return;
    shownAt = Date.now();
    store.set((s) => ({ ...s, visible: true }));
  };

  const maybeHide = () => {
    if (store.get().tasks.length) return;
    if (showTimer !== undefined) {
      clearTimeout(showTimer);
      showTimer = undefined;
    } // never shown: no flash
    if (!store.get().visible) return;
    const wait = Math.max(0, config.minVisibleMs - (Date.now() - shownAt));
    if (hideTimer !== undefined) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      hideTimer = undefined;
      if (!store.get().tasks.length)
        store.set((s) => ({ ...s, visible: false }));
    }, wait);
  };

  function stop(id: string): void {
    if (!store.get().tasks.some((t) => t.id === id)) return;
    const g = guards.get(id);
    if (g !== undefined) {
      clearTimeout(g);
      guards.delete(id);
    }
    store.set((s) => ({ ...s, tasks: s.tasks.filter((t) => t.id !== id) }));
    maybeHide();
  }

  function start(opts: LoaderOptions = {}): string {
    const id = `ld-${++seq}`;
    const task: LoaderTask = {
      id,
      message: opts.message ?? config.defaultMessage,
      description: opts.description,
      progress: opts.progress ?? null,
      cancellable: !!opts.cancellable,
      onCancel: opts.onCancel,
      startedAt: Date.now(),
    };
    if (hideTimer !== undefined) {
      clearTimeout(hideTimer);
      hideTimer = undefined;
    } // a new task cancels a pending hide
    store.set((s) => ({ ...s, tasks: [...s.tasks, task] }));
    guards.set(
      id,
      setTimeout(() => {
        console.warn(
          `[loader] task "${task.message}" was cleared automatically after ${opts.maxDurationMs ?? config.maxDurationMs}ms. Did you forget to call stop()?`
        );
        stop(id);
      }, opts.maxDurationMs ?? config.maxDurationMs)
    );
    if (!store.get().visible) {
      if (opts.immediate) {
        if (showTimer !== undefined) clearTimeout(showTimer);
        reveal();
      } else if (showTimer === undefined)
        showTimer = setTimeout(reveal, config.showDelayMs);
    }
    return id;
  }

  function update(
    id: string,
    patch: Partial<Pick<LoaderTask, 'message' | 'description' | 'progress'>>
  ): void {
    store.set((s) => ({
      ...s,
      tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    }));
  }

  /** Runs `work`, shows the loader meanwhile, always clears it, and rethrows errors. */
  async function track<T>(
    work: Promise<T> | ((ctx: RunContext) => Promise<T>),
    opts: LoaderOptions = {}
  ): Promise<T> {
    const controller = new AbortController();
    const id = start({
      ...opts,
      onCancel: () => {
        controller.abort();
        opts.onCancel?.();
      },
    });
    const ctx: RunContext = {
      signal: controller.signal,
      setProgress: (n) =>
        update(id, { progress: Math.min(100, Math.max(0, n)) }),
      setMessage: (message, description) =>
        update(id, { message, description }),
    };
    try {
      return await (typeof work === 'function' ? work(ctx) : work);
    } finally {
      stop(id);
    }
  }

  return {
    start,
    stop,
    update,
    track,
    /** User pressed Cancel: runs the task's onCancel, then clears it. */
    cancel(id: string) {
      store
        .get()
        .tasks.find((t) => t.id === id)
        ?.onCancel?.();
      stop(id);
    },
    /** Clear everything now (e.g. on sign-out or route change). */
    reset() {
      guards.forEach((g) => clearTimeout(g));
      guards.clear();
      if (showTimer !== undefined) clearTimeout(showTimer);
      if (hideTimer !== undefined) clearTimeout(hideTimer);
      showTimer = hideTimer = undefined;
      store.set({ visible: false, tasks: [] });
    },
    configure: (patch: Partial<LoaderConfig>) => Object.assign(config, patch),
    getConfig: () => config,
    subscribe: store.subscribe,
    getSnapshot: store.get,
  };
}

export type LoaderService = ReturnType<typeof createLoaderService>;
export const loader: LoaderService = createLoaderService();

export function useLoader(): LoaderState {
  return useSyncExternalStore(
    loader.subscribe,
    loader.getSnapshot,
    loader.getSnapshot
  );
}

/** Tie the loader to a boolean you already have, e.g. `useLoading(isSaving, { message: "Saving…" })`. */
export function useLoading(active: boolean, opts: LoaderOptions = {}): void {
  const { message, description, immediate } = opts;
  useEffect(() => {
    if (!active) return;
    const id = loader.start({ message, description, immediate });
    return () => loader.stop(id);
  }, [active, message, description, immediate]);
}
