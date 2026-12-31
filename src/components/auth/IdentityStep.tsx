import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  ShieldAlert,
  User,
} from 'lucide-react';
import Captcha from './Captcha';
import { TextField } from './fields';
import { errMsg, focusFirstInvalid } from './fieldUtils';
import { usePwnedPassword } from '../../hooks/usePwnedPassword';
import {
  HIBP_VALIDATION_REQUIRES_KEY,
  secureLocalStorageGet,
} from '../../services/apiClient';
import { draftStore, onboardingApi } from '../../services/onboardingApi';
import {
  isEmail,
  normalizeEmail,
  passwordChecks,
} from '../../services/validation';
import type { DraftSnapshot } from '../../types/onboarding';

type Props = {
  onCreated: (draft: DraftSnapshot) => Promise<void>;
  onResume: (email: string) => Promise<void>;
};

export default function IdentityStep({ onCreated, onResume }: Props) {
  const [f, setF] = useState({
    fullName: '',
    email: '',
    password: '',
    confirm: '',
    consent: false,
  });
  const [show, setShow] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [cValue, setCValue] = useState('');
  const [cValid, setCValid] = useState(false);
  const [cToken, setCToken] = useState('');
  const [cReset, setCReset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [hibpEnabled, setHibpEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const hintId = useId();
  const breachId = useId();
  const pwned = usePwnedPassword(f.password, hibpEnabled);

  useEffect(() => {
    let live = true;
    void secureLocalStorageGet(HIBP_VALIDATION_REQUIRES_KEY)
      .then((value) => {
        if (live) setHibpEnabled(value === 'true');
      })
      .catch(() => {
        if (live) setHibpEnabled(false);
      });
    return () => {
      live = false;
    };
  }, []);

  const onCaptcha = useCallback((valid: boolean, token?: string) => {
    setCValid(valid);
    setCToken(valid ? (token ?? '') : '');
  }, []);

  const checks = passwordChecks(f.password);
  const score = checks.filter((c) => c.ok).length;
  const missing = checks.filter((c) => !c.ok).map((c) => c.label);
  const matches = f.confirm !== '' && f.confirm === f.password;
  const errors = {
    fullName: f.fullName.trim().length < 2 ? 'Enter your full name.' : '',
    email: !isEmail(f.email) ? 'Enter a valid email address.' : '',
    confirm: !f.confirm
      ? 'Confirm your password.'
      : !matches
        ? "Passwords don't match."
        : '',
    consent: f.consent ? '' : 'Confirm to continue.',
  };
  const shown = (k: keyof typeof errors) => (touched[k] ? errors[k] : '');
  const pwBad = touched.password && missing.length > 0;
  const set =
    (k: 'fullName' | 'email' | 'password' | 'confirm') =>
    (e: ChangeEvent<HTMLInputElement>) =>
      setF((o) => ({ ...o, [k]: e.target.value }));
  const blur = (k: string) => () => setTouched((t) => ({ ...t, [k]: true }));

  const resume = async () => {
    setTouched((t) => ({ ...t, email: true }));
    setError(null);
    if (errors.email) return focusFirstInvalid(formRef.current);
    try {
      await onResume(normalizeEmail(f.email));
    } catch (err) {
      setError(errMsg(err));
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched({
      fullName: true,
      email: true,
      password: true,
      confirm: true,
      consent: true,
    });
    setError(null);
    if (Object.values(errors).some(Boolean) || missing.length || !cValid) {
      focusFirstInvalid(formRef.current);
      return;
    }
    setBusy(true);
    try {
      const draft = await onboardingApi.startRegistration({
        fullName: f.fullName.trim(),
        email: normalizeEmail(f.email),
        password: f.password,
        captchaToken: cToken,
      });
      await draftStore.write(draft.draftId);
      await onCreated(draft);
    } catch (err) {
      setError(errMsg(err));
      setCReset((n) => n + 1);
      setBusy(false);
    }
  };

  const b = pwned.result;
  return (
    <form ref={formRef} onSubmit={submit} noValidate>
      <TextField
        icon={User}
        label="Full name"
        value={f.fullName}
        onChange={set('fullName')}
        onBlur={blur('fullName')}
        error={shown('fullName')}
        autoComplete="name"
        required
      />
      <TextField
        icon={Mail}
        label="Work email address"
        type="email"
        hint="We’ll send communications & updates to this email."
        value={f.email}
        onChange={set('email')}
        onBlur={blur('email')}
        error={shown('email')}
        autoComplete="false"
        required
      />

      <TextField
        icon={LockKeyhole}
        label="Create a password"
        type={show ? 'text' : 'password'}
        value={f.password}
        onChange={set('password')}
        onBlur={() => {
          blur('password')();
          void pwned.checkNow();
        }}
        autoComplete="new-password"
        aria-invalid={!!pwBad}
        aria-describedby={`${hintId} ${breachId}`}
        required
        trailing={
          <button
            className="icon-button"
            type="button"
            aria-label={show ? 'Hide passwords' : 'Show passwords'}
            aria-pressed={show}
            onClick={() => setShow(!show)}
          >
            {show ? <Eye /> : <EyeOff />}
          </button>
        }
      />
      <div className="pw-meter" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={i <= score ? `on s${score}` : ''} />
        ))}
      </div>
      <p
        className={`wiz-helper${pwBad ? ' is-bad' : ''}`}
        id={hintId}
        aria-live="polite"
      >
        {!f.password
          ? 'Use at least 10 characters with upper and lower case letters, a number and a symbol.'
          : missing.length
            ? `Still needed: ${missing.join(', ')}.`
            : 'Meets the password requirements.'}
      </p>

      {/* Advisory only: never blocks the Continue button. */}
      <div id={breachId} aria-live="polite">
        {b.status === 'checking' && (
          <p className="wiz-helper">
            Checking whether this password appeared in a data breach…
          </p>
        )}
        {b.status === 'found' && (
          <p className="wiz-alert" role="status">
            <ShieldAlert size={12} aria-hidden="true" />
            <span>
              This password has been seen {b.count.toLocaleString('en-US')}{' '}
              times before in data breaches! we recommend choosing a strong
              password.
            </span>
          </p>
        )}
        {b.status === 'clean' && (
          <p className="wiz-helper is-ok">
            This password was not found in known data breaches.
          </p>
        )}
      </div>

      <TextField
        icon={LockKeyhole}
        label="Confirm password"
        type={show ? 'text' : 'password'}
        value={f.confirm}
        onChange={set('confirm')}
        onBlur={blur('confirm')}
        error={shown('confirm')}
        autoComplete="new-password"
        required
      />
      {matches && (
        <p className="wiz-helper is-ok" role="status">
          Passwords match.
        </p>
      )}

      <label className="remember wiz-consent">
        <input
          type="checkbox"
          checked={f.consent}
          onChange={(e) => setF((o) => ({ ...o, consent: e.target.checked }))}
          onBlur={blur('consent')}
          aria-invalid={!!shown('consent')}
        />
        <span>
          I am authorized to register on behalf of my company and agree to the
          Terms of Use and Privacy Policy.
        </span>
      </label>
      {shown('consent') && (
        <p className="field-error" role="alert">
          {errors.consent}
        </p>
      )}

      <Captcha
        value={cValue}
        onChange={setCValue}
        onValidChange={onCaptcha}
        resetKey={cReset}
      />

      {error && (
        <p className="form-message is-error" role="alert">
          {error}
        </p>
      )}

      <button
        className="primary-button"
        type="submit"
        disabled={!cValid || busy}
      >
        {busy ? 'Creating account…' : 'Continue'}
      </button>
      <button
        className="text-link wiz-link wiz-center"
        type="button"
        onClick={() => void resume()}
      >
        Already started? Continue where you left off
      </button>
    </form>
  );
}
