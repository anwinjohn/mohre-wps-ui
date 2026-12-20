import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import '../../styles/dateTimeRangePicker.css';

export interface DateTimeRange {
  start: Date;
  end: Date;
}

interface DateTimeRangePickerProps {
  value: DateTimeRange;
  onChange: (range: DateTimeRange) => void;
  /** Latest selectable moment, usually "now". Later days are disabled. */
  max: Date;
  disabled?: boolean;
  /** BCP 47 tag; defaults to the browser locale. */
  locale?: string;
}

/* ---------------- date helpers ---------------- */

const HOUR = 3_600_000;
const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');

const startOfDay = (d: Date) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate());
const endOfDay = (d: Date) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
const addDays = (d: Date, n: number) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const monthOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const addMonths = (d: Date, n: number) =>
  new Date(d.getFullYear(), d.getMonth() + n, 1);
const monthIdx = (d: Date) => d.getFullYear() * 12 + d.getMonth();
const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();
const dayKey = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** "6d 23h", "45m" — at most two units. */
export function formatDuration(ms: number): string {
  if (ms <= 0) return '—';
  const d = Math.floor(ms / DAY);
  const h = Math.floor((ms % DAY) / HOUR);
  const m = Math.floor((ms % HOUR) / 60_000);
  const parts = [d && `${d}d`, h && `${h}h`, m && `${m}m`].filter(Boolean);
  return parts.slice(0, 2).join(' ') || '<1m';
}

export const lastDays = (max: Date, n: number): DateTimeRange => ({
  start: new Date(max.getTime() - n * DAY),
  end: new Date(max),
});

/* ---------------- presets ---------------- */

interface Preset {
  id: string;
  label: string;
  range: (max: Date) => DateTimeRange;
}

const PRESETS: Preset[] = [
  { id: '24h', label: 'Last 24 hours', range: (m) => lastDays(m, 1) },
  { id: '7d', label: 'Last 7 days', range: (m) => lastDays(m, 7) },
  { id: '30d', label: 'Last 30 days', range: (m) => lastDays(m, 30) },
  {
    id: 'month',
    label: 'This month',
    range: (m) => ({
      start: new Date(m.getFullYear(), m.getMonth(), 1),
      end: new Date(m),
    }),
  },
];

const nearlyEqual = (a: Date, b: Date) =>
  Math.abs(a.getTime() - b.getTime()) < 60_000;

/* ---------------- component ---------------- */

