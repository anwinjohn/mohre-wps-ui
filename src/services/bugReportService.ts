import { useSyncExternalStore } from 'react';
import { createStore } from '../services/createStore';
import type {
  ApiCall,
  BugReportReceipt,
  BugReportSubmission,
  ClientInfo,
  ExceptionDetails,
  RuntimeDiagnostics,
  Severity,
  ScreenshotAsset,
} from '../shared/bugReportTypes';
import { getApiTrace } from '../shared/apiRecorder';
import { captureApplicationScreenshot } from '../shared/screenshot';
import {
  capBody,
  redact,
  redactHeaders,
  redactUrl,
} from '../shared/redact';
import {
  BugReportGuard,
  createExceptionFingerprint,
  getReportFailureStatus,
  isBugReportFailure,
} from './bugReportGuard';

const reportGuard = new BugReportGuard();
let reportingInFlight = false;

export interface ApiExchange {
  method?: string;
  url?: string;
  request?: unknown;
  status?: number;
  statusText?: string;
  durationMs?: number;
  correlationId?: string;
  requestHeaders?: Record<string, string>;
  responseHeaders?: Record<string, string>;
  at?: string;
  source?: string;
  response?: unknown;
}
export type Base64Image = ScreenshotAsset;

/** App-wide context the host app sets (current page, user, organisation) plus per-report extras. */
export interface BugReportContext {
  page?: string;
  error?: string;
  userId?: string;
  userName?: string;
  userEmail?: string;
  tenantId?: string;
  tenantName?: string;
  clientId?: string;
  [key: string]: unknown;
}

export type BugReportPayload = BugReportSubmission;
export type BugReportResult = BugReportReceipt;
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
  /** How many recent API calls are attached to a report. */
  apiTraceSize: number;
  transport: BugReportTransport;
  onSubmitted?: (result: BugReportResult) => void;
  onSubmitFailed?: (error: unknown) => void;
}

/** Offline/demo transport. Real submissions use httpTransport('/bug-reports'). */
export const mockTransport: BugReportTransport = async () => {
  await new Promise((r) => setTimeout(r, 900));
  return {
    id: `BUG-${Math.floor(1000 + Math.random() * 9000)}`,
    status: 'new',
    receivedAt: new Date().toISOString(),
  };
};

const CLIENT_ID = import.meta.env.VITE_CLIENT_ID;

