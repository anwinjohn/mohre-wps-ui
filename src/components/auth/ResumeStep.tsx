import { useState, type FormEvent } from 'react';
import { Mail } from 'lucide-react';
import { TextField } from './fields';
import { errMsg } from './fieldUtils';
import { isEmail } from '../../services/validation';

type Props = {
  emailMasked?: string;
  onRequest: (email?: string) => Promise<void>;
  onStartOver?: () => void;
};

export default function ResumeStep({
  emailMasked,
  onRequest,
  onStartOver,
}: Props) {
  const [email, setEmail] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const invalid = !emailMasked && touched && !isEmail(email);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!emailMasked && !isEmail(email)) return;
    setBusy(true);
    setError('');
    try {
      await onRequest(emailMasked ? undefined : email.trim());
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      {emailMasked ? (
        <p className="wiz-helper wiz-lead">
          We'll send a code to <strong>{emailMasked}</strong>.
        </p>
      ) : (
        <TextField
          icon={Mail}
          label="Email you registered with"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onBlur={() => setTouched(true)}
          error={invalid ? 'Enter a valid email address.' : ''}
          required
        />
      )}
      {error && (
        <p className="form-message is-error" role="alert">
          {error}
        </p>
      )}
      <button className="primary-button" type="submit" disabled={busy}>
        {busy ? 'Sending code…' : 'Send code'}
      </button>
      {onStartOver && (
        <button
          className="text-link wiz-link wiz-center"
          type="button"
          onClick={onStartOver}
        >
          Start over and discard saved progress
        </button>
      )}
    </form>
  );
}
