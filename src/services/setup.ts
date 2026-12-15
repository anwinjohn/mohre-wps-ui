/**
 * The ONLY place the two services know about each other.
 * Import this file once at startup (see main.tsx).
 */
import { notify } from './notificationService';
import { bugReport, httpTransport, type ApiExchange } from './bugReportService';

const bugReportUrl = import.meta.env.VITE_BUG_REPORT_API_URL;
if (bugReportUrl)
  bugReport.configure({ transport: httpTransport(bugReportUrl) });

// 1) Notifications -> Bug report: every error toast offers "Report a Bug".
notify.configure({
  errorActionFactory: (toast) => ({
    label: 'Report a Bug',
    icon: 'bug',
    appearance: 'link',
    onClick: () => bugReport.open({ error: toast.meta.error ?? toast.message }),
  }),
});

// 2) Bug report -> Notifications: tell the user if sending failed (no report link, to avoid a loop).
bugReport.configure({
  onSubmitFailed: () =>
    notify.error("We couldn't send your bug report. Please try again.", {
      id: 'bug-report-failed',
      reportable: false,
    }),
});

const HTTP_TEXT: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  408: 'Request Timeout',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
};

/** Turns any thrown value into the short text shown under "Auto-collected information". */
export function describeError(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object') {
    const e = err as { status?: number; statusText?: string; message?: string };
    if (e.status)
      return `${e.status} - ${e.statusText || HTTP_TEXT[e.status] || 'Error'}`;
    if (e.message) return e.message;
  }
  return 'Unknown error';
}

/** Use in API catch blocks: shows an error toast that carries the technical detail into the bug report. */
export function notifyApiError(err: unknown, message: string): string {
  return notify.error(message, { meta: { error: describeError(err) } });
}

/** Open a prefilled report with sanitized request/response details on API failures. */
export function reportApiException(err: unknown, exchange?: ApiExchange): void {
  bugReport.captureException(err, exchange);
}

/** The "Encountered an issue? Let us know." prompt toast. */
export function promptBugReport(): string {
  return notify.bug('Encountered an issue? Let us know.', {
    id: 'bug-prompt',
    actions: [
      {
        label: 'Report Bug',
        appearance: 'button',
        onClick: () => bugReport.open(),
      },
    ],
  });
}
