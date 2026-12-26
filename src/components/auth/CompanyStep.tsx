import { useRef, useState, type FormEvent } from 'react';
import {
  BadgeCheck,
  Building2,
  FileText,
  Map,
  UserCog,
  type LucideIcon,
} from 'lucide-react';
import { SelectField, TextField } from './fields';
import { errMsg, focusFirstInvalid } from './fieldUtils';
import { onboardingApi } from '../../services/onboardingApi';
import {
  COMPANY_LABELS,
  EMIRATES,
  SIGNATORY_ROLES,
  validateCompany,
} from '../../services/validation';
import type { CompanyDetails, DraftSnapshot } from '../../types/onboarding';

type Def = {
  key: keyof CompanyDetails;
  icon: LucideIcon;
  options?: readonly string[];
  autoComplete?: string;
  maxLength?: number;
};

const GROUPS: { legend: string; fields: Def[] }[] = [
  {
    legend: 'Company',
    fields: [
      { key: 'legalName', icon: Building2, autoComplete: 'organization' },
      { key: 'emirate', icon: Map, options: EMIRATES },
      { key: 'tradeLicenseNo', icon: FileText },
      { key: 'mohreEstablishmentId', icon: BadgeCheck, maxLength: 50 },
    ],
  },
  {
    legend: 'Authorized signatory',
    fields: [{ key: 'signatoryRole', icon: UserCog, options: SIGNATORY_ROLES }],
  },
];

const blank: CompanyDetails = {
  legalName: '',
  tradeLicenseNo: '',
  emirate: '',
  mohreEstablishmentId: '',
  signatoryRole: '',
};

type Save = 'idle' | 'saving' | 'saved' | 'error';
const SAVE_TEXT: Record<Save, string> = {
  idle: 'Your progress is saved as you go.',
  saving: 'Saving…',
  saved: 'Progress saved.',
  error: "Couldn't save just now. We'll try again when you continue.",
};

export default function CompanyStep({
  draft,
  onSaved,
}: {
  draft: DraftSnapshot;
  onSaved: (d: DraftSnapshot) => Promise<void>;
}) {
  const [values, setValues] = useState<CompanyDetails>({
    ...blank,
    ...draft.company,
  });
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [attempted, setAttempted] = useState(false);
  const [save, setSave] = useState<Save>('idle');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lastSaved = useRef(JSON.stringify({ ...blank, ...draft.company }));
  const formRef = useRef<HTMLFormElement>(null);
  const errors = validateCompany(values);

  const autosave = async () => {
    const snap = JSON.stringify(values);
    if (snap === lastSaved.current) return;
    setSave('saving');
    try {
      await onboardingApi.saveCompany({
        draftId: draft.draftId,
        company: values,
      });
      lastSaved.current = snap;
      setSave('saved');
    } catch {
      setSave('error');
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    setError('');
    if (Object.keys(errors).length) return focusFirstInvalid(formRef.current);
    setBusy(true);
    try {
      await onSaved(
        await onboardingApi.saveCompany({
          draftId: draft.draftId,
          company: values,
        })
      );
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  };

  return (
    <form
      ref={formRef}
      onSubmit={submit}
      noValidate
      onBlur={(e) => {
        const name = (e.target as HTMLElement).getAttribute('name');
        if (name) setTouched((t) => ({ ...t, [name]: true }));
        void autosave();
      }}
    >
      {GROUPS.map((g) => (
        <fieldset className="wiz-fieldset" key={g.legend}>
          <legend className="wiz-legend">{g.legend}</legend>
          {g.fields.map(({ key, icon, options, autoComplete, maxLength }) => {
            const label = COMPANY_LABELS[key];
            const error = touched[key] || attempted ? errors[key] : undefined;
            const common = {
              icon,
              label,
              error,
              name: key,
              value: values[key],
              onChange: (
                e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
              ) => setValues((v) => ({ ...v, [key]: e.target.value })),
            };
            return options ? (
              <SelectField key={key} {...common} options={options} />
            ) : (
              <TextField
                key={key}
                {...common}
                autoComplete={autoComplete}
                maxLength={maxLength}
              />
            );
          })}
        </fieldset>
      ))}
      <p className="wiz-helper wiz-save" role="status">
        {SAVE_TEXT[save]}
      </p>
      {error && (
        <p className="form-message is-error" role="alert">
          {error}
        </p>
      )}
      <button className="primary-button" type="submit" disabled={busy}>
        {busy ? 'Saving…' : 'Review details'}
      </button>
    </form>
  );
}
