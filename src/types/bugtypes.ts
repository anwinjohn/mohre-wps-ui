import type {
  ApiCall,
  ReportContext,
  ScreenshotAsset,
} from '../shared/bugReportTypes';

export type ReportStatus =
  | 'new'
  | 'investigating'
  | 'ticket_created'
  | 'resolved';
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
  message: string;
  screenshots: {
    uploaded?: ScreenshotAsset | null;
    application?: ScreenshotAsset | null;
  };
  context: ReportContext;
  apiTrace: ApiCall[];
  ticket?: TicketRef | null;
}

/** Light row for the list. Never contains image data. */
export interface ReportSummary {
  id: string;
  receivedAt: string;
  status: ReportStatus;
  message: string;
  tenantId: string;
  tenantName: string;
  userName: string;
  userEmail: string;
  page: string;
  errorLabel?: string;
  hasUploaded: boolean;
  hasApplicationShot: boolean;
  apiCalls: number;
  failedCalls: number;
  ticket?: TicketRef | null;
}

export interface ReportQuery {
  search?: string;
  tenantId?: string;
  status?: ReportStatus | 'all';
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

export interface AdminLogsApi {
  listReports(q: ReportQuery): Promise<ReportPage>;
  getReport(id: string): Promise<BugReportRecord>;
  updateStatus(
    id: string,
    status: Exclude<ReportStatus, 'ticket_created'>
  ): Promise<void>;
  /** Backend creates the help-desk ticket (credentials stay server-side). Must be idempotent per report. */
  createTicket(id: string, input: TicketInput): Promise<TicketRef>;
}
