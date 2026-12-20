import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Braces,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Image as ImageIcon,
  Inbox,
  RefreshCw,
  Search,
  Ticket,
} from 'lucide-react';
import type {
  PurgeDuplicatesResult,
  ReportPage,
  ReportQuery,
  ReportStatus,
  ReportSummary,
  Severity,
} from '../types/bugtypes';
import { adminApi } from '../hooks/useAdminApi';
import { permissionGuard } from '../services/permissionGuard';
import { notify } from '../services';
import { ReportDetail, SEVERITY_LABEL, STATUS_LABEL } from './ReportDetail';
import { PurgeDuplicatesDialog } from './PurgeDuplicatesDialog';
import { timeAgo } from '../shared/format';
import '../styles/admin.css';

const PAGE_SIZE = 25;
const MENU_KEY = 'audit-logs';
const STATUS_TABS: (ReportStatus | 'all')[] = [
  'all',
  'new',
  'investigating',
  'ticket_created',
  'resolved',
];

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function Row({ r, onSelect }: { r: ReportSummary; onSelect: () => void }) {
  const shots = Number(r.hasUploaded) + Number(r.hasApplicationShot);
  return (
    <li>
      <button
        type="button"
        className={`ad-row${r.status === 'new' ? ' unread' : ''}`}
        onClick={onSelect}
      >
        <span className={`ad-sev sev-${r.severity}`} aria-hidden="true" />
        <span className="ad-row-main">
          <span className="ad-row-top">
            <span className="ad-row-title">
              <strong>{r.message}</strong>
              {r.status === 'new' && (
                <span className="ad-dot" aria-hidden="true" />
              )}
            </span>
            <time dateTime={r.receivedAt}>{timeAgo(r.receivedAt)}</time>
          </span>
          <span className="ad-row-meta">
            <code className="ad-ref">{r.id.slice(0, 8)}</code>
            {r.tenantName} · {r.reporter || r.reporterEmail} · {r.page}
          </span>
          <span className="ad-row-tags">
            <span className={`ad-chip sev-${r.severity}`}>
              {SEVERITY_LABEL[r.severity]}
            </span>
            <span className={`ad-badge ${r.status}`}>
              {STATUS_LABEL[r.status]}
            </span>
            {r.errorLabel && (
              <span className="ad-chip bad">{r.errorLabel}</span>
            )}
            {r.assignee && (
              <span className="ad-chip" title="Assignee">
                {r.assignee}
              </span>
            )}
            {r.ticket && (
              <span className="ad-chip">
                <Ticket aria-hidden="true" /> {r.ticket.id}
              </span>
            )}
          </span>
        </span>
        <span className="ad-row-side">
          {(r.occurrences ?? 1) > 1 && (
            <span
              className="ad-occ"
              title={`${r.occurrences} occurrences of this error`}
            >
              ×{r.occurrences}
            </span>
          )}
          <span className="ad-icons">
            {shots > 0 && (
              <span title={`${shots} screenshot(s)`}>
                <ImageIcon aria-hidden="true" />
                <span className="ad-sr">{shots} screenshots</span>
              </span>
            )}
            {r.apiCalls > 0 && (
              <span
                title={`${r.apiCalls} API call(s), ${r.failedCalls} failed`}
                className={r.failedCalls ? 'bad' : ''}
              >
                <Braces aria-hidden="true" />
                {r.apiCalls}
                <span className="ad-sr">
                  {' '}
                  API calls, {r.failedCalls} failed
                </span>
              </span>
            )}
          </span>
        </span>
      </button>
    </li>
  );
}

/**
 * Admin log-monitoring panel. Serve at /admin/logs behind your admin authentication;
 * the backend must authorise every call (this UI is not a security boundary).
 */
