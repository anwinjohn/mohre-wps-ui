import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, ShieldCheck } from 'lucide-react';
import type { PurgeDuplicatesResult } from '../types/bugtypes';
import { adminApi } from '../hooks/useAdminApi';
import { dateTime } from '../shared/format';
import { notify } from '../services';
import { Modal } from './Modal';

const toLocalInput = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Local datetime-local input value → ISO 8601. */
const toIso = (value: string) => new Date(value).toISOString();

const BANNER =
  'Consolidates all duplicate bug logs with identical error fingerprints within the selected date range into a single canonical record (preserving total occurrence count and latest metadata) and purges redundant duplicates. This cannot be undone.';

/**
 * Date-range deduplication: merges duplicate bug reports with identical error
 * fingerprints into one canonical record per fingerprint.
 */
export function PurgeDuplicatesDialog({
  onClose,
  onPurged,
}: {
  onClose: () => void;
  onPurged: (result: PurgeDuplicatesResult) => void;
}) {
  const now = useRef(new Date());
  const [from, setFrom] = useState(
    toLocalInput(new Date(now.current.getTime() - 7 * 86_400_000))
  );
  const [to, setTo] = useState(toLocalInput(now.current));
  const [rangeError, setRangeError] = useState('');
  const [phase, setPhase] = useState<'form' | 'confirm' | 'running'>('form');
  const [result, setResult] = useState<PurgeDuplicatesResult | null>(null);

  const fromIso = from ? toIso(from) : null;
  const toIsoValue = to ? toIso(to) : null;

  useEffect(() => {
    setRangeError(
      fromIso && toIsoValue && fromIso > toIsoValue
        ? 'The start of the range must be before the end.'
        : ''
    );
  }, [fromIso, toIsoValue]);

  const run = async () => {
    if (!fromIso || !toIsoValue) return;
    setPhase('running');
    try {
      const r = await adminApi.purgeDuplicates({
        fromDate: fromIso,
        toDate: toIsoValue,
      });
      setResult(r);
      onPurged(r);
    } catch {
      notify.error("Couldn't purge duplicate logs. Nothing was changed.", {
        reportable: false,
      });
      setPhase('form');
    }
  };

  return (
    <Modal
      title="Purge duplicate logs"
      busy={phase === 'running'}
      onClose={() => {
        if (phase !== 'running') onClose();
      }}
    >
      {result ? (
        <div className="ad-purge-done" role="status">
          <ShieldCheck aria-hidden="true" />
          <p>
            <strong>
              {result.purged} duplicate record{result.purged === 1 ? '' : 's'}
            </strong>{' '}
            {result.purged === 1 ? 'was' : 'were'} consolidated into{' '}
            <strong>
              {result.consolidated} canonical record
              {result.consolidated === 1 ? '' : 's'}
            </strong>
            .
          </p>
          <div className="ad-modal-foot">
            <button type="button" className="ad-btn primary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      ) : phase === 'confirm' ? (
        <div className="ad-purge-confirm">
          <div className="ad-purge-banner" role="note">
            <AlertTriangle aria-hidden="true" />
            <p>{BANNER}</p>
          </div>
          <dl className="ad-purge-range">
            <div>
              <dt>From</dt>
              <dd>{fromIso && dateTime(fromIso)}</dd>
            </div>
            <div>
              <dt>To</dt>
              <dd>{toIsoValue && dateTime(toIsoValue)}</dd>
            </div>
          </dl>
          <div className="ad-modal-foot">
            <button
              type="button"
              className="ad-btn ghost"
              onClick={() => setPhase('form')}
            >
              Back
            </button>
            <button
              type="button"
              className="ad-btn danger"
              onClick={() => void run()}
            >
              <AlertTriangle aria-hidden="true" /> Purge duplicates
            </button>
          </div>
        </div>
      ) : (
        <div className="ad-purge-form">
          <div className="ad-purge-banner" role="note">
            <AlertTriangle aria-hidden="true" />
            <p>{BANNER}</p>
          </div>
          <div className="ad-form">
            <label>
              From date &amp; time
              <input
                type="datetime-local"
                data-autofocus
                value={from}
                max={to || undefined}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label>
              To date &amp; time
              <input
                type="datetime-local"
                value={to}
                min={from || undefined}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
            {rangeError && (
              <p className="ad-err" role="alert">
                {rangeError}
              </p>
            )}
          </div>
          <div className="ad-modal-foot">
            <button type="button" className="ad-btn ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="ad-btn danger"
              disabled={!fromIso || !toIsoValue || !!rangeError}
              onClick={() => setPhase('confirm')}
            >
              Review purge
            </button>
          </div>
        </div>
      )}
      {phase === 'running' && (
        <p className="ad-purge-running" role="status">
          <Loader2 className="spin" aria-hidden="true" /> Purging duplicates…
        </p>
      )}
    </Modal>
  );
}
