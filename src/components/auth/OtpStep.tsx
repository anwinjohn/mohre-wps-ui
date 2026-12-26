import { useEffect, useId, useState, type ReactNode } from 'react';
import type { IssuedChallenge } from '../../types/onboarding';
import OtpInput from './OtpInput';
import { errMsg } from './fieldUtils';

type Props = {
  challenge: IssuedChallenge | null;
  onVerify: (code: string) => Promise<void>;
  onResend: () => Promise<void>;
  footer?: ReactNode;
};

const LENGTH = 6;
const fmt = (s: number) =>
  `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export default function OtpStep({
  challenge,
  onVerify,
  onResend,
  footer,
}: Props) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [focusKey, setFocusKey] = useState(0);
  const [now, setNow] = useState(Date.now());
  const errId = useId();

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    setCode('');
    setError('');
    setFocusKey((k) => k + 1);
  }, [challenge]);

  const expiresIn = challenge
    ? Math.max(
        0,
        Math.ceil(
          (challenge.issuedAt + challenge.expiresInSec * 1000 - now) / 1000
        )
      )
    : 0;
  const left = challenge?.sendsRemaining ?? 0;
  const limitReached = !!challenge && left <= 0;
  const resendIn = challenge
    ? Math.max(
        0,
        Math.ceil(
          (challenge.issuedAt + challenge.resendInSec * 1000 - now) / 1000
        )
      )
    : 0;

  const verify = async (c: string) => {
    if (busy || c.length !== LENGTH) return;
    setBusy(true);
    setError('');
    try {
      await onVerify(c);
    } catch (e) {
      setError(errMsg(e));
      setCode('');
      setFocusKey((k) => k + 1);
      setBusy(false);
    }
  };

  const resend = async () => {
    setResending(true);
    setError('');
    try {
      await onResend();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setResending(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void verify(code);
      }}
      noValidate
    >
      <OtpInput
        value={code}
        onChange={setCode}
        onComplete={(v) => void verify(v)}
        disabled={busy || !challenge}
        invalid={!!error}
        describedBy={error ? errId : undefined}
        focusKey={focusKey}
      />
      {error && (
        <p className="field-error" id={errId} role="alert">
          {error}
        </p>
      )}
      <p
        className={`wiz-helper${limitReached && expiresIn === 0 ? ' is-bad' : ''}`}
        role="status"
      >
        {!challenge
          ? 'Request a new code to continue.'
          : [
              expiresIn > 0
                ? `Code expires in ${fmt(expiresIn)}.`
                : 'This code has expired.',
              limitReached
                ? `You've used all ${challenge.maxSends} codes. Try again in an hour or contact support.`
                : `${left} ${left === 1 ? 'resend' : 'resends'} left.`,
            ].join(' ')}
      </p>
      <button
        className="primary-button"
        type="submit"
        disabled={code.length !== LENGTH || busy || !challenge}
      >
        {busy ? 'Verifying…' : 'Verify'}
      </button>
      <div className="wiz-secondary">
        <button
          className="text-link wiz-link"
          type="button"
          onClick={() => void resend()}
          disabled={resendIn > 0 || limitReached || resending || busy}
        >
          {resending
            ? 'Sending…'
            : limitReached
              ? 'No resends left'
              : resendIn > 0
                ? `Resend code in ${fmt(resendIn)}`
                : 'Resend code'}
        </button>
        {footer}
      </div>
    </form>
  );
}
