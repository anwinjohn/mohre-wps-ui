import React, {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import './chromatic-text-reveal.css';

export interface ChromaticTextRevealProps {
  /** Rotating words. */
  words: string[];
  /** Static text before the rotating word. */
  prefix?: string;
  /** Static text after the rotating word (slides smoothly as the word width changes). */
  suffix?: string;
  /** How long each word stays fully visible, in ms. */
  holdMs?: number;
  /** Wait until the component scrolls into view before starting. */
  startOnView?: boolean;
  /** Text read by screen readers instead of the animated words. Defaults to all words listed once. */
  srText?: string;
  className?: string;
  /** Extra class for the rotating word, e.g. to set its colour (also settable via --ctr-accent). */
  wordClassName?: string;
}

const IN_MS = 900; // reveal
const OUT_MS = 450; // exit

const reduceQuery = '(prefers-reduced-motion: reduce)';
function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(reduceQuery);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => window.matchMedia(reduceQuery).matches,
    () => false
  );
}

/**
 * Rotating word with a chromatic-aberration reveal: three colour-split copies sweep in,
 * converge, and resolve into the clean word. The slot width animates so the suffix glides.
 * Sized in `em`, so it inherits the surrounding font size.
 */
export function ChromaticTextReveal({
  words,
  prefix,
  suffix,
  holdMs = 2200,
  startOnView = true,
  srText,
  className,
  wordClassName,
}: ChromaticTextRevealProps) {
  const reduced = usePrefersReducedMotion();
  const root = useRef<HTMLSpanElement>(null);
  const measureRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const [widths, setWidths] = useState<number[]>([]);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<'in' | 'out'>('in');
  const [started, setStarted] = useState(!startOnView);
  const key = words.join('|');

  // start when visible
  useEffect(() => {
    if (started || !root.current) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setStarted(true);
          io.disconnect();
        }
      },
      { threshold: 0.3 }
    );
    io.observe(root.current);
    return () => io.disconnect();
  }, [started]);

  // measure every word so the slot can animate between widths (re-measures when the web font loads)
  useLayoutEffect(() => {
    const measure = () =>
      setWidths(
        measureRefs.current.map((el) => el?.getBoundingClientRect().width ?? 0)
      );
    measure();
    const ro = new ResizeObserver(measure);
    measureRefs.current.forEach((el) => el && ro.observe(el));
    return () => ro.disconnect();
  }, [key]);

  // in -> (hold) -> out -> next word
  useEffect(() => {
    if (!started || reduced || words.length < 2) return;
    const t = window.setTimeout(
      () => {
        if (phase === 'in') setPhase('out');
        else {
          setIndex((i) => (i + 1) % words.length);
          setPhase('in');
        }
      },
      phase === 'in' ? IN_MS + holdMs : OUT_MS
    );
    return () => window.clearTimeout(t);
  }, [started, reduced, phase, index, holdMs, words.length]);

  const word = words[reduced ? 0 : index] ?? '';
  const state = reduced
    ? ''
    : !started
      ? 'is-pending'
      : phase === 'in'
        ? 'is-in'
        : 'is-out';
  const slotWidth = widths[reduced ? 0 : index];
  const sr =
    srText ??
    `${prefix ? `${prefix} ` : ''}${words.join(', ')}${suffix ? ` ${suffix}` : ''}`;

  return (
    <span ref={root} className={['ctr', className].filter(Boolean).join(' ')}>
      <span className="ctr-sr">{sr}</span>
      <span className="ctr-visual" aria-hidden="true">
        {prefix && <span className="ctr-prefix">{prefix}</span>}
        <span
          className="ctr-slot"
          style={slotWidth ? { width: slotWidth } : undefined}
        >
          <span key={`${index}-${word}`} className={`ctr-word ${state}`}>
            <span
              className={['ctr-base', wordClassName].filter(Boolean).join(' ')}
            >
              {word}
            </span>
            <span className="ctr-fringe r">{word}</span>
            <span className="ctr-fringe g">{word}</span>
            <span className="ctr-fringe b">{word}</span>
          </span>
        </span>
        {suffix && <span className="ctr-suffix">{suffix}</span>}
        {words.map((w, i) => (
          <span
            key={w + i}
            ref={(el) => {
              measureRefs.current[i] = el;
            }}
            className="ctr-measure"
          >
            {w}
          </span>
        ))}
      </span>
    </span>
  );
}

export default ChromaticTextReveal;
