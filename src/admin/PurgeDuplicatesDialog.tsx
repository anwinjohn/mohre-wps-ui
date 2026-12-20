import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, ShieldCheck } from 'lucide-react';
import type { PurgeDuplicatesResult } from '../types/bugtypes';
import { adminApi } from '../hooks/useAdminApi';
import { dateTime } from '../shared/format';
import { notify } from '../services';
import { Modal } from './Modal';
import {
  DateTimeRangePicker,
  formatDuration,
  lastDays,
  type DateTimeRange,
} from '../components/layout/DateTimeRangePicker';
import '../styles/purgeDuplicatesDialog.css';

const BANNER =
  'Consolidates all duplicate bug logs with identical error fingerprints within the selected date range into a single canonical record (preserving total occurrence count and latest metadata) and purges redundant duplicates. This cannot be undone.';

/**
 * Date-range deduplication: merges duplicate bug reports with identical error
 * fingerprints into one canonical record per fingerprint.
 *
 * Flow: pick range -> review & acknowledge -> run -> result.
 */
export function PurgeDuplicatesDialog({
  onClose,
  onPurged,
}: {
  onClose: () => void;
  onPurged: (result: PurgeDuplicatesResult) => void;
}) {
  const now = useRef(new Date());
  const [range, setRange] = useState<DateTimeRange>(() =>
    lastDays(now.current, 7)
  );
  const [phase, setPhase] = useState<'form' | 'confirm' | 'running'>('form');
  const [acknowledged, setAcknowledged] = useState(false);
  const [result, setResult] = useState<PurgeDuplicatesResult | null>(null);

  const fromIso = range.start.toISOString();
  const toIso = range.end.toISOString();
  const span = formatDuration(range.end.getTime() - range.start.getTime());

  const rangeError = useMemo(() => {
    if (range.start >= range.end)
      return 'The start of the range must be before the end.';
    if (range.end > now.current)
      return "The end of the range can't be in the future.";
    return '';
  }, [range]);

  const run = async () => {
    setPhase('running');
    try {
      const r = await adminApi.purgeDuplicates({
        fromDate: fromIso,
        toDate: toIso,
      });
      setResult(r);
      onPurged(r);
    } catch {
      notify.error("Couldn't purge duplicate logs. Nothing was changed.", {
        reportable: false,
      });
      setAcknowledged(false);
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
        <div className="pd-done" role="status">
          <span className="pd-done-icon" aria-hidden="true">
            <ShieldCheck />
          </span>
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
      ) : phase === 'running' ? (
        <p className="pd-running" role="status">
          <Loader2 className="spin" aria-hidden="true" /> Purging duplicates…
        </p>
      ) : phase === 'confirm' ? (
        <div className="pd">
          <div className="pd-banner pd-banner--danger" role="note">
            <AlertTriangle aria-hidden="true" />
            <p>{BANNER}</p>
          </div>

          <dl className="pd-summary">
            <div>
              <dt>From</dt>
              <dd>{dateTime(fromIso)}</dd>
            </div>
            <div>
              <dt>To</dt>
              <dd>{dateTime(toIso)}</dd>
            </div>
            <div>
              <dt>Span</dt>
              <dd>{span}</dd>
            </div>
          </dl>

          <label className="pd-ack">
            <input
              type="checkbox"
              data-autofocus
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
            />
            <span>
              I understand this permanently removes duplicate records in this
              range and can't be undone.
            </span>
          </label>

          <div className="ad-modal-foot">
            <button
              type="button"
              className="ad-btn ghost"
              onClick={() => {
                setAcknowledged(false);
                setPhase('form');
              }}
            >
              Back
            </button>
            <button
              type="button"
              className="ad-btn danger"
              disabled={!acknowledged}
              onClick={() => void run()}
            >
              <AlertTriangle aria-hidden="true" /> Purge duplicates
            </button>
          </div>
        </div>
      ) : (
        <div className="pd">
          <div className="pd-banner" role="note">
            <AlertTriangle aria-hidden="true" />
            <p>{BANNER}</p>
          </div>

          <DateTimeRangePicker
            value={range}
            onChange={setRange}
            max={now.current}
          />

          {rangeError ? (
            <p className="pd-error" role="alert">
              {rangeError}
            </p>
          ) : null}

          <div className="ad-modal-foot">
            <button type="button" className="ad-btn ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="ad-btn danger"
              disabled={!!rangeError}
              onClick={() => setPhase('confirm')}
            >
              Review purge
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
