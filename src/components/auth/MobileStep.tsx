import { useState, type FormEvent } from 'react';
import { Smartphone } from 'lucide-react';
import { TextField } from './fields';
import { errMsg } from './fieldUtils';
import { onboardingApi } from '../../services/onboardingApi';
import { formatPhone, normalizeUaeMobile } from '../../services/validation';
import type { DraftSnapshot } from '../../types/onboarding';

export default function MobileStep({
  draft,
  onSaved,
}: {
  draft: DraftSnapshot;
  onSaved: (d: DraftSnapshot) => Promise<void>;
}) {
  const [value, setValue] = useState(
    draft.phone ? formatPhone(draft.phone) : ''
  );
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState('');

  const invalid = touched && !normalizeUaeMobile(value);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setServerError('');
    const phone = normalizeUaeMobile(value);
    if (!phone) return;
    setBusy(true);
    try {
      await onSaved(
        await onboardingApi.savePhone({ draftId: draft.draftId, phone })
      );
    } catch (err) {
      setServerError(errMsg(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      <TextField
        icon={Smartphone}
        label="UAE mobile number"
        placeholder="05X XXX XXXX"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => setTouched(true)}
        error={
          invalid
            ? 'Enter a valid UAE mobile number, such as 050 123 4567 or +971 50 123 4567.'
            : ''
        }
        hint="UAE mobile numbers only. Landlines and international numbers are not accepted."
        required
      />
      {serverError && (
        <p className="form-message is-error" role="alert">
          {serverError}
        </p>
      )}
      <button className="primary-button" type="submit" disabled={busy}>
        {busy ? 'Sending code…' : 'Send code'}
      </button>
    </form>
  );
}
