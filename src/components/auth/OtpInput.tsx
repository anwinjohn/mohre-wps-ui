import {
  useEffect,
  useRef,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';

type Props = {
  length?: number;
  value: string;
  onChange: (v: string) => void;
  onComplete?: (v: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  /** Bump to move focus back into the boxes (e.g. after a failed attempt). */
  focusKey?: number;
};

export default function OtpInput({
  length = 6,
  value,
  onChange,
  onComplete,
  disabled,
  invalid,
  describedBy,
  focusKey = 0,
}: Props) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const focusAt = (i: number) =>
    refs.current[Math.max(0, Math.min(length - 1, i))]?.focus();

  useEffect(() => {
    focusAt(value.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey]);

  const commit = (next: string, focusIndex: number) => {
    const v = next.replace(/\D/g, '').slice(0, length);
    onChange(v);
    focusAt(focusIndex);
    if (v.length === length) onComplete?.(v);
  };

  const onInput = (i: number, raw: string) => {
    const digits = raw.replace(/\D/g, '');
    if (!digits) return commit(value.slice(0, i) + value.slice(i + 1), i);
    commit(value.slice(0, i) + digits + value.slice(i + 1), i + digits.length);
  };

  const onKeyDown = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !value[i] && i > 0) {
      e.preventDefault();
      commit(value.slice(0, i - 1), i - 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      focusAt(i - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      focusAt(i + 1);
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData
      .getData('text')
      .replace(/\D/g, '')
      .slice(0, length);
    if (pasted) commit(pasted, pasted.length);
  };

  return (
    <div className="otp-row" role="group" aria-label="One-time code">
      {Array.from({ length }, (_, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          className={`otp-box${invalid ? ' is-invalid' : ''}`}
          value={value[i] ?? ''}
          onChange={(e) => onInput(i, e.target.value)}
          onKeyDown={(e) => onKeyDown(i, e)}
          onPaste={onPaste}
          onFocus={() => {
            if (i > value.length) focusAt(value.length);
          }}
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={`Digit ${i + 1} of ${length}`}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          disabled={disabled}
        />
      ))}
    </div>
  );
}