/** Sends report submissions through the encrypted API client. */
export const httpTransport =
  (url: string, headers: Record<string, string> = {}): BugReportTransport =>
  async (payload) => {
    const { apiClient } = await import('./apiClient');
    const response = await apiClient.post<BugReportResult>(url, payload, {
      credentials: 'include',
      reportErrors: false,
      headers: {
        ...(payload.context.tenantId
          ? { 'X-Tenant-Id': payload.context.tenantId }
          : {}),
        ...headers,
      },
    });
    if (response.status < 200 || response.status >= 300)
      throw Object.assign(
        new Error(response.statusMessage || 'Bug report upload failed'),
        { status: response.status }
      );
    const body = response.data as
      | (BugReportReceipt & { data?: BugReportReceipt })
      | undefined;
    const result = body?.id ? body : body?.data;
    if (!result || typeof result.id !== 'string' || !result.receivedAt)
      throw new Error('Bug report API returned no valid receipt');
    return result;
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

const fileToAsset = (file: File): Promise<ScreenshotAsset> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve({
        fileName: file.name,
        mimeType: file.type,
        base64: String(reader.result).split(',')[1] ?? '',
      });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

export function collectClientInfo(): ClientInfo {
  return {
    platform: navigator.platform,
    language: navigator.language,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    screen: `${window.screen.width}x${window.screen.height}`,
    browser: navigator.userAgent,
  };
}

export function collectRuntimeDiagnostics(): RuntimeDiagnostics {
  const nav = navigator as Navigator & {
    connection?: {
      effectiveType?: string;
      rtt?: number;
      downlink?: number;
      saveData?: boolean;
    };
    deviceMemory?: number;
  };
  const navigation = performance.getEntriesByType('navigation')[0] as
    | PerformanceNavigationTiming
    | undefined;
  const connection = nav.connection;
  return {
    environment: import.meta.env.MODE,
    secureContext: window.isSecureContext,
    online: navigator.onLine,
    cookiesEnabled: navigator.cookieEnabled,
    visibilityState: document.visibilityState,
    devicePixelRatio: window.devicePixelRatio || 1,
    ...(navigator.hardwareConcurrency
      ? { hardwareConcurrency: navigator.hardwareConcurrency }
      : {}),
    ...(nav.deviceMemory ? { deviceMemoryGb: nav.deviceMemory } : {}),
    ...(connection
      ? {
          connection: {
            ...(connection.effectiveType
              ? { effectiveType: connection.effectiveType }
              : {}),
            ...(connection.rtt !== undefined ? { rttMs: connection.rtt } : {}),
            ...(connection.downlink !== undefined
              ? { downlinkMbps: connection.downlink }
              : {}),
            ...(connection.saveData !== undefined
              ? { saveData: connection.saveData }
              : {}),
          },
        }
      : {}),
    ...(navigation
      ? {
          navigation: {
            type: navigation.type,
            redirectCount: navigation.redirectCount,
            transferSize: navigation.transferSize,
            domInteractiveMs: Math.round(navigation.domInteractive),
            domContentLoadedMs: Math.round(navigation.domContentLoadedEventEnd),
            loadEventMs: Math.round(navigation.loadEventEnd),
          },
        }
      : {}),
    serviceWorkerControlled: !!navigator.serviceWorker?.controller,
    indexedDbAvailable: typeof indexedDB !== 'undefined',
    cryptoSubtleAvailable: !!globalThis.crypto?.subtle,
  };
}

function collectAppVersion(): string {
  const configured = import.meta.env.VITE_APP_VERSION;
  if (configured) return configured;
  const moduleUrl = document.querySelector<HTMLScriptElement>(
    'script[type="module"][src]'
  )?.src;
  if (moduleUrl) {
    try {
      const version = new URL(moduleUrl, window.location.href).searchParams.get(
        'v'
      );
      if (version) return version;
    } catch {
      // Keep reporting useful when the page is hosted under a nonstandard URL.
    }
  }
  return 'unknown';
}

function getExceptionDetails(error: unknown): ExceptionDetails {
  if (error instanceof Error) {
    const detail = error as Error & {
      status?: unknown;
      code?: unknown;
      cause?: unknown;
    };
    const cause = detail.cause;
    return {
      name: error.name,
      ...(error.stack ? { stack: redactUrl(error.stack).slice(0, 2500) } : {}),
      ...(typeof detail.status === 'number' ? { status: detail.status } : {}),
      ...(typeof detail.code === 'string' ? { code: detail.code } : {}),
      ...(cause instanceof Error
        ? {
            cause: {
              name: cause.name,
              message: redactUrl(cause.message).slice(0, 1000),
            },
          }
        : typeof cause === 'string'
          ? { cause: { message: redactUrl(cause).slice(0, 1000) } }
          : {}),
    };
  }
  return { name: typeof error };
}

function exceptionMessage(error: unknown): string {
  const text =
    error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return redactUrl(text).slice(0, 2000);
}

/** Client-suggested severity from the triggering HTTP status (admins re-triage). */
function suggestSeverity(error: unknown): Severity {
  const status =
    error instanceof Error && typeof (error as { status?: unknown }).status
      ? Number((error as { status?: unknown }).status)
      : undefined;
  if (status !== undefined && Number.isFinite(status)) {
    if (status >= 500) return 'critical';
    if (status >= 400) return 'high';
    return 'medium';
  }
  return error instanceof Error ? 'high' : 'medium';
}

function createReportId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `report-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function failedApiTrace(exchange?: ApiExchange): ApiCall[] {
  if (!exchange || (!exchange.method && !exchange.url && exchange.status === undefined))
    return [];
  const status = exchange.status ?? 0;
  return [
    {
      id: createReportId(),
      at: exchange.at ?? new Date().toISOString(),
      durationMs: exchange.durationMs ?? 0,
      failed: true,
      ...(exchange.correlationId
        ? { correlationId: exchange.correlationId }
        : {}),
      request: {
        method: exchange.method ?? 'UNKNOWN',
        url: redactUrl(exchange.url ?? ''),
        ...(exchange.requestHeaders
          ? { headers: redactHeaders(exchange.requestHeaders) }
          : {}),
        ...(exchange.request !== undefined
          ? { body: capBody(redact(exchange.request)) }
          : {}),
      },
      response: {
        status,
        ...(exchange.statusText ? { statusText: exchange.statusText } : {}),
        ...(exchange.responseHeaders
          ? { headers: redactHeaders(exchange.responseHeaders) }
          : {}),
        ...(exchange.response !== undefined
          ? { body: capBody(redact(exchange.response)) }
          : {}),
      },
    },
  ];
}

const CLOSED: BugReportState = {
  status: 'closed',
  context: {},
  openedAt: 0,
  error: null,
  result: null,
};

export function createBugReportService(initial: Partial<BugReportConfig> = {}) {
  const config: BugReportConfig = {
    appName: 'WPS Connect',
    maxMessageLength: 500,
    maxScreenshotBytes: 5 * 1024 * 1024,
    apiTraceSize: 5,
    transport: httpTransport(
      import.meta.env.VITE_BUG_REPORT_URL || '/bug-reports'
    ),
    ...initial,
  };
  const store = createStore<BugReportState>(CLOSED);
  let baseContext: BugReportContext = {};
  let pendingShot: Promise<ScreenshotAsset | null> = Promise.resolve(null);
  const reportedExceptionObjects = new WeakSet<object>();

  return {
    /** Set app-wide context (page, user, organisation). Merged into every report. */
    setContext(patch: BugReportContext) {
      baseContext = { ...baseContext, ...patch };
    },
    clearContext(...keys: string[]) {
      baseContext = Object.fromEntries(
        Object.entries(baseContext).filter(([k]) => !keys.includes(k))
      );
    },

    /** Callable from anywhere. Starts the page screenshot capture before the dialog appears. */
    open(context: BugReportContext = {}) {
      if (store.get().status !== 'closed') return;
      pendingShot = captureApplicationScreenshot();
      store.set({
        ...CLOSED,
        status: 'editing',
        openedAt: Date.now(),
        context: { page: window.location.pathname, ...baseContext, ...context },
      });
    },
    close() {
      if (store.get().status !== 'submitting') store.set(CLOSED);
    },

    captureException(error: unknown, exchange?: ApiExchange) {
      const message = exceptionMessage(error);
      const exchangeText = exchange
        ? `\nAPI exchange: ${JSON.stringify(redact(exchange)).slice(0, 4000)}`
        : '';
      this.open({
        error: `${message}${exchangeText}`.slice(0, 5000),
        exception: {
          ...getExceptionDetails(error),
          ...(exchange?.source ? { source: exchange.source } : {}),
        },
      });
    },

    /** Submit a technical failure in the background, including a best-effort screenshot. */
    async submitException(
      error: unknown,
      exchange?: ApiExchange
    ): Promise<void> {
      if (reportingInFlight || isBugReportFailure(error, exchange, import.meta.env.VITE_BUG_REPORT_URL)) return;
      if (error && typeof error === 'object') {
        if (reportedExceptionObjects.has(error)) return;
        reportedExceptionObjects.add(error);
      }
      const details = getExceptionDetails(error);
      const reservation = await reportGuard.reserve(
        createExceptionFingerprint({
          name: details.name,
          message: exceptionMessage(error),
          stack: details.stack,
          route: typeof window === 'undefined' ? '' : window.location.pathname,
        })
      );
      if (!reservation.allowed) return;
      reportingInFlight = true;
      try {
        const message = exceptionMessage(error);
        const summary = exchange?.source
          ? `${exchange.source}: ${message}`
          : message;
        const application = await captureApplicationScreenshot(1280, 512 * 1024);
        const context = { ...baseContext, page: window.location.pathname };
        const submittedAt = new Date().toISOString();
        await config.transport({
          severity: suggestSeverity(error),
          message: `Automatic report: ${summary}`.slice(
            0,
            config.maxMessageLength
          ),
          screenshots: { uploaded: null, application },
          context: {
            reportId: createReportId(),
            reportType: 'automatic',
            appVersion: collectAppVersion(),
            environment: import.meta.env.MODE,
            diagnostics: collectRuntimeDiagnostics(),
            page: context.page ?? window.location.pathname,
            client: collectClientInfo(),
            userId: context.userId ?? '',
            userName: context.userName ?? '',
            userEmail: context.userEmail ?? '',
            tenantId: context.tenantId ?? '',
            tenantName: context.tenantName ?? '',
            clientId: CLIENT_ID ?? '',
            url: redactUrl(window.location.href),
            userAgent: navigator.userAgent,
            submittedAt,
            error: summary,
            exception: {
              ...getExceptionDetails(error),
              ...(exchange?.source ? { source: exchange.source } : {}),
            },
          },
          apiTrace: failedApiTrace(exchange),
        });
      } catch (reportError) {
        // Background reporting must never replace the original API exception.
        const status = getReportFailureStatus(reportError);
        if (status !== null) await reservation.tripCircuit(status);
      } finally {
        reportingInFlight = false;
        await reservation.release();
      }
    },

    async submit(input: {
      message: string;
      screenshot: File | null;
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
      if (reportingInFlight) {
        store.set({ ...state, error: 'A bug report is already being sent.' });
        return false;
      }
      const reservation = await reportGuard.reserve(null);
      if (!reservation.allowed) {
        store.set({ ...state, error: 'Bug report sending is temporarily limited. Please try again later.' });
        return false;
      }
      reportingInFlight = true;
      store.set({ ...state, status: 'submitting', error: null });
      try {
        const [uploaded, application] = await Promise.all([
          input.screenshot ? fileToAsset(input.screenshot) : null,
          pendingShot,
        ]);
        const c = state.context;
        const result = await config.transport({
          severity: 'medium',
          message,
          screenshots: { uploaded, application },
          context: {
            reportId: createReportId(),
            reportType: 'manual',
            appVersion: collectAppVersion(),
            environment: import.meta.env.MODE,
            diagnostics: collectRuntimeDiagnostics(),
            page: c.page ?? window.location.pathname,
            client: collectClientInfo(),
            userId: c.userId ?? '',
            userName: c.userName ?? '',
            userEmail: c.userEmail ?? '',
            tenantId: c.tenantId ?? '',
            tenantName: c.tenantName ?? '',
            clientId: CLIENT_ID ?? '',
            url: redactUrl(window.location.href),
            userAgent: navigator.userAgent,
            submittedAt: new Date().toISOString(),
            ...(c.error ? { error: redactUrl(c.error) } : {}),
            ...(c.exception
              ? { exception: c.exception as ExceptionDetails }
              : {}),
          },
          apiTrace: getApiTrace(config.apiTraceSize),
        });
        store.set({ ...store.get(), status: 'submitted', result });
        config.onSubmitted?.(result);
        return true;
      } catch (err) {
        const status = getReportFailureStatus(err);
        if (status !== null) await reservation.tripCircuit(status);
        store.set({
          ...store.get(),
          status: 'editing',
          error: "We couldn't send your report. Please try again.",
        });
        config.onSubmitFailed?.(err);
        return false;
      } finally {
        reportingInFlight = false;
        await reservation.release();
      }
    },

    configure: (patch: Partial<BugReportConfig>) =>
      Object.assign(config, patch),
    getConfig: () => config,
    subscribe: store.subscribe,
    getSnapshot: store.get,
  };
}

export type BugReportService = ReturnType<typeof createBugReportService>;
export const bugReport: BugReportService = createBugReportService();

/** Silently submit a technical report whenever the wrapped operation rejects. */
export async function withBugReportOnException<T>(
  operation: () => Promise<T>,
  exchange?: ApiExchange,
  service: BugReportService = bugReport
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    void service.submitException(error, exchange);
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