export default function AdminApp() {
  const [filters, setFilters] = useState({
    search: '',
    tenantId: '',
    severity: 'all' as Severity | 'all',
    range: '30d' as NonNullable<ReportQuery['range']>,
    failedOnly: false,
  });
  const [status, setStatus] = useState<ReportStatus | 'all'>('all');
  const [pageNo, setPageNo] = useState(1);
  const [data, setData] = useState<ReportPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [selected, setSelected] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get('report')
  );
  const [purgeOpen, setPurgeOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const search = useDebounced(filters.search);

  const query = useMemo<ReportQuery>(
    () => ({
      search,
      tenantId: filters.tenantId || undefined,
      severity: filters.severity,
      range: filters.range,
      failedOnly: filters.failedOnly,
      status,
      page: pageNo,
      pageSize: PAGE_SIZE,
    }),
    [
      search,
      filters.tenantId,
      filters.severity,
      filters.range,
      filters.failedOnly,
      status,
      pageNo,
    ]
  );
  useEffect(() => {
    setPageNo(1);
  }, [
    search,
    filters.tenantId,
    filters.severity,
    filters.range,
    filters.failedOnly,
    status,
  ]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    adminApi
      .listReports(query)
      .then((p) => {
        if (live) {
          setData(p);
        }
      })
      .catch(() => live && setError("Couldn't load reports."))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [query, tick]);

  // live monitoring: refresh every 30 s while the tab is visible
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') setTick((n) => n + 1);
    }, 30_000);
    return () => clearInterval(t);
  }, []);

  const select = useCallback((id: string | null) => {
    if (id) {
      const keepScroll = listRef.current?.scrollTop ?? 0;
      setSelected(id);
      const url = new URL(window.location.href);
      url.searchParams.set('report', id);
      window.history.replaceState(null, '', url);
      window.sessionStorage.setItem('ad-list-scroll', String(keepScroll));
      return;
    }
    setSelected(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('report');
    window.history.replaceState(null, '', url);
    requestAnimationFrame(() => {
      const saved = Number(
        window.sessionStorage.getItem('ad-list-scroll') ?? '0'
      );
      if (listRef.current && saved) listRef.current.scrollTop = saved;
    });
  }, []);

  const refresh = useCallback(() => setTick((n) => n + 1), []);

  const onPurged = useCallback(
    (result: PurgeDuplicatesResult) => {
      notify.success(
        `Purged ${result.purged} duplicate record${result.purged === 1 ? '' : 's'} into ${result.consolidated} canonical record${result.consolidated === 1 ? '' : 's'}.`,
        { reportable: false }
      );
      refresh();
    },
    [refresh]
  );

  const total = data?.total ?? 0;
  const from = total ? (pageNo - 1) * PAGE_SIZE + 1 : 0;
  const to = Math.min(pageNo * PAGE_SIZE, total);
  const openCount = (data?.counts.new ?? 0) + (data?.counts.investigating ?? 0);

  return (
    <div className="a-page">
      <main className={`ad-main${selected ? ' has-sel' : ''}`}>
        {selected ? (
          <section
            className="ad-detail-pane ad-full"
            aria-label="Report details"
          >
            <ReportDetail
              id={selected}
              onChanged={refresh}
              onBack={() => select(null)}
              onNavigate={(dir) => {
                const idx =
                  data?.items.findIndex((x) => x.id === selected) ?? -1;
                if (idx < 0 || !data) return;
                const next = data.items[idx + dir];
                if (next) select(next.id);
              }}
              hasPrev={
                !!data &&
                (data.items.findIndex((x) => x.id === selected) ?? -1) > 0
              }
              hasNext={
                !!data &&
                data.items.findIndex((x) => x.id === selected) <
                  data.items.length - 1
              }
            />
          </section>
        ) : (
          <>
            <section className="ad-command" aria-label="Triage controls">
              <div className="ad-command-row">
                <label className="ad-search">
                  <Search aria-hidden="true" />
                  <span className="ad-sr">Search reports</span>
                  <input
                    type="search"
                    placeholder="Search bug ID, error, route, user, organisation…"
                    value={filters.search}
                    onChange={(e) =>
                      setFilters({ ...filters, search: e.target.value })
                    }
                  />
                </label>
                <div className="ad-command-actions">
                  <button
                    type="button"
                    className="ad-btn ghost"
                    onClick={refresh}
                    disabled={loading}
                    title="Reload the latest logs"
                  >
                    <RefreshCw
                      className={loading ? 'spin' : ''}
                      aria-hidden="true"
                    />
                    Refresh
                  </button>
                  <button
                    type="button"
                    className="ad-btn ghost ad-purge-btn"
                    title={
                      permissionGuard.can(MENU_KEY, 'delete')
                        ? 'Consolidate duplicate logs over a date range'
                        : 'You need the purge permission for this'
                    }
                    onClick={() => {
                      if (
                        !permissionGuard.guard(MENU_KEY, 'delete', {
                          message: 'purge duplicate logs',
                        })
                      )
                        return;
                      setPurgeOpen(true);
                    }}
                  >
                    <Eraser aria-hidden="true" /> Purge duplicates
                  </button>
                </div>
              </div>
              <div className="ad-command-row2">
                <div
                  className="ad-tabs-status"
                  role="group"
                  aria-label="Filter by status"
                >
                  {STATUS_TABS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={status === s}
                      className={status === s ? 'on' : ''}
                      onClick={() => setStatus(s)}
                    >
                      {s === 'all' ? 'All' : STATUS_LABEL[s]}
                      <span>{data?.counts[s] ?? 0}</span>
                    </button>
                  ))}
                </div>
                <div className="ad-filters-inline">
                  <label>
                    <span className="ad-sr">Organisation</span>
                    <select
                      value={filters.tenantId}
                      onChange={(e) =>
                        setFilters({ ...filters, tenantId: e.target.value })
                      }
                    >
                      <option value="">All organisations</option>
                      {data?.tenants.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="ad-sr">Severity</span>
                    <select
                      value={filters.severity}
                      onChange={(e) =>
                        setFilters({
                          ...filters,
                          severity: e.target.value as Severity | 'all',
                        })
                      }
                    >
                      <option value="all">All severities</option>
                      {(Object.keys(SEVERITY_LABEL) as Severity[]).map((s) => (
                        <option key={s} value={s}>
                          {SEVERITY_LABEL[s]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="ad-sr">Period</span>
                    <select
                      value={filters.range}
                      onChange={(e) =>
                        setFilters({
                          ...filters,
                          range: e.target.value as typeof filters.range,
                        })
                      }
                    >
                      <option value="24h">Last 24 hours</option>
                      <option value="7d">Last 7 days</option>
                      <option value="30d">Last 30 days</option>
                      <option value="all">All time</option>
                    </select>
                  </label>
                  <label className="ad-check">
                    <input
                      type="checkbox"
                      checked={filters.failedOnly}
                      onChange={(e) =>
                        setFilters({ ...filters, failedOnly: e.target.checked })
                      }
                    />{' '}
                    Failed API calls only
                  </label>
                </div>
              </div>
            </section>

            <section className="ad-inbox-pane" aria-label="Reported issues">
              {error && (
                <p className="ad-err" role="alert">
                  {error}{' '}
                  <button
                    type="button"
                    className="ad-linkbtn"
                    onClick={() => setTick((n) => n + 1)}
                  >
                    Retry
                  </button>
                </p>
              )}
              <div className="ad-list" ref={listRef} aria-busy={loading}>
                <ul>
                  {data?.items.map((r) => (
                    <Row key={r.id} r={r} onSelect={() => select(r.id)} />
                  ))}
                  {!loading && data && !data.items.length && (
                    <li className="ad-empty">
                      <Inbox aria-hidden="true" />
                      <p>
                        {total === 0
                          ? `The inbox is clear — no reports${openCount ? `, ${openCount} open` : ''}.`
                          : 'No reports match these filters.'}
                      </p>
                    </li>
                  )}
                  {loading && !data && (
                    <li className="ad-empty" role="status">
                      Loading reports…
                    </li>
                  )}
                </ul>
              </div>
              <footer className="ad-pager">
                <span>
                  {from}–{to} of {total}
                </span>
                <span>
                  <button
                    type="button"
                    className="ad-btn ghost"
                    disabled={pageNo <= 1}
                    onClick={() => setPageNo(pageNo - 1)}
                  >
                    <ChevronLeft aria-hidden="true" /> Previous
                  </button>
                  <button
                    type="button"
                    className="ad-btn ghost"
                    disabled={to >= total}
                    onClick={() => setPageNo(pageNo + 1)}
                  >
                    Next <ChevronRight aria-hidden="true" />
                  </button>
                </span>
              </footer>
            </section>
          </>
        )}
      </main>
      {purgeOpen && (
        <PurgeDuplicatesDialog
          onClose={() => setPurgeOpen(false)}
          onPurged={onPurged}
        />
      )}
    </div>
  );
}
