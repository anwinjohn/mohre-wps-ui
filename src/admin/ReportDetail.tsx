import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Loader2,
  Ticket,
} from 'lucide-react';
import type {
  BugReportRecord,
  ReportPatch,
  ReportStatus,
  Severity,
  TicketRef,
} from '../types/bugtypes';
import { adminApi } from '../hooks/useAdminApi';
import { dateTime, download, parseBrowser, timeAgo } from '../shared/format';
import { notify } from '../services';
import { ApiTracePanel } from './ApiTracePanel';
import { JsonViewer } from './JsonViewer';
import { ScreenshotPanel } from './ScreenshotPanel';
import { TicketDialog } from './TicketDialog';

export const STATUS_LABEL: Record<ReportStatus, string> = {
  new: 'New',
  investigating: 'Investigating',
  ticket_created: 'Ticket created',
  resolved: 'Resolved',
};
export const SEVERITY_LABEL: Record<Severity, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  critical: 'Critical',
};
type Tab = 'overview' | 'screenshots' | 'api' | 'raw';

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="ad-field">
      <dt>{label}</dt>
      <dd>{children || <span className="ad-muted">—</span>}</dd>
    </div>
  );
}

/** Same record with large base64 blobs shortened, so the raw JSON stays readable. */
function scrub(r: BugReportRecord) {
  const strip = (a?: { base64?: string } | null) =>
    a?.base64
      ? {
          ...a,
          base64: `<${a.base64.length} base64 chars omitted, use Download full JSON>`,
        }
      : a;
  return {
    ...r,
    screenshots: {
      uploaded: strip(r.screenshots.uploaded),
      application: strip(r.screenshots.application),
    },
  };
}

