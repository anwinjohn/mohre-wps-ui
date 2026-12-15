import { useSyncExternalStore } from 'react';
import { createStore } from './createStore';

export interface ApiExchange {
  method?: string;
  url?: string;
  request?: unknown;
  requestHeaders?: Record<string, string>;
  status?: number;
  response?: unknown;
  responseHeaders?: Record<string, string>;
}

export interface BugReportContext {
  page?: string;
  error?: string;
  tenantId?: string;
  tenantName?: string;
  userId?: string;
  userName?: string;
  userEmail?: string;
  apiExchange?: ApiExchange;
  client?: Record<string, string>;
  [key: string]: unknown;
}

export interface Base64Image {
  fileName: string;
  mimeType: string;
  base64: string;
}

export interface BugReportPayload {
  message: string;
  screenshots: {
    uploaded?: Base64Image;
    application?: Base64Image;
  };
  context: BugReportContext & {
    url: string;
    userAgent: string;
    submittedAt: string;
  };
}
export interface BugReportResult {
  id: string;
  [key: string]: unknown;
}
export type BugReportTransport = (
  payload: BugReportPayload
) => Promise<BugReportResult>;
export type BugReportStatus = 'closed' | 'editing' | 'submitting' | 'submitted';

export interface BugReportState {
  status: BugReportStatus;
  context: BugReportContext;
  openedAt: number;
  error: string | null;
  result: BugReportResult | null;
}

export interface BugReportConfig {
  appName: string;
  maxMessageLength: number;
  maxScreenshotBytes: number;
  transport: BugReportTransport;
  /** Submit exception reports immediately. Defaults off so a user can review collected data. */
  autoSubmitOnException: boolean;
  onSubmitted?: (result: BugReportResult) => void;
  onSubmitFailed?: (error: unknown) => void;
}

const appName = import.meta.env.VITE_APP_NAME;
/** Convert image bytes to a data URL; `base64` contains the payload after the comma. */
export async function imageToBase64(file: File): Promise<Base64Image> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () =>
      reject(reader.error ?? new Error('Image read failed'));
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Image could not be encoded'));
    reader.readAsDataURL(file);
  });
  return {
    fileName: file.name,
    mimeType: file.type || 'application/octet-stream',
    base64: dataUrl.slice(dataUrl.indexOf(',') + 1),
  };
}

/** Development fallback. Configure an API URL to send real reports. */
export const mockTransport: BugReportTransport = async () => {
  await new Promise((r) => setTimeout(r, 900));
  return { id: `BUG-${Math.floor(1000 + Math.random() * 9000)}` };
};

/** JSON POST contract: { message, screenshots, context }; response must include `id`. */
export const httpTransport =
  (url: string, headers: Record<string, string> = {}): BugReportTransport =>
  async (payload) => {
    const response = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(payload.context.tenantId
          ? { 'X-Tenant-Id': payload.context.tenantId }
          : {}),
        ...headers,
      },
      body: JSON.stringify(payload),
    });
    const text = await response.text();
    let data: unknown;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    if (!response.ok) {
      throw Object.assign(
        new Error(`Bug report API returned ${response.status}`),
        {
          status: response.status,
          response: data,
        }
      );
    }
    if (
      !data ||
      typeof data !== 'object' ||
      typeof (data as { id?: unknown }).id !== 'string'
    ) {
      throw new Error('Bug report API response must include a string `id`');
    }
    return data as BugReportResult;
  };

export function validateScreenshot(
  file: File,
  maxBytes: number
): string | null {
  if (!['image/png', 'image/jpeg'].includes(file.type))
    return 'Only PNG or JPG images are supported.';
  if (file.size > maxBytes)
    return `Screenshot must be ${Math.round(maxBytes / 1048576)}MB or smaller.`;
  return null;
}

const CLOSED: BugReportState = {
  status: 'closed',
  context: {},
  openedAt: 0,
  error: null,
  result: null,
};

function clientInfo(): Record<string, string> {
  return {
    platform: navigator.platform,
    language: navigator.language,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    screen: `${window.screen.width}x${window.screen.height}`,
    browser: navigator.userAgent,
  };
}

