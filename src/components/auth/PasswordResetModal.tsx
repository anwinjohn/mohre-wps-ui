import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Mail, X } from 'lucide-react';
import Captcha from './Captcha';
import { TextField } from './fields';
import { ApiError } from '../../services/onboardingApi';
import { passwordResetApi } from '../../services/passwordResetApi';
import { isEmail, normalizeEmail } from '../../services/validation';
import '../../styles/PasswordResetModal.css';

type Props = { initialEmail?: string; onClose: () => void };

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export default function PasswordResetModal({
  initialEmail = '',
  onClose,
}: Props) {
  const [email, setEmail] = useState(initialEmail);
  const [touched, setTouched] = useState(false);
  const [cValue, setCValue] = useState('');
  const [cValid, setCValid] = useState(false);
  const [cToken, setCToken] = useState('');
  const [cReset, setCReset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const descId = useId();

  const onCaptcha = useCallback((valid: boolean, token?: string) => {
    setCValid(valid);
    setCToken(valid ? (token ?? '') : '');
  }, []);

  // Open: remember the opener, lock page scroll, focus the first field. Close: undo all three.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.querySelector<HTMLElement>('input')?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      opener?.focus?.();
    };
  }, []);

  // Move focus to the confirmation heading so screen readers announce it.
  useEffect(() => {
    if (sentTo) titleRef.current?.focus();
  }, [sentTo]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = Array.from(
      dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []
    );
    if (!items.length) return;
    const first = items[0],
      last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const invalid = touched && !isEmail(email);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setError('');
    if (!isEmail(email) || !cValid) return;
    setBusy(true);
    try {
      await passwordResetApi.requestReset({
        email: normalizeEmail(email),
        captchaToken: cToken,
      });
      setSentTo(normalizeEmail(email));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "We couldn't send the request. Check your connection and try again."
      );
      setCReset((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };

  const tryAnother = () => {
    setSentTo(null);
    setCReset((n) => n + 1);
    setTimeout(
      () => dialogRef.current?.querySelector<HTMLElement>('input')?.focus(),
      0
    );
  };

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        onKeyDown={onKeyDown}
      >
        <button
          className="icon-button modal-close"
          type="button"
          aria-label="Close"
          onClick={onClose}
        >
          <X />
        </button>

        {sentTo ? (
          <div className="modal-done">
            <CheckCircle2 className="modal-done-icon" aria-hidden="true" />
            <h2
              className="auth-heading"
              id={titleId}
              tabIndex={-1}
              ref={titleRef}
            >
              Check your email
            </h2>
            <p className="intro" id={descId} role="status">
              If an account exists for <strong>{sentTo}</strong>, we've sent a
              link to reset your password. Open the email and follow the link to
              choose a new password.
            </p>
            <p className="wiz-helper modal-note">
              Can't find it? Check your spam folder, or try again in a few
              minutes.
            </p>
            <button className="primary-button" type="button" onClick={onClose}>
              Back to login
            </button>
            <button
              className="text-link wiz-link wiz-center"
              type="button"
              onClick={tryAnother}
            >
              Use a different email
            </button>
          </div>
        ) : (
          <>
            <h2 className="auth-heading" id={titleId}>
              Reset your password
            </h2>
            <p className="intro" id={descId}>
              Enter the email address you use to log in and we'll send you a
              link to reset your password.
            </p>
            <form onSubmit={submit} noValidate>
              <TextField
                icon={Mail}
                label="Registered email address"
                placeholder="admin@company.com"
                type="email"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={() => setTouched(true)}
                error={invalid ? 'Enter a valid email address.' : ''}
                required
              />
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
                {busy ? 'Sending…' : 'Send reset link'}
              </button>
              <button
                className="text-link wiz-link wiz-center"
                type="button"
                onClick={onClose}
              >
                Back to login
              </button>
            </form>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
