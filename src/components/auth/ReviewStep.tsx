import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { errMsg } from './fieldUtils';
import { COMPANY_LABELS, formatPhone } from '../../services/validation';
import type { CompanyDetails, DraftSnapshot } from '../../types/onboarding';

type Props = {
  draft: DraftSnapshot;
  onEdit: () => void;
  onSubmit: () => Promise<void>;
};

export default function ReviewStep({ draft, onEdit, onSubmit }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await onSubmit();
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  };

  const verified = <span className="wiz-badge">Verified</span>;
  return (
    <div>
      <h2 className="wiz-legend">Your account</h2>
      <dl className="wiz-summary">
        <div>
          <dt>Name</dt>
          <dd>{draft.fullName}</dd>
        </div>
        <div>
          <dt>Email</dt>
          <dd>
            {draft.email} {verified}
          </dd>
        </div>
        <div>
          <dt>Mobile</dt>
          <dd>
            {draft.phone ? formatPhone(draft.phone) : '—'} {verified}
          </dd>
        </div>
      </dl>

      <div className="wiz-summary-head">
        <h2 className="wiz-legend">Company</h2>
        <button className="text-link wiz-link" type="button" onClick={onEdit}>
          Edit
        </button>
      </div>
      <dl className="wiz-summary">
        {(Object.keys(COMPANY_LABELS) as (keyof CompanyDetails)[]).map((k) => (
          <div key={k}>
            <dt>{COMPANY_LABELS[k]}</dt>
            <dd>{draft.company[k]?.trim() || '—'}</dd>
          </div>
        ))}
      </dl>

      {error && (
        <p className="form-message is-error" role="alert">
          {error}
        </p>
      )}
      <button
        className="primary-button"
        type="button"
        onClick={() => void submit()}
        disabled={busy}
      >
        {busy ? 'Submitting…' : 'Submit for verification'}
      </button>
      <p className="registration-note">
        <ShieldCheck size={17} aria-hidden="true" /> Registration is subject to
        establishment verification and authorization.
      </p>
    </div>
  );
}