export function createBugReportService(initial: Partial<BugReportConfig> = {}) {
  const config: BugReportConfig = {
    appName: appName,
    maxMessageLength: 500,
    maxScreenshotBytes: 5 * 1024 * 1024,
    autoSubmitOnException: false,
    transport: mockTransport,
    ...initial,
  };
  const store = createStore<BugReportState>(CLOSED);
  let baseContext: BugReportContext = {};

  return {
    setContext(patch: BugReportContext) {
      baseContext = { ...baseContext, ...patch };
    },
    clearContext(...keys: string[]) {
      baseContext = Object.fromEntries(
        Object.entries(baseContext).filter(([key]) => !keys.includes(key))
      );
    },
    open(context: BugReportContext = {}) {
      if (store.get().status !== 'closed') return;
      store.set({
        ...CLOSED,
        status: 'editing',
        openedAt: Date.now(),
        context: {
          page: window.location.pathname,
          client: clientInfo(),
          ...baseContext,
          ...context,
        },
      });
    },
    close() {
      if (store.get().status !== 'submitting') store.set(CLOSED);
    },
    async submit(input: {
      message: string;
      screenshot: File | null;
      applicationScreenshot?: File | null;
    }): Promise<boolean> {
      const state = store.get();
      const message = input.message.trim();
      if (state.status !== 'editing') return false;
      if (!message || message.length > config.maxMessageLength) {
        store.set({
          ...state,
          error: `Please describe the issue (up to ${config.maxMessageLength} characters).`,
        });
        return false;
      }
      store.set({ ...state, status: 'submitting', error: null });
      try {
        const [uploaded, application] = await Promise.all([
          input.screenshot ? imageToBase64(input.screenshot) : undefined,
          input.applicationScreenshot
            ? imageToBase64(input.applicationScreenshot)
            : undefined,
        ]);
        const result = await config.transport({
          message,
          screenshots: { uploaded, application },
          context: {
            ...state.context,
            url: window.location.href,
            userAgent: navigator.userAgent,
            submittedAt: new Date().toISOString(),
          },
        });
        store.set({ ...store.get(), status: 'submitted', result });
        config.onSubmitted?.(result);
        return true;
      } catch (err) {
        store.set({
          ...store.get(),
          status: 'editing',
          error: "We couldn't send your report. Please try again.",
        });
        config.onSubmitFailed?.(err);
        return false;
      }
    },
    /** Capture an API failure and open a prefilled report. User confirms submission in the dialog. */
    captureException(error: unknown, exchange?: ApiExchange) {
      const message = error instanceof Error ? error.message : String(error);
      const apiDetails = exchange ?? inferExchange(error);
      const errorDetails =
        error && typeof error === 'object'
          ? Object.fromEntries(
              ['name', 'message', 'status', 'stack'].flatMap((key) => {
                const value = (error as Record<string, unknown>)[key];
                return value === undefined
                  ? []
                  : [[key, String(value).slice(0, 8000)]];
              })
            )
          : { message };
      this.open({
        error: message.slice(0, 1000),
        apiExchange: apiDetails
          ? (trimPayload(apiDetails) as ApiExchange)
          : undefined,
        exception: trimPayload(errorDetails),
      });
      if (config.autoSubmitOnException) {
        void this.submit({
          message: `Automatically captured API exception: ${message}`.slice(
            0,
            config.maxMessageLength
          ),
          screenshot: null,
        });
      }
    },
    configure: (patch: Partial<BugReportConfig>) =>
      Object.assign(config, patch),
    getConfig: () => config,
    subscribe: store.subscribe,
    getSnapshot: store.get,
  };
}

function trimPayload(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  let normalized: unknown = value;
  if (typeof value === 'string') {
    try {
      normalized = JSON.parse(value) as unknown;
    } catch {
      return value.slice(0, 20000);
    }
  }
  const serialized = JSON.stringify(normalized, (key, item: unknown) =>
    /password|token|authorization|cookie|secret/i.test(key)
      ? '[REDACTED]'
      : item
  );
  if (!serialized) return String(value);
  if (serialized.length <= 20000) return JSON.parse(serialized) as unknown;
  return `${serialized.slice(0, 20000)}… [truncated]`;
}

function inferExchange(error: unknown): ApiExchange | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const value = error as Record<string, unknown>;
  const config =
    value.config && typeof value.config === 'object'
      ? (value.config as Record<string, unknown>)
      : {};
  const response =
    value.response && typeof value.response === 'object'
      ? (value.response as Record<string, unknown>)
      : undefined;
  const request = value.request ?? config.data;
  const responseBody = response?.data ?? value.responseBody;
  const exchange: ApiExchange = {
    method: String(value.method ?? config.method ?? '') || undefined,
    url: String(value.url ?? config.url ?? '') || undefined,
    request,
    status: Number(value.status ?? response?.status) || undefined,
    response: responseBody ?? value.response,
    requestHeaders: (value.requestHeaders ?? config.headers) as
      | Record<string, string>
      | undefined,
    responseHeaders: response?.headers as Record<string, string> | undefined,
  };
  return Object.values(exchange).some((part) => part !== undefined)
    ? exchange
    : undefined;
}

export type BugReportService = ReturnType<typeof createBugReportService>;
export const bugReport: BugReportService = createBugReportService();

/** Wrap an API operation to open a prefilled report when it throws; the user submits it. */
export async function withBugReportOnException<T>(
  operation: () => Promise<T>,
  exchange?: ApiExchange,
  service: BugReportService = bugReport
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    service.captureException(error, exchange);
    throw error;
  }
}

export function useBugReport() {
  const state = useSyncExternalStore(
    bugReport.subscribe,
    bugReport.getSnapshot,
    bugReport.getSnapshot
  );
  return { ...state, open: bugReport.open, close: bugReport.close };
}