export function ReportDetail({
  id,
  onChanged,
  onBack,
  onNavigate,
  hasPrev,
  hasNext,
}: {
  id: string;
  onChanged: () => void;
  onBack: () => void;
  /** Moves to the previous/next report in the inbox order. */
  onNavigate?: (dir: -1 | 1) => void;
  hasPrev?: boolean;
  hasNext?: boolean;
}) {
  const [report, setReport] = useState<BugReportRecord | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('overview');
  const [ticketOpen, setTicketOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [assigneeDraft, setAssigneeDraft] = useState('');
  const [notesDraft, setNotesDraft] = useState('');
  const tabs = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    let live = true;
    setError('');
    adminApi
      .getReport(id)
      .then((r) => live && setReport(r))
      .catch(() => live && setError("Couldn't load this report."));
    return () => {
      live = false;
    };
  }, [id]);
  useEffect(() => {
    setReport(null);
    setTab('overview');
    return load();
  }, [load]);

  if (error)
    return (
      <div className="ad-detail-empty" role="alert">
        <p>{error}</p>
        <button type="button" className="ad-btn" onClick={load}>
          Try again
        </button>
      </div>
    );
  if (!report)
    return (
      <div className="ad-detail-empty" role="status">
        <Loader2 className="spin" aria-hidden="true" /> Loading report…
      </div>
    );

  const c = report.context;
  const assignee = report.assignee ?? null;
  const failed = report.apiTrace.filter((x) => x.failed).length;
  const shotCount = [
    report.screenshots.uploaded,
    report.screenshots.application,
  ].filter(Boolean).length;
  const TABS: { id: Tab; label: string; badge?: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'screenshots', label: 'Screenshots', badge: String(shotCount) },
    {
      id: 'api',
      label: 'API Trace',
      badge: failed ? `${failed} failed` : String(report.apiTrace.length),
    },
    { id: 'raw', label: 'Raw JSON' },
  ];
  const onTabKey = (e: React.KeyboardEvent) => {
    const i = TABS.findIndex((t) => t.id === tab);
    const n =
      e.key === 'ArrowRight'
        ? i + 1
        : e.key === 'ArrowLeft'
          ? i - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? TABS.length - 1
              : -1;
    if (n < 0) return;
    e.preventDefault();
    const next = TABS[(n + TABS.length) % TABS.length];
    setTab(next.id);
    requestAnimationFrame(() =>
      tabs.current?.querySelector<HTMLElement>(`#tab-${next.id}`)?.focus()
    );
  };

  const change = async (patch: ReportPatch) => {
    setSaving(true);
    try {
      const updated = await adminApi.updateReport(report.id, patch);
      setReport(updated);
      setNotesDraft(updated.resolutionNotes ?? '');
      onChanged();
    } catch {
      notify.error("Couldn't update the report.", { reportable: false });
    } finally {
      setSaving(false);
    }
  };
  const changeStatus = (s: Exclude<ReportStatus, 'ticket_created'>) =>
    change(s === 'resolved' ? { status: s, resolutionNotes: notesDraft || undefined } : { status: s });
  const onTicket = (t: TicketRef) => {
    setReport({ ...report, status: 'ticket_created', ticket: t });
    setTicketOpen(false);
    onChanged();
  };

  return (
    <article className="ad-detail" aria-label={`Report ${report.id}`}>
      <header className="ad-detail-head">
        <div className="ad-detail-nav">
          <button type="button" className="ad-btn ghost ad-back" onClick={onBack}>
            <ArrowLeft aria-hidden="true" /> Back to inbox
          </button>
          {onNavigate && (
            <div className="ad-ticket-nav" role="group" aria-label="Navigate reports">
              <button
                type="button"
                className="ad-iconbtn"
                aria-label="Previous report"
                disabled={!hasPrev}
                onClick={() => onNavigate(-1)}
              >
                <ChevronLeft aria-hidden="true" />
              </button>
              <button
                type="button"
                className="ad-iconbtn"
                aria-label="Next report"
                disabled={!hasNext}
                onClick={() => onNavigate(1)}
              >
                <ChevronRight aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
        <p className="ad-id">
          {report.id} · {c.tenantName}
        </p>
        <h2>{report.message}</h2>
        <div className="ad-detail-actions">
          <label className="ad-status-select">
            Severity
            <select
              value={report.severity}
              disabled={saving}
              onChange={(e) =>
                void change({ severity: e.target.value as Severity })
              }
            >
              {Object.entries(SEVERITY_LABEL).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="ad-status-select">
            Assignee
            <input
              type="text"
              value={assigneeDraft || (assignee ?? '')}
              placeholder="Unassigned"
              disabled={saving}
              onChange={(e) => setAssigneeDraft(e.target.value)}
              onBlur={() => {
                const v = assigneeDraft.trim() || null;
                if (v !== assignee) void change({ assignee: v });
              }}
            />
          </label>
          <label className="ad-status-select">
            Status
            <select
              value={report.status}
              disabled={saving}
              onChange={(e) =>
                void changeStatus(
                  e.target.value as Exclude<ReportStatus, 'ticket_created'>
                )
              }
            >
              <option value="new">New</option>
              <option value="investigating">Investigating</option>
              <option value="ticket_created" disabled>
                Ticket created
              </option>
              <option value="resolved">Resolved</option>
            </select>
          </label>
          {report.ticket ? (
            <a
              className="ad-ticket-badge"
              href={report.ticket.url}
              target="_blank"
              rel="noreferrer"
            >
              <Ticket aria-hidden="true" /> {report.ticket.id} ·{' '}
              {report.ticket.priority} <ExternalLink aria-hidden="true" />
            </a>
          ) : (
            <button
              type="button"
              className="ad-btn primary"
              onClick={() => setTicketOpen(true)}
            >
              <Ticket aria-hidden="true" /> Create help-desk ticket
            </button>
          )}
        </div>
      </header>

      <div
        className="ad-tabs"
        role="tablist"
        aria-label="Report sections"
        ref={tabs}
        onKeyDown={onTabKey}
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.badge && (
              <span
                className={`ad-count${t.id === 'api' && failed ? ' bad' : ''}`}
              >
                {t.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      <div
        className="ad-panel"
        role="tabpanel"
        id={`panel-${tab}`}
        aria-labelledby={`tab-${tab}`}
      >
        {tab === 'overview' && (
          <div className="ad-overview">
            <section className="ad-msg">
              <h3>User message</h3>
              <p>{report.message}</p>
            </section>
            {report.status === 'resolved' && (
              <section className="ad-msg">
                <h3>Resolution notes</h3>
                <textarea
                  value={notesDraft || (report.resolutionNotes ?? '')}
                  placeholder="How this was resolved (stored with the report)…"
                  rows={3}
                  disabled={saving}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  onBlur={() => {
                    const v = notesDraft.trim();
                    if (v !== (report.resolutionNotes ?? ''))
                      void change({ resolutionNotes: v || undefined });
                  }}
                />
              </section>
            )}
            {c.error && (
              <section className="ad-errbox">
                <h3>Error that triggered the report</h3>
                <code>{c.error}</code>
              </section>
            )}
            <div className="ad-cols">
              <section>
                <h3>Reporter</h3>
                <dl>
                  <Field label="Report type">{c.reportType}</Field>
                  <Field label="Report ID"><code>{c.reportId}</code></Field>
                  <Field label="Name">{c.userName}</Field>
                  <Field label="Email">
                    {c.userEmail && (
                      <a href={`mailto:${c.userEmail}`}>{c.userEmail}</a>
                    )}
                  </Field>
                  <Field label="User ID">
                    <code>{c.userId}</code>
                  </Field>
                </dl>
              </section>
              <section>
                <h3>Organisation</h3>
                <dl>
                  <Field label="Name">{c.tenantName}</Field>
                  <Field label="Tenant ID">
                    <code>{c.tenantId}</code>
                  </Field>
                </dl>
              </section>
              <section>
                <h3>Where &amp; when</h3>
                <dl>
                  <Field label="Page">{c.page}</Field>
                  <Field label="URL">
                    <span className="ad-break">{c.url}</span>
                  </Field>
                  <Field label="Received">
                    {dateTime(report.receivedAt)} ({timeAgo(report.receivedAt)})
                  </Field>
                  <Field label={`Submitted (${c.client.timezone})`}>
                    {dateTime(c.submittedAt, c.client.timezone)}
                  </Field>
                  <Field label="Submitted (UTC)">
                    {dateTime(c.submittedAt, 'UTC')}
                  </Field>
                </dl>
              </section>
              <section>
                <h3>Client environment</h3>
                <dl>
                  <Field label="Browser · OS">
                    {parseBrowser(c.userAgent)}
                  </Field>
                  <Field label="Platform">{c.client.platform}</Field>
                  <Field label="Language">{c.client.language}</Field>
                  <Field label="Viewport">{c.client.viewport}</Field>
                  <Field label="Screen">{c.client.screen}</Field>
                  <Field label="App version">{c.appVersion}</Field>
                  <Field label="Environment">{c.environment}</Field>
                  <Field label="User agent">
                    <span className="ad-break ad-small">{c.userAgent}</span>
                  </Field>
                </dl>
              </section>
              {c.diagnostics && (
                <section>
                  <h3>Runtime diagnostics</h3>
                  <dl>
                    <Field label="Network">
                      {c.diagnostics.online ? 'Online' : 'Offline'}
                      {c.diagnostics.connection?.effectiveType
                        ? ` · ${c.diagnostics.connection.effectiveType}`
                        : ''}
                    </Field>
                    <Field label="Round trip time">
                      {c.diagnostics.connection?.rttMs !== undefined
                        ? `${c.diagnostics.connection.rttMs} ms`
                        : undefined}
                    </Field>
                    <Field label="Downlink">
                      {c.diagnostics.connection?.downlinkMbps !== undefined
                        ? `${c.diagnostics.connection.downlinkMbps} Mbps`
                        : undefined}
                    </Field>
                    <Field label="Page visibility">
                      {c.diagnostics.visibilityState}
                    </Field>
                    <Field label="Pixel ratio">
                      {c.diagnostics.devicePixelRatio}
                    </Field>
                    <Field label="Navigation type">
                      {c.diagnostics.navigation?.type}
                    </Field>
                    <Field label="Page load">
                      {c.diagnostics.navigation?.loadEventMs !== undefined
                        ? `${c.diagnostics.navigation.loadEventMs} ms`
                        : undefined}
                    </Field>
                    <Field label="DOM ready">
                      {c.diagnostics.navigation?.domContentLoadedMs !==
                      undefined
                        ? `${c.diagnostics.navigation.domContentLoadedMs} ms`
                        : undefined}
                    </Field>
                    <Field label="Redirects">
                      {c.diagnostics.navigation?.redirectCount}
                    </Field>
                    <Field label="Transfer size">
                      {c.diagnostics.navigation?.transferSize !== undefined
                        ? `${c.diagnostics.navigation.transferSize} bytes`
                        : undefined}
                    </Field>
                    <Field label="Logical cores">
                      {c.diagnostics.hardwareConcurrency}
                    </Field>
                    <Field label="Device memory">
                      {c.diagnostics.deviceMemoryGb !== undefined
                        ? `${c.diagnostics.deviceMemoryGb} GB`
                        : undefined}
                    </Field>
                    <Field label="Secure context">
                      {String(c.diagnostics.secureContext)}
                    </Field>
                    <Field label="Cookies enabled">
                      {String(c.diagnostics.cookiesEnabled)}
                    </Field>
                    <Field label="Service worker">
                      {String(c.diagnostics.serviceWorkerControlled)}
                    </Field>
                    <Field label="IndexedDB">
                      {String(c.diagnostics.indexedDbAvailable)}
                    </Field>
                    <Field label="Web Crypto">
                      {String(c.diagnostics.cryptoSubtleAvailable)}
                    </Field>
                  </dl>
                </section>
              )}
              {c.exception && (
                <section className="ad-errbox">
                  <h3>Exception details</h3>
                  <dl>
                    <Field label="Type">{c.exception.name}</Field>
                    <Field label="Source">{c.exception.source}</Field>
                    <Field label="Status">{c.exception.status}</Field>
                    <Field label="Code">{c.exception.code}</Field>
                    <Field label="Cause">{c.exception.cause?.message}</Field>
                  </dl>
                  {c.exception.stack && (
                    <code>{c.exception.stack}</code>
                  )}
                </section>
              )}
            </div>
          </div>
        )}
        {tab === 'screenshots' && (
          <ScreenshotPanel
            uploaded={report.screenshots.uploaded}
            application={report.screenshots.application}
          />
        )}
        {tab === 'api' && (
          <>
            <p className="ad-note">
              Sensitive fields (tokens, passwords, IBAN, Emirates ID…) are
              masked in the browser before sending. The newest failing call is
              expanded.
            </p>
            <ApiTracePanel calls={report.apiTrace} />
          </>
        )}
        {tab === 'raw' && (
          <>
            <div className="ad-raw-bar">
              <button
                type="button"
                className="ad-btn ghost"
                onClick={() =>
                  download(`${report.id}.json`, JSON.stringify(report, null, 2))
                }
              >
                <Download aria-hidden="true" /> Download full JSON
              </button>
            </div>
            <JsonViewer title="Report payload" value={scrub(report)} />
          </>
        )}
      </div>
      {ticketOpen && (
        <TicketDialog
          report={report}
          onClose={() => setTicketOpen(false)}
          onCreated={onTicket}
        />
      )}
    </article>
  );
}
