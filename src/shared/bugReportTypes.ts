/** Contract shared by the reporting client and the admin panel (mirror this on the backend). */

/** Reporter's severity suggestion. Admins may override it in the detail view. */
export type Severity = 'low' | 'medium' | 'high' | 'critical';

export interface ScreenshotAsset {
  fileName: string;
  mimeType: string;
  /** Inline image data. Backends may instead return a signed `url`. */
  base64?: string;
  url?: string;
}

export interface ClientInfo {
  platform: string;
  language: string;
  timezone: string;
  viewport: string;
  screen: string;
  browser: string;
}

export interface RuntimeDiagnostics {
  environment: string;
  secureContext: boolean;
  online: boolean;
  cookiesEnabled: boolean;
  visibilityState: DocumentVisibilityState;
  devicePixelRatio: number;
  hardwareConcurrency?: number;
  deviceMemoryGb?: number;
  connection?: {
    effectiveType?: string;
    rttMs?: number;
    downlinkMbps?: number;
    saveData?: boolean;
  };
  navigation?: {
    type: string;
    redirectCount: number;
    transferSize?: number;
    domInteractiveMs?: number;
    domContentLoadedMs?: number;
    loadEventMs?: number;
  };
  serviceWorkerControlled: boolean;
  indexedDbAvailable: boolean;
  cryptoSubtleAvailable: boolean;
}

export interface ExceptionDetails {
  name: string;
  stack?: string;
  source?: string;
  status?: number;
  code?: string;
  cause?: { name?: string; message: string };
}

export interface ReportContext {
  reportId?: string;
  reportType?: 'manual' | 'automatic';
  appVersion?: string;
  environment?: string;
  diagnostics?: RuntimeDiagnostics;
  exception?: ExceptionDetails;
  page: string;
  client: ClientInfo;
  userId: string;
  userName: string;
  userEmail: string;
  tenantId: string;
  tenantName: string;
  clientId: string;
  url: string;
  userAgent: string;
  submittedAt: string;
  /** Technical error text that triggered the report, e.g. "500 - Internal Server Error". */
  error?: string;
}

/** Acknowledgement returned by POST /bug-reports. */
export interface BugReportReceipt {
  id: string;
  /** Lifecycle status at creation time (always "new" on submission). */
  status: ReportStatus;
  receivedAt: string;
}

/** Admin-facing report lifecycle, managed from the admin panel only. */
export type ReportStatus = 'new' | 'investigating' | 'ticket_created' | 'resolved';

export interface ApiCall {
  id: string;
  at: string;
  durationMs: number;
  failed?: boolean;
  /** Server trace/request id, if the response carried one. Use it to find the matching server logs. */
  correlationId?: string;
  request: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: unknown;
  };
  response: {
    status: number;
    statusText?: string;
    headers?: Record<string, string>;
    body?: unknown;
  };
}

/** Body POSTed by the client when a user submits a bug report. */
export interface BugReportSubmission {
  /** Reporter's severity suggestion; admins re-triage from the admin panel. */
  severity: Severity;
  message: string;
  screenshots: {
    uploaded: ScreenshotAsset | null;
    application: ScreenshotAsset | null;
  };
  context: ReportContext;
  apiTrace: ApiCall[];
}
