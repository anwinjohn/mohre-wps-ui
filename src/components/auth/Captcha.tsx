import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { RefreshCw, ShieldAlert, CheckCircle2 } from 'lucide-react';
import { captchaApi } from '../../services/captchaApi';
import type { CaptchaChallenge } from '../../types/onboarding';

type CaptchaProps = {
  value: string;
  onChange: (v: string) => void;
  /** `token` is the single-use proof to send with the login / registration request. */
  onValidChange: (valid: boolean, token?: string) => void;
  resetKey?: number;
};

type State = 'loading' | 'idle' | 'checking' | 'valid' | 'wrong' | 'error';

const MESSAGES: Record<State, string> = {
  loading: 'Loading a new code…',
  idle: 'Type the characters above.',
  checking: 'Checking…',
  valid: 'Verified.',
  wrong: "Code doesn't match. Try again or generate a new code.",
  error: 'Could not load the code. Select refresh to try again.',
};

export default function Captcha({
  value,
  onChange,
  onValidChange,
  resetKey,
}: CaptchaProps) {
  const [challenge, setChallenge] = useState<CaptchaChallenge | null>(null);
  const [state, setState] = useState<State>('loading');
  const inputId = useId();
  const loadId = useRef(0);
  const verifyId = useRef(0);
  const cb = useRef({ onChange, onValidChange });
  cb.current = { onChange, onValidChange };

  const load = useCallback(async () => {
    const id = ++loadId.current;
    verifyId.current++;
    setState('loading');
    setChallenge(null);
    cb.current.onChange('');
    cb.current.onValidChange(false);
    try {
      const c = await captchaApi.generate();
      if (id !== loadId.current) return;
      setChallenge(c);
      setState('idle');
    } catch {
      if (id === loadId.current) setState('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, resetKey]);

  const handleChange = async (raw: string) => {
    cb.current.onChange(raw);
    const typed = raw.trim();
    const id = ++verifyId.current;
    if (!challenge || typed.length !== challenge.length) {
      if (state === 'valid' || state === 'wrong') setState('idle');
      cb.current.onValidChange(false);
      return;
    }
    setState('checking');
    try {
      const res = await captchaApi.verify(challenge.challengeId, typed);
      if (id !== verifyId.current) return;
      if (res.valid) {
        setState('valid');
        cb.current.onValidChange(true, res.token);
      } else if (res.expired) {
        void load();
      } else {
        setState('wrong');
        cb.current.onValidChange(false);
      }
    } catch {
      if (id === verifyId.current) setState('error');
    }
  };

  const wrong = state === 'wrong';
  const valid = state === 'valid';

  return (
    <div className="captcha" role="group" aria-label="Security check">
      <div className="captcha-label" />
      <div className="captcha-row">
        <div className="captcha-image">
          {challenge ? (
            <img
              className="captcha-svg"
              src={challenge.image}
              alt="CAPTCHA code image"
            />
          ) : (
            <div className="captcha-svg" aria-hidden="true" />
          )}
        </div>
        <button
          type="button"
          className="captcha-refresh"
          onClick={() => void load()}
          aria-label="Generate a new CAPTCHA code"
          title="New code"
        >
          <RefreshCw aria-hidden="true" />
        </button>
        <label
          className={`field captcha-field${valid ? ' is-valid' : ''}${wrong ? ' is-invalid' : ''}`}
          htmlFor={inputId}
        >
          <input
            id={inputId}
            value={value}
            onChange={(e) => void handleChange(e.target.value)}
            placeholder="Enter code"
            maxLength={challenge?.length ?? 5}
            disabled={!challenge}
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
        className={`captcha-msg${wrong || state === 'error' ? ' bad' : ''}`}
        id={`${inputId}-msg`}
        role="status"
        aria-live="polite"
      >
        {MESSAGES[state]}
      </p>
    </div>
  );
}
