import React, { useState } from 'react';
import { Loader2, Ticket } from 'lucide-react';
import type { BugReportRecord, Priority, TicketRef } from '../types/bugtypes';import { adminApi } from '../hooks/useAdminApi';
import { dateTime, parseBrowser } from '../shared/format';
import { notify } from '../services';
import { Modal } from './Modal';

export function buildTicketDescription(r: BugReportRecord): string {
  const c = r.context,
    failed = r.apiTrace.filter((x) => x.failed);
  return [
    `Bug report ${r.id}: ${window.location.origin}/admin/logs?report=${encodeURIComponent(r.id)}`,
    '',
    `Reporter: ${c.userName} <${c.userEmail}> (${c.userId})`,
    `Organisation: ${c.tenantName} (${c.tenantId})`,
    `Page: ${c.url}`,
    `Submitted: ${dateTime(r.context.submittedAt, 'UTC')} UTC (user timezone: ${c.client.timezone})`,
    c.error ? `Error: ${c.error}` : '',
    `Environment: ${parseBrowser(c.userAgent)}, viewport ${c.client.viewport}, ${c.client.language}`,
    '',
    'User message:',
    ...r.message.split('\n').map((l) => `> ${l}`),
    ...(failed.length
      ? [
          '',
          'Failed API calls:',
          ...failed.map(
            (x) =>
              `- ${x.request.method} ${x.request.url} → ${x.response.status} ${x.response.statusText ?? ''}${x.correlationId ? ` (trace ${x.correlationId})` : ''}`
          ),
        ]
      : []),
  ]
    .filter((l, i, a) => l !== '' || a[i - 1] !== '')
    .join('\n');
}

const PRIORITIES: { id: Priority; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
  { id: 'critical', label: 'Critical' },
];
/** Ticket priority starts from the report's triaged severity (admins re-triage). */
const priorityFor = (r: BugReportRecord): Priority =>
  r.apiTrace.some((c) => c.response.status >= 500) && r.severity === 'medium'
    ? 'high'
    : r.severity;

export function TicketDialog({
  report,
  onClose,
  onCreated,
}: {
  report: BugReportRecord;
  onClose: () => void;
  onCreated: (t: TicketRef) => void;
}) {
  const [title, setTitle] = useState(
    `[${report.context.tenantName}] ${report.message.replace(/\s+/g, ' ').slice(0, 90)}`
  );
  const [description, setDescription] = useState(() =>
    buildTicketDescription(report)
  );
  const [priority, setPriority] = useState<Priority>(() =>
    priorityFor(report)
  );
  const [shots, setShots] = useState(true);
  const [trace, setTrace] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const hasShots = !!(
    report.screenshots.uploaded || report.screenshots.application
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const ticket = await adminApi.createTicket(report.id, {
        title: title.trim(),
        description,
        priority,
        includeScreenshots: shots && hasShots,
        includeApiTrace: trace && report.apiTrace.length > 0,
      });
      notify.success(`Ticket ${ticket.id} created in the help-desk.`, {
        reportable: false,
      });
      onCreated(ticket);
    } catch {
      setError(
        'The help-desk request failed. No ticket was created. Please try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Create help-desk ticket" onClose={onClose} busy={busy} wide>
      <form onSubmit={submit} className="ad-form">
        <p className="ad-hint">
          Creates one ticket for <strong>{report.id}</strong> through the
          backend. Sending it twice will not create a duplicate.
        </p>
        <label>
          Title
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            required
            data-autofocus
          />
        </label>
        <fieldset>
          <legend>Priority</legend>
          <div className="ad-seg">
            {PRIORITIES.map((p) => (
              <label key={p.id} className={priority === p.id ? 'on' : ''}>
                <input
                  type="radio"
                  name="prio"
                  checked={priority === p.id}
                  onChange={() => setPriority(p.id)}
                />
                {p.label}
              </label>
            ))}
          </div>
        </fieldset>
        <label>
          Description
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={11}
          />
        </label>
        <div className="ad-checks">
          <label>
            <input
              type="checkbox"
              checked={shots && hasShots}
              disabled={!hasShots}
              onChange={(e) => setShots(e.target.checked)}
            />{' '}
            Attach screenshots {!hasShots && '(none)'}
          </label>
          <label>
            <input
              type="checkbox"
              checked={trace && report.apiTrace.length > 0}
              disabled={!report.apiTrace.length}
              onChange={(e) => setTrace(e.target.checked)}
            />{' '}
            Attach API request/response JSON{' '}
            {!report.apiTrace.length && '(none)'}
          </label>
        </div>
        {error && (
          <p className="ad-err" role="alert">
            {error}
          </p>
        )}
        <footer className="ad-modal-foot">
          <button
            type="button"
            className="ad-btn ghost"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="ad-btn primary"
            disabled={busy || !title.trim()}
          >
            {busy ? (
              <>
                <Loader2 className="spin" aria-hidden="true" /> Creating…
              </>
            ) : (
              <>
                <Ticket aria-hidden="true" /> Create ticket
              </>
            )}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
