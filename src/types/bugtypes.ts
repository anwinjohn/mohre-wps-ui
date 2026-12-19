export type {
  ReportStatus,
  Severity,
} from '../shared/bugReportTypes';
import type {
  ApiCall,
  BugReportReceipt,
  ReportContext,
  ReportStatus,
  ScreenshotAsset,
  Severity,
} from '../shared/bugReportTypes';

export type Priority = 'low' | 'medium' | 'high' | 'critical';

export interface TicketRef {
  id: string;
  url?: string;
  priority: Priority;
  createdAt: string;
  createdBy: string;
}

/** Full record as stored by the backend. */
export interface BugReportRecord {
  id: string;
  receivedAt: string;
  status: ReportStatus;
  /** Reporter's severity suggestion, as submitted. */
  severity: Severity;
  message: string;
  screenshots: {
    uploaded?: ScreenshotAsset | null;
    application?: ScreenshotAsset | null;
  };
  context: ReportContext;
  apiTrace: ApiCall[];
  /** Admin who owns the report; null until someone takes it. */
  assignee?: string | null;
  /** Notes the resolving admin wrote when moving a report to resolved. */
  resolutionNotes?: string | null;
  ticket?: TicketRef | null;
}

/** Light row for the list. Never contains image data. */
export interface ReportSummary {
  id: string;
  receivedAt: string;
  status: ReportStatus;
  severity: Severity;
  message: string;
  tenantId: string;
  tenantName: string;
  userName: string;
  reporter: string;
  reporterEmail: string;
  page: string;
  errorLabel?: string;
  hasUploaded: boolean;
  hasApplicationShot: boolean;
  apiCalls: number;
  failedCalls: number;
  assignee?: string | null;
  ticket?: TicketRef | null;
  /** How many submissions share this error fingerprint (1 = single). */
  occurrences?: number;
}

export interface ReportQuery {
  search?: string;
  tenantId?: string;
  status?: ReportStatus | 'all';
  severity?: Severity | 'all';
  range?: '24h' | '7d' | '30d' | 'all';
  failedOnly?: boolean;
  page: number;
  pageSize: number;
}

export interface ReportPage {
  items: ReportSummary[];
  total: number;
  counts: Record<ReportStatus | 'all', number>;
  tenants: { id: string; name: string }[];
}

export interface TicketInput {
  title: string;
  description: string;
  priority: Priority;
  includeScreenshots: boolean;
  includeApiTrace: boolean;
}

/** Admin edits from the detail view. All fields optional; only sent fields change. */
export interface ReportPatch {
  status?: Exclude<ReportStatus, 'ticket_created'>;
  severity?: Severity;
  assignee?: string | null;
  resolutionNotes?: string;
}

/** Result of the date-range deduplication purge. */
export interface PurgeDuplicatesResult {
  /** Duplicate rows removed (merged into their canonical record). */
  purged: number;
  /** Canonical records that absorbed the duplicates. */
  consolidated: number;
}

export interface PurgeDuplicatesInput {
  /** Inclusive start of the purge window, ISO 8601. */
  fromDate: string;
  /** Inclusive end of the purge window, ISO 8601. */
  toDate: string;
}

export interface AdminLogsApi {
  listReports(q: ReportQuery): Promise<ReportPage>;
  getReport(id: string): Promise<BugReportRecord>;
  /** Applies a partial admin update (status / assignee / resolution notes). */
  updateReport(id: string, patch: ReportPatch): Promise<BugReportRecord>;
  /** Backend creates the help-desk ticket (credentials stay server-side). Must be idempotent per report. */
  createTicket(id: string, input: TicketInput): Promise<TicketRef>;
  /** Merges duplicate reports with identical error fingerprints inside the window. */
  purgeDuplicates(input: PurgeDuplicatesInput): Promise<PurgeDuplicatesResult>;
}

export type { BugReportReceipt };