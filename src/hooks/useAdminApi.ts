import type {
  AdminLogsApi,
  BugReportRecord,
  PurgeDuplicatesResult,
  ReportPage,
  ReportQuery,
  TicketInput,
  TicketRef,
} from '../types/bugtypes';
import { apiClient } from '../services/apiClient';

/**
 * Admin bug-report API against the backend documented in docs/bug-report-api.md:
 *   GET   /bug-reports?q=&tenantId=&status=&severity=&range=&failedOnly=&page=&pageSize=
 *   GET   /bug-reports/:id
 *   PATCH /bug-reports/:id            {status?, severity?, assignee?, resolutionNotes?}
 *   POST  /bug-reports/:id/ticket     {title, description, priority, includeScreenshots, includeApiTrace}
 *   POST  /v1/admin/bug-reports/purge-duplicates   {fromDate, toDate}
 * All calls go through apiClient (bearer token, ECDH/AES envelope, timeout, retries).
 */

/** Some responses arrive top-level, others under a `data` key. */
function unwrap<T>(body: unknown): T {
  if (
    body &&
    typeof body === 'object' &&
    'data' in body &&
    (body as { data?: unknown }).data &&
    typeof (body as { data: unknown }).data === 'object' &&
    !Array.isArray((body as { data: unknown }).data)
  )
    return (body as { data: T }).data;
  return body as T;
}

function assertObject(
  value: unknown,
  what: string
): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`Unexpected ${what} response from the bug report API`);
  return true;
}

export function httpAdminApi(): AdminLogsApi {
  return {
    async listReports(q: ReportQuery): Promise<ReportPage> {
      const response = await apiClient.get<unknown>('/v1/bug-reports', {
        query: {
          q: q.search || undefined,
          tenantId: q.tenantId || undefined,
          status: q.status === 'all' ? undefined : q.status,
          severity: q.severity === 'all' ? undefined : q.severity,
          range: q.range === 'all' ? undefined : q.range,
          failedOnly: q.failedOnly || undefined,
          page: q.page,
          pageSize: q.pageSize,
        },
      });
      const page = unwrap<ReportPage>(response.data);
      assertObject(page, 'list');
      if (!Array.isArray(page.items) || typeof page.total !== 'number')
        throw new Error('Bug report API returned an invalid report list');
      return page;
    },

    async getReport(id: string): Promise<BugReportRecord> {
      const response = await apiClient.get<unknown>(
        `/v1/bug-reports/${encodeURIComponent(id)}`
      );
      const record = unwrap<BugReportRecord>(response.data);
      if (!assertObject(record, 'report') || !record.id)
        throw new Error('Bug report API returned an invalid report');
      return record;
    },

    async updateReport(id, patch): Promise<BugReportRecord> {
      const response = await apiClient.patch<unknown>(
        `/v1/bug-reports/${encodeURIComponent(id)}`,
        patch
      );
      const record = unwrap<BugReportRecord>(response.data);
      if (!assertObject(record, 'report') || !record.id)
        throw new Error('Bug report API returned an invalid report');
      return record;
    },

    async createTicket(id: string, input: TicketInput): Promise<TicketRef> {
      const response = await apiClient.post<unknown>(
        `/v1/bug-reports/${encodeURIComponent(id)}/ticket`,
        input,
        { headers: { 'Idempotency-Key': `ticket-${id}` } }
      );
      const ticket = unwrap<TicketRef>(response.data);
      if (!assertObject(ticket, 'ticket') || !ticket.id)
        throw new Error('Bug report API returned an invalid ticket');
      return ticket;
    },

    async purgeDuplicates(input): Promise<PurgeDuplicatesResult> {
      const response = await apiClient.post<unknown>(
        '/v1/admin/bug-reports/purge-duplicates',
        input
      );
      const result = unwrap<PurgeDuplicatesResult>(response.data);
      if (
        !assertObject(result, 'purge') ||
        typeof result.purged !== 'number' ||
        typeof result.consolidated !== 'number'
      )
        throw new Error('Bug report API returned an invalid purge result');
      return result;
    },
  };
}

export const adminApi: AdminLogsApi = httpAdminApi();
