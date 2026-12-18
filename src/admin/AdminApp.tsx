import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Braces,
  Bug,
  Image as ImageIcon,
  RefreshCw,
  Search,
  Ticket,
} from 'lucide-react';
import type {
  ReportPage,
  ReportQuery,
  ReportStatus,
  ReportSummary,
} from '../types/bugtypes';
import { adminApi } from '../hooks/useAdminApi';
import { ReportDetail, STATUS_LABEL } from './ReportDetail';
import { timeAgo } from '../shared/format';
import '../styles/admin.css';

const PAGE_SIZE = 10;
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

function Row({
  r,
  selected,
  onSelect,
}: {
  r: ReportSummary;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        className={`ad-row${selected ? ' sel' : ''}${r.status === 'new' ? ' unread' : ''}`}
        aria-current={selected ? 'true' : undefined}
        onClick={onSelect}
      >
        <span className="ad-row-top">
          <strong>{r.message}</strong>
          <time dateTime={r.receivedAt}>{timeAgo(r.receivedAt)}</time>
        </span>
        <span className="ad-row-meta">
          {r.tenantName} · {r.userName || r.userEmail} · {r.page}
        </span>
        <span className="ad-row-tags">
          <span className={`ad-badge ${r.status}`}>
            {STATUS_LABEL[r.status]}
          </span>
          {r.errorLabel && <span className="ad-chip bad">{r.errorLabel}</span>}
          {r.ticket && (
            <span className="ad-chip">
              <Ticket aria-hidden="true" /> {r.ticket.id}
            </span>
          )}
          <span className="ad-icons">
            {(r.hasUploaded || r.hasApplicationShot) && (
              <span
                title={`${Number(r.hasUploaded) + Number(r.hasApplicationShot)} screenshot(s)`}
              >
                <ImageIcon aria-hidden="true" />
                <span className="ad-sr">
                  {Number(r.hasUploaded) + Number(r.hasApplicationShot)}{' '}
                  screenshots
                </span>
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
    range: '30d' as NonNullable<ReportQuery['range']>,
    failedOnly: false,
  });
  const [status, setStatus] = useState<ReportStatus | 'all'>('all');
  const [pageNo, setPageNo] = useState(1);
  const [data, setData] = useState<ReportPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updated, setUpdated] = useState<Date | null>(null);
  const [tick, setTick] = useState(0);
  const [selected, setSelected] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get('report')
  );
  const search = useDebounced(filters.search);

  const query = useMemo<ReportQuery>(
    () => ({
      search,
      tenantId: filters.tenantId || undefined,
      range: filters.range,
      failedOnly: filters.failedOnly,
      status,
      page: pageNo,
      pageSize: PAGE_SIZE,
    }),
    [
      search,
      filters.tenantId,
      filters.range,
      filters.failedOnly,
      status,
      pageNo,
    ]
  );
  useEffect(() => {
    setPageNo(1);
  }, [search, filters.tenantId, filters.range, filters.failedOnly, status]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    adminApi
      .listReports(query)
      .then((p) => {
        if (live) {
          setData(p);
          setUpdated(new Date());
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
    setSelected(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('report', id);
    else url.searchParams.delete('report');
    window.history.replaceState(null, '', url);
  }, []);

  const total = data?.total ?? 0;
  const from = total ? (pageNo - 1) * PAGE_SIZE + 1 : 0;
  const to = Math.min(pageNo * PAGE_SIZE, total);

  return (
    <div className="ad-shell">
      <header className="ad-top">
        <div className="ad-brand">
          <span className="ad-logo">
            <Bug aria-hidden="true" />
          </span>
          <div>
            <strong>FinTech Connect</strong>
            <span>Log Monitoring</span>
          </div>
        </div>
        <div className="ad-top-right">
          <span className="ad-muted" aria-live="polite">
            {updated ? `Updated ${updated.toLocaleTimeString('en-GB')}` : ''}
          </span>
          <button
            type="button"
            className="ad-btn ghost"
            onClick={() => setTick((n) => n + 1)}
            disabled={loading}
          >
            <RefreshCw aria-hidden="true" className={loading ? 'spin' : ''} />{' '}
            Refresh
          </button>
          <span className="ad-admin">
            <span className="ad-avatar" aria-hidden="true">
              SA
            </span>
            Support Admin
          </span>
        </div>
      </header>

      <main className={`ad-main${selected ? ' has-sel' : ''}`}>
        <section className="ad-list-pane" aria-label="Reported issues">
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
          <div className="ad-filters">
            <label className="ad-search">
              <Search aria-hidden="true" />
              <span className="ad-sr">Search reports</span>
              <input
                type="search"
                placeholder="Search message, user, organisation, error…"
                value={filters.search}
                onChange={(e) =>
                  setFilters({ ...filters, search: e.target.value })
                }
              />
            </label>
            <label>
              Organisation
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
              Period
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
          <ul className="ad-list" aria-busy={loading}>
            {data?.items.map((r) => (
              <Row
                key={r.id}
                r={r}
                selected={r.id === selected}
                onSelect={() => select(r.id)}
              />
            ))}
            {!loading && data && !data.items.length && (
              <li className="ad-empty">No reports match these filters.</li>
            )}
            {loading && !data && (
              <li className="ad-empty" role="status">
                Loading reports…
              </li>
            )}
          </ul>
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
                Previous
              </button>
              <button
                type="button"
                className="ad-btn ghost"
                disabled={to >= total}
                onClick={() => setPageNo(pageNo + 1)}
              >
                Next
              </button>
            </span>
          </footer>
        </section>

        <section className="ad-detail-pane" aria-label="Report details">
          {selected ? (
            <ReportDetail
              id={selected}
              onChanged={() => setTick((n) => n + 1)}
              onBack={() => select(null)}
            />
          ) : (
            <div className="ad-detail-empty">
              <Bug aria-hidden="true" />
              <p>
                Select a report to see its screenshots, API requests and
                responses.
              </p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