export function DateTimeRangePicker({
  value,
  onChange,
  max,
  disabled,
  locale,
}: DateTimeRangePickerProps) {
  const { start, end } = value;
  const maxDay = useMemo(() => startOfDay(max), [max]);

  const rootRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<string | null>(null);

  const [cols, setCols] = useState<1 | 2>(2);
  const [view, setView] = useState(() => addMonths(monthOf(end), -1));
  const [anchor, setAnchor] = useState<Date | null>(null);
  const [hover, setHover] = useState<Date | null>(null);
  const [focusDay, setFocusDay] = useState(() => startOfDay(end));
  const [preset, setPreset] = useState<string | null>(
    () =>
      PRESETS.find((p) => {
        const r = p.range(max);
        return nearlyEqual(r.start, start) && nearlyEqual(r.end, end);
      })?.id ?? null
  );

  const fmt = useMemo(
    () => ({
      day: new Intl.DateTimeFormat(locale, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
      month: new Intl.DateTimeFormat(locale, {
        month: 'long',
        year: 'numeric',
      }),
      full: new Intl.DateTimeFormat(locale, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
      weekday: new Intl.DateTimeFormat(locale, { weekday: 'short' }),
    }),
    [locale]
  );

  // Two months when there is room, one on narrow containers (phones).
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) =>
      setCols(entry.contentRect.width >= 560 ? 2 : 1)
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setView(cols === 2 ? addMonths(monthOf(end), -1) : monthOf(end));
    // Only re-anchor the calendar when the column count changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cols]);

  // Move DOM focus after keyboard navigation re-renders the grid.
  useEffect(() => {
    const k = pendingFocus.current;
    if (!k) return;
    pendingFocus.current = null;
    rootRef.current?.querySelector<HTMLElement>(`[data-day="${k}"]`)?.focus();
  });

  const isVisible = (d: Date) =>
    monthIdx(d) >= monthIdx(view) && monthIdx(d) <= monthIdx(view) + cols - 1;
  const tabDay = isVisible(focusDay) ? focusDay : monthOf(view);
  const canNext = monthIdx(view) + cols - 1 < monthIdx(max);

  /* ----- committing changes ----- */

  const emit = (s: Date, e: Date) => {
    onChange({ start: s, end: e > max ? new Date(max) : e });
  };

  const pickDay = (day: Date) => {
    setPreset(null);
    setFocusDay(day);
    if (!anchor) {
      setAnchor(day);
      setHover(day);
      emit(startOfDay(day), endOfDay(day));
    } else {
      const [a, b] = day < anchor ? [day, anchor] : [anchor, day];
      setAnchor(null);
      setHover(null);
      emit(startOfDay(a), endOfDay(b));
    }
  };

  const applyPreset = (p: Preset) => {
    const r = p.range(max);
    setPreset(p.id);
    setAnchor(null);
    setHover(null);
    setFocusDay(startOfDay(r.end));
    setView(cols === 2 ? addMonths(monthOf(r.end), -1) : monthOf(r.end));
    onChange(r);
  };

  const setTime = (which: 'start' | 'end', time: string) => {
    if (!time) return;
    const [h, m] = time.split(':').map(Number);
    setPreset(null);
    if (which === 'start') {
      emit(
        new Date(start.getFullYear(), start.getMonth(), start.getDate(), h, m),
        end
      );
    } else {
      // "to 14:37" should include the whole of 14:37.
      emit(
        start,
        new Date(
          end.getFullYear(),
          end.getMonth(),
          end.getDate(),
          h,
          m,
          59,
          999
        )
      );
    }
  };

  /* ----- keyboard (roving tabindex across the day grid) ----- */

  const moveFocus = (next: Date) => {
    const n = next > maxDay ? maxDay : next;
    pendingFocus.current = dayKey(n);
    setFocusDay(n);
    const idx = monthIdx(n);
    if (idx < monthIdx(view)) setView(monthOf(n));
    else if (idx > monthIdx(view) + cols - 1)
      setView(addMonths(monthOf(n), -(cols - 1)));
    if (anchor) setHover(n);
  };

  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-day]');
    if (!el?.dataset.day) return;
    const cur = parseKey(el.dataset.day);
    const weekStart = addDays(cur, -((cur.getDay() + 6) % 7));
    let next: Date | null = null;
    switch (e.key) {
      case 'ArrowLeft':
        next = addDays(cur, -1);
        break;
      case 'ArrowRight':
        next = addDays(cur, 1);
        break;
      case 'ArrowUp':
        next = addDays(cur, -7);
        break;
      case 'ArrowDown':
        next = addDays(cur, 7);
        break;
      case 'Home':
        next = weekStart;
        break;
      case 'End':
        next = addDays(weekStart, 6);
        break;
      case 'PageUp':
        next = new Date(cur.getFullYear(), cur.getMonth() - 1, cur.getDate());
        break;
      case 'PageDown':
        next = new Date(cur.getFullYear(), cur.getMonth() + 1, cur.getDate());
        break;
      default:
        return;
    }
    e.preventDefault();
    moveFocus(next);
  };

  /* ----- range highlight (live preview while choosing the end date) ----- */

  const lo = anchor
    ? hover && hover < anchor
      ? hover
      : anchor
    : startOfDay(start);
  const hi = anchor
    ? hover && hover > anchor
      ? hover
      : anchor
    : startOfDay(end);

  const weekdays = useMemo(
    // 1 Jan 2024 is a Monday.
    () =>
      Array.from({ length: 7 }, (_, i) =>
        fmt.weekday.format(new Date(2024, 0, 1 + i))
      ),
    [fmt]
  );

  const renderMonth = (first: Date) => {
    const y = first.getFullYear();
    const m = first.getMonth();
    const count = new Date(y, m + 1, 0).getDate();
    const lead = (first.getDay() + 6) % 7; // Monday-first
    const cells: (Date | null)[] = [
      ...Array<null>(lead).fill(null),
      ...Array.from({ length: count }, (_, i) => new Date(y, m, i + 1)),
    ];
    while (cells.length % 7) cells.push(null);
    const rows = Array.from({ length: cells.length / 7 }, (_, r) =>
      cells.slice(r * 7, r * 7 + 7)
    );

    return (
      <table
        key={dayKey(first)}
        className="rp-grid"
        role="grid"
        aria-label={fmt.month.format(first)}
      >
        <caption className="rp-caption">{fmt.month.format(first)}</caption>
        <thead>
          <tr>
            {weekdays.map((w) => (
              <th key={w} scope="col" className="rp-wd">
                {w}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>
              {row.map((d, c) => {
                if (!d) return <td key={c} className="rp-td" />;
                const isStart = sameDay(d, lo);
                const isEnd = sameDay(d, hi);
                const inRange = d > lo && d < hi;
                const edge = isStart || isEnd;
                const bandClass = inRange
                  ? ' is-in'
                  : isStart && !isEnd
                    ? ' is-start'
                    : isEnd && !isStart
                      ? ' is-end'
                      : '';
                const label =
                  fmt.full.format(d) +
                  (isStart && isEnd
                    ? ', selected'
                    : isStart
                      ? ', range start'
                      : isEnd
                        ? ', range end'
                        : '');
                return (
                  <td key={c} className={`rp-td${bandClass}`}>
                    <button
                      type="button"
                      data-day={dayKey(d)}
                      tabIndex={sameDay(d, tabDay) ? 0 : -1}
                      disabled={disabled || d > maxDay}
                      className={`rp-day${edge ? ' is-edge' : ''}${sameDay(d, maxDay) ? ' is-today' : ''}`}
                      aria-label={label}
                      onClick={() => pickDay(d)}
                      onMouseEnter={() => anchor && setHover(d)}
                    >
                      {d.getDate()}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  const sameStartEnd = sameDay(start, end);

  return (
    <div className="rp" ref={rootRef}>
      <div className="rp-fields">
        <label className="rp-field">
          <span className="rp-field-label">From</span>
          <span className="rp-field-date">{fmt.day.format(start)}</span>
          <input
            type="time"
            className="rp-time"
            value={hhmm(start)}
            max={sameStartEnd ? hhmm(end) : undefined}
            disabled={disabled}
            onChange={(e) => setTime('start', e.target.value)}
          />
        </label>

        <div className="rp-between" aria-hidden="true">
          <ArrowRight />
          <span>{formatDuration(end.getTime() - start.getTime())}</span>
        </div>

        <label className="rp-field">
          <span className="rp-field-label">To</span>
          <span className="rp-field-date">{fmt.day.format(end)}</span>
          <input
            type="time"
            className="rp-time"
            value={hhmm(end)}
            min={sameStartEnd ? hhmm(start) : undefined}
            max={sameDay(end, max) ? hhmm(max) : undefined}
            disabled={disabled}
            onChange={(e) => setTime('end', e.target.value)}
          />
        </label>
      </div>

      <div className="rp-presets" role="group" aria-label="Quick ranges">
        {PRESETS.map((p, i) => (
          <button
            key={p.id}
            type="button"
            className={`rp-chip${preset === p.id ? ' is-on' : ''}`}
            aria-pressed={preset === p.id}
            disabled={disabled}
            data-autofocus={i === 1 ? true : undefined}
            onClick={() => applyPreset(p)}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="rp-cal" onMouseLeave={() => anchor && setHover(anchor)}>
        <div className="rp-nav">
          <button
            type="button"
            className="rp-nav-btn"
            aria-label="Previous month"
            disabled={disabled}
            onClick={() => setView((v) => addMonths(v, -1))}
          >
            <ChevronLeft aria-hidden="true" />
          </button>
          <button
            type="button"
            className="rp-nav-btn"
            aria-label="Next month"
            disabled={disabled || !canNext}
            onClick={() => setView((v) => addMonths(v, 1))}
          >
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
        <div className={`rp-months rp-months--${cols}`} onKeyDown={onGridKey}>
          {Array.from({ length: cols }, (_, i) =>
            renderMonth(addMonths(view, i))
          )}
        </div>
      </div>

      <p className="rp-hint" aria-live="polite">
        {anchor
          ? 'Now pick the last day of the range.'
          : 'Pick a first and last day, or choose a quick range.'}
      </p>
    </div>
  );
}
