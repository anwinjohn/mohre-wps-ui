import { useSyncExternalStore } from 'react';
import { createStore } from './createStore';

export type ToastVariant = 'success' | 'info' | 'warning' | 'error' | 'bug';

export interface ToastAction {
  label: string;
  onClick: () => void;
  /** "link" = underlined inline link (error toasts), "button" = pill button. */
  appearance?: 'link' | 'button';
  icon?: 'bug';
}

export interface ToastMeta {
  /** Technical error text, e.g. "500 - Internal Server Error". Never shown in the toast itself. */
  error?: string;
  [key: string]: unknown;
}

export interface ToastOptions {
  id?: string;
  title?: string;
  /** ms before auto-dismiss. 0 = stays until dismissed. */
  duration?: number;
  actions?: ToastAction[];
  meta?: ToastMeta;
  /** Errors get a "Report a Bug" action unless this is false. */
  reportable?: boolean;
}

export interface Toast {
  id: string;
  variant: ToastVariant;
  title: string;
  message: string;
  duration: number;
  actions: ToastAction[];
  meta: ToastMeta;
  createdAt: number;
}

export interface NotificationConfig {
  maxVisible: number;
  durations: Record<ToastVariant, number>;
  /** Lets another service contribute an action to error toasts without this module importing it. */
  errorActionFactory?: (toast: Toast) => ToastAction | null;
}

const TITLES: Record<ToastVariant, string> = {
  success: 'Success!',
  info: 'Information',
  warning: 'Warning',
  error: 'Error',
  bug: 'Report a Bug',
};

export function createNotificationService(
  initial: Partial<NotificationConfig> = {}
) {
  const config: NotificationConfig = {
    maxVisible: 4,
    durations: {
      success: 5000,
      info: 6000,
      warning: 8000,
      error: 10000,
      bug: 0,
    },
    ...initial,
  };
  const store = createStore<Toast[]>([]);

  function show(
    variant: ToastVariant,
    message: string,
    opts: ToastOptions = {}
  ): string {
    const title = opts.title ?? TITLES[variant];
    // Identical toasts share an id, so repeated failures replace each other instead of stacking.
    const id = opts.id ?? `${variant}:${title}:${message}`;
    const toast: Toast = {
      id,
      variant,
      title,
      message,
      duration: opts.duration ?? config.durations[variant],
      actions: [...(opts.actions ?? [])],
      meta: opts.meta ?? {},
      createdAt: Date.now(),
    };
    if (
      variant === 'error' &&
      opts.reportable !== false &&
      config.errorActionFactory
    ) {
      const extra = config.errorActionFactory(toast);
      if (extra) toast.actions.push(extra);
    }
    store.set((list) =>
      [...list.filter((t) => t.id !== id), toast].slice(-config.maxVisible)
    );
    return id;
  }

  return {
    success: (m: string, o?: ToastOptions) => show('success', m, o),
    info: (m: string, o?: ToastOptions) => show('info', m, o),
    warning: (m: string, o?: ToastOptions) => show('warning', m, o),
    error: (m: string, o?: ToastOptions) => show('error', m, o),
    bug: (m: string, o?: ToastOptions) => show('bug', m, o),
    dismiss: (id: string) =>
      store.set((list) => list.filter((t) => t.id !== id)),
    clear: () => store.set([]),
    configure: (patch: Partial<NotificationConfig>) =>
      Object.assign(config, patch),
    subscribe: store.subscribe,
    getSnapshot: store.get,
  };
}

export type NotificationService = ReturnType<typeof createNotificationService>;
export const notify: NotificationService = createNotificationService();

export function useToasts(): Toast[] {
  return useSyncExternalStore(
    notify.subscribe,
    notify.getSnapshot,
    notify.getSnapshot
  );
}
