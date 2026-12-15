/** Contract shared by the reporting client and the admin panel (mirror this on the backend). */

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

export interface ReportContext {
  page: string;
  client: ClientInfo;
  userId: string;
  userName: string;
  userEmail: string;
  tenantId: string;
  tenantName: string;
  url: string;
  userAgent: string;
  submittedAt: string;
  /** Technical error text that triggered the report, e.g. "500 - Internal Server Error". */
  error?: string;
}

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
  message: string;
  screenshots: {
    uploaded: ScreenshotAsset | null;
    application: ScreenshotAsset | null;
  };
  context: ReportContext;
  apiTrace: ApiCall[];
}
