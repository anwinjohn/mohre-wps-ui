import type {
  AdminLogsApi,
  BugReportRecord,
  ReportPage,
  ReportQuery,
  ReportStatus,
  ReportSummary,
  TicketInput,
  TicketRef,
} from '../types/bugtypes';
import { buildMockReports } from '../shared/mockData';
import { request, type HttpMethod } from '../services/apiClient';

const delay = (ms = 250) => new Promise((r) => setTimeout(r, ms));
const RANGE_MS = { '24h': 864e5, '7d': 6048e5, '30d': 2592e6 } as const;

export function summarize(r: BugReportRecord): ReportSummary {
  const failed = r.apiTrace.filter((c) => c.failed);
  const last = failed[failed.length - 1];
  return {
    id: r.id,
    receivedAt: r.receivedAt,
    status: r.status,
    message: r.message,
    tenantId: r.context.tenantId,
    tenantName: r.context.tenantName,
    userName: r.context.userName,
    userEmail: r.context.userEmail,
    page: r.context.page,
    errorLabel:
      r.context.error ??
      (last
        ? `${last.response.status || 'ERR'} ${last.response.statusText ?? ''}`.trim()
        : undefined),
    hasUploaded: !!r.screenshots.uploaded,
    hasApplicationShot: !!r.screenshots.application,
    apiCalls: r.apiTrace.length,
    failedCalls: failed.length,
    ticket: r.ticket,
  };
}

/** In-memory demo API. Swap for httpAdminApi(...) when the backend exists. */
export function createMockAdminApi(): AdminLogsApi {
  const db = buildMockReports();
  let ticketSeq = 2088;
  return {
    async listReports(q: ReportQuery): Promise<ReportPage> {
      await delay();
      const term = q.search?.trim().toLowerCase();
      const now = Date.now();
      const base = db.filter(
        (r) =>
          (!q.tenantId || r.context.tenantId === q.tenantId) &&
          (!q.range ||
            q.range === 'all' ||
            now - new Date(r.receivedAt).getTime() <= RANGE_MS[q.range]) &&
          (!q.failedOnly || r.apiTrace.some((c) => c.failed)) &&
          (!term ||
            [
              r.message,
              r.context.userName,
              r.context.userEmail,
              r.context.tenantName,
              r.context.page,
              r.id,
              r.context.error,
            ]
              .join(' ')
              .toLowerCase()
              .includes(term))
      );
      const counts = {
        all: base.length,
        new: 0,
        investigating: 0,
        ticket_created: 0,
        resolved: 0,
      } as ReportPage['counts'];
      base.forEach((r) => {
        counts[r.status] += 1;
      });
      const rows = base
        .filter((r) => !q.status || q.status === 'all' || r.status === q.status)
        .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
      const tenants = [
        ...new Map(
          db.map((r) => [r.context.tenantId, r.context.tenantName])
        ).entries(),
      ].map(([id, name]) => ({ id, name }));
      return {
        items: rows
          .slice((q.page - 1) * q.pageSize, q.page * q.pageSize)
          .map(summarize),
        total: rows.length,
        counts,
        tenants,
      };
    },
    async getReport(id) {
      await delay(150);
      const r = db.find((x) => x.id === id);
      if (!r) throw new Error('Report not found');
      return structuredClone(r);
    },
    async updateStatus(id, status) {
      await delay(150);
      const r = db.find((x) => x.id === id);
      if (r) r.status = status;
    },
    async createTicket(id, input: TicketInput): Promise<TicketRef> {
      await delay(700);
      const r = db.find((x) => x.id === id);
      if (!r) throw new Error('Report not found');
      if (r.ticket) return r.ticket; // idempotent
      r.ticket = {
        id: `HD-${ticketSeq++}`,
        url: `https://helpdesk.example.com/tickets/HD-${ticketSeq - 1}`,
        priority: input.priority,
        createdAt: new Date().toISOString(),
        createdBy: 'Support Admin',
      };
      r.status = 'ticket_created';
      return r.ticket;
    },
  };
}

/**
 * Real backend. Suggested endpoints:
 *   GET   {base}/bug-reports?search=&tenantId=&status=&range=&failedOnly=&page=&pageSize=
 *   GET   {base}/bug-reports/:id
 *   PATCH {base}/bug-reports/:id/status    {status}
 *   POST  {base}/bug-reports/:id/ticket    {title, description, priority, includeScreenshots, includeApiTrace}
 * The server must enforce admin authorisation, audit-log every view, and call the help-desk itself.
 */
export function httpAdminApi(
  baseUrl: string,
  opts: { getToken?: () => string | undefined } = {}
): AdminLogsApi {
  const call = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const token = opts.getToken?.();
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    headers['Content-Type'] ??= 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    const body =
      typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    return request<T>(`${baseUrl.replace(/\/$/, '')}${path}`, {
      method: (init.method ?? 'GET') as HttpMethod,
      headers,
      body,
      credentials: 'include',
    });
  };
  return {
    listReports: (q) =>
      call(
        `/bug-reports?${new URLSearchParams(
          Object.entries(q)
            .filter(([, v]) => v !== undefined && v !== '' && v !== false)
            .map(([k, v]) => [k, String(v)])
        )}`
      ),
    getReport: (id) => call(`/bug-reports/${encodeURIComponent(id)}`),
    updateStatus: (id, status) =>
      call(`/bug-reports/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    createTicket: (id, input) =>
      call(`/bug-reports/${encodeURIComponent(id)}/ticket`, {
        method: 'POST',
        body: JSON.stringify(input),
        headers: { 'Idempotency-Key': `ticket-${id}` },
      }),
  };
}

const holder: { api: AdminLogsApi } = { api: createMockAdminApi() };
export const adminApi: AdminLogsApi = {
  listReports: (q) => holder.api.listReports(q),
  getReport: (id) => holder.api.getReport(id),
  updateStatus: (id, s) => holder.api.updateStatus(id, s),
  createTicket: (id, i) => holder.api.createTicket(id, i),
};
export const configureAdminApi = (api: AdminLogsApi) => {
  holder.api = api;
};

export type { ReportStatus };
