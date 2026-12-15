import React, { useState } from 'react';
import { ChevronRight, Copy } from 'lucide-react';
import type { ApiCall } from '../shared/bugReportTypes';
import { notify } from '../services';
import { copyText, dateTime } from '../shared/format';
import { JsonViewer } from './JsonViewer';

const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
export function toCurl(c: ApiCall): string {
  const h = Object.entries(c.request.headers ?? {})
    .map(([k, v]) => ` -H ${q(`${k}: ${v}`)}`)
    .join('');
  const body =
    c.request.body !== undefined
      ? ` --data-raw ${q(JSON.stringify(c.request.body))}`
      : '';
  return `curl -X ${c.request.method} ${q(c.request.url)}${h}${body}`;
}
const statusClass = (s: number) =>
  s === 0 || s >= 500 ? 'bad' : s >= 400 ? 'warn' : 'ok';
const errorCount = (c: ApiCall) => {
  const b = c.response.body as { errors?: unknown } | undefined;
  return Array.isArray(b?.errors) ? b.errors.length : 0;
};

async function copy(text: string, label: string) {
  notify.success((await copyText(text)) ? `${label} copied.` : 'Copy failed.', {
    id: 'copy',
  });
}

function CallRow({ call, startOpen }: { call: ApiCall; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const { request: rq, response: rs } = call;
  const errs = errorCount(call);
  return (
    <li className={`ad-call${call.failed ? ' failed' : ''}`}>
      <button
        type="button"
        className="ad-call-head"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight aria-hidden="true" className={open ? 'open' : ''} />
        <b className="ad-method">{rq.method}</b>
        <span className="ad-url" title={rq.url}>
          {rq.url}
        </span>
        <span className={`ad-st ${statusClass(rs.status)}`}>
          {rs.status || 'ERR'} {rs.statusText}
        </span>
        {errs > 0 && (
          <span className="ad-chip warn">
            {errs} validation error{errs > 1 ? 's' : ''}
          </span>
        )}
        <small>{call.durationMs} ms</small>
      </button>
      {open && (
        <div className="ad-call-body">
          <p className="ad-call-meta">
            {dateTime(call.at)}
            {call.correlationId && (
              <>
                {' '}
                · Trace ID <code>{call.correlationId}</code>{' '}
                <button
                  type="button"
                  className="ad-linkbtn"
                  onClick={() => copy(call.correlationId!, 'Trace ID')}
                >
                  copy
                </button>
              </>
            )}
          </p>
          <div className="ad-call-actions">
            <button
              type="button"
              className="ad-btn ghost"
              onClick={() => copy(toCurl(call), 'cURL command')}
            >
              <Copy aria-hidden="true" /> Copy as cURL
            </button>
            <span>
              Secrets are masked in the capture, so replace{' '}
              <code>***REDACTED***</code> before running.
            </span>
          </div>
          <div className="ad-call-cols">
            <section>
              <h4>Request</h4>
              <JsonViewer
                title="Headers"
                value={rq.headers}
                empty="No headers"
              />
              <JsonViewer
                title="Body"
                value={rq.body}
                empty="No request body"
              />
            </section>
            <section>
              <h4>Response</h4>
              <JsonViewer
                title="Headers"
                value={rs.headers}
                empty="No headers"
              />
              <JsonViewer
                title="Body"
                value={rs.body}
                empty="No response body captured"
              />
            </section>
          </div>
        </div>
      )}
    </li>
  );
}

export function ApiTracePanel({ calls }: { calls: ApiCall[] }) {
  if (!calls.length)
    return (
      <p className="ad-empty">No API calls were captured with this report.</p>
    );
  const ordered = [...calls].sort((a, b) => b.at.localeCompare(a.at));
  const firstFailed = ordered.find((c) => c.failed)?.id ?? ordered[0].id;
  return (
    <ul className="ad-calls">
      {ordered.map((c) => (
        <CallRow key={c.id} call={c} startOpen={c.id === firstFailed} />
      ))}
    </ul>
  );
}
