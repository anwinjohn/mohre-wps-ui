import { useCallback, useEffect, useId, useState } from 'react';
import { RefreshCw, ShieldAlert, CheckCircle2 } from 'lucide-react';

const CAPTCHA_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CAPTCHA_LENGTH = 5;

function randomInts(n: number, max: number) {
  const buf = new Uint32Array(n);
  (globalThis.crypto || window.crypto).getRandomValues(buf);
  return Array.from(buf, (v) => v % max);
}

function generateCaptcha() {
  const chars = randomInts(CAPTCHA_LENGTH, CAPTCHA_CHARS.length).map(
    (i) => CAPTCHA_CHARS[i]
  );
  const jitter = randomInts(CAPTCHA_LENGTH * 2 + 12, 1000).map((v) => v / 1000);
  return { code: chars.join(''), jitter };
}

type CaptchaImageProps = { code: string; jitter: number[] };

function CaptchaImage({ code, jitter }: CaptchaImageProps) {
  const w = 190,
    h = 58,
    step = w / (code.length + 1);
  return (
    <svg
      className="captcha-svg"
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label="CAPTCHA code image"
    >
      <rect width={w} height={h} fill="#eef9fa" />
      {[0, 1, 2, 3].map((i) => (
        <path
          key={i}
          fill="none"
          stroke="#18A7B5"
          strokeOpacity=".45"
          strokeWidth="1.6"
          d={`M0 ${8 + jitter[i] * 42} C ${50 + jitter[i + 4] * 30} ${
            jitter[i + 8] * h
          }, ${110 + jitter[i + 8] * 30} ${jitter[i + 4] * h}, ${w} ${
            8 + jitter[i + 8] * 42
          }`}
        />
      ))}
      {code.split('').map((ch, i) => {
        const r = (jitter[i + 12] - 0.5) * 34;
        const x = step * (i + 1),
          y = 38 + (jitter[i + 12 + code.length] - 0.5) * 10;
        return (
          <text
            key={i}
            x={x}
            y={y}
            textAnchor="middle"
            fontSize="30"
            fontWeight="800"
            fontFamily="Inter, Arial, sans-serif"
            fill={i % 2 ? '#264B56' : '#367588'}
            transform={`rotate(${r} ${x} ${y})`}
          >
            {ch}
          </text>
        );
      })}
    </svg>
  );
}

type CaptchaProps = {
  value: string;
  onChange: (v: string) => void;
  onValidChange: (valid: boolean) => void;
  resetKey?: number;
};

export default function Captcha({
  value,
  onChange,
  onValidChange,
  resetKey,
}: CaptchaProps) {
  const [captcha, setCaptcha] = useState(generateCaptcha);
  const inputId = useId();

  const refresh = useCallback(() => {
    setCaptcha(generateCaptcha());
    onChange('');
  }, [onChange]);

  useEffect(() => {
    if (resetKey) refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  const typed = value.trim();
  const valid = typed.toUpperCase() === captcha.code;
  const wrong = typed.length >= CAPTCHA_LENGTH && !valid;

  useEffect(() => {
    onValidChange(valid);
  }, [valid, onValidChange]);

  return (
    <div className="captcha" role="group" aria-labelledby={`${inputId}-label`}>
      <div className="captcha-label" id={`${inputId}-label`} />
      <div className="captcha-row">
        <div className="captcha-image">
          <CaptchaImage {...captcha} />
        </div>
        <button
          type="button"
          className="captcha-refresh"
          onClick={refresh}
          aria-label="Generate a new CAPTCHA code"
          title="New code"
        >
          <RefreshCw aria-hidden="true" />
        </button>
        <label
          className={`field captcha-field${valid ? ' is-valid' : ''}${
            wrong ? ' is-invalid' : ''
          }`}
          htmlFor={inputId}
        >
          <input
            id={inputId}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Enter code"
            maxLength={CAPTCHA_LENGTH}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck="false"
            aria-label="Enter the characters shown in the image"
            aria-invalid={wrong}
            aria-describedby={`${inputId}-msg`}
          />
          {valid && (
            <CheckCircle2 className="field-state ok" aria-hidden="true" />
          )}
          {wrong && (
            <ShieldAlert className="field-state bad" aria-hidden="true" />
          )}
        </label>
      </div>
      <p
        className={`captcha-msg${wrong ? ' bad' : ''}`}
        id={`${inputId}-msg`}
        role="status"
        aria-live="polite"
      >
        {wrong
          ? "Code doesn't match. Try again or generate a new code."
          : valid
            ? 'Verified.'
            : 'Type the characters above.'}
      </p>
    </div>
  );
}
