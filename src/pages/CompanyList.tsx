import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Check,
  ChevronRight,
  Clock3,
  Copy,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Search,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { useSession } from '../context/useSession';
import { EmptyState, ErrorBanner } from '../components/layout/ui';
import {
  applyContactUpdate,
  listCompanies,
  maskContact,
  requestContactOtp,
  unregisterCompany,
  type Company,
  type ContactChannel,
} from '../services/companyListApi';
import { ApiError } from '../services/apiClient';
import { isEmail } from '../services/validation';
import '../styles/companyList.css';

/* ---------- Helpers ---------- */

type Tone = 'green' | 'amber' | 'red' | 'gray';

const normalized = (value?: string | null) =>
  (value ?? '').trim().toLowerCase();

const onboardingTone = (value: string): Tone => {
  const v = normalized(value);
  if (['approved', 'active', 'completed', 'done'].includes(v)) return 'green';
  if (['pending', 'in progress', 'inprocess', 'submitted'].includes(v))
    return 'amber';
  if (['rejected', 'failed', 'blocked'].includes(v)) return 'red';
  return 'gray';
};

const orgTone = (value: string): Tone => {
  const v = normalized(value);
  if (v === 'active') return 'green';
  if (v === 'suspended' || v === 'inactive') return 'red';
  return 'amber';
};

const displayName = (c: Company) =>
  c.tradeNameEn || c.tradeNameAr || 'Unnamed company';

const formatDate = (value?: string | null) => {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '—';
};

const clock = (s: number) => {
  const t = Math.max(s, 0);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

const messageOf = (err: unknown) =>
  err instanceof ApiError
    ? err.message
    : 'We couldn’t reach the service. Check your connection and try again.';

type Filter = 'all' | 'active' | 'pending' | 'attention';

const FILTERS: { id: Filter; label: string; test: (c: Company) => boolean }[] =
  [
    { id: 'all', label: 'All', test: () => true },
    {
      id: 'active',
      label: 'Active',
      test: (c) => orgTone(c.organizationStatus) === 'green',
    },
    {
      id: 'pending',
      label: 'Pending onboarding',
      test: (c) => onboardingTone(c.onboardingStatus) === 'amber',
    },
    {
      id: 'attention',
      label: 'Inactive or rejected',
      test: (c) =>
        orgTone(c.organizationStatus) === 'red' ||
        onboardingTone(c.onboardingStatus) === 'red',
    },
  ];

/* ---------- Shared UI ---------- */

function Ar({ children }: { children?: string | null }) {
  if (!children) return null;
  return (
    <span className="cl-ar" lang="ar" dir="rtl">
      {children}
    </span>
  );
}

function StatusBadge({
  label,
  value,
  tone,
}: {
  label: string;
  value?: string | null;
  tone: Tone;
}) {
  return (
    <span
      className={`cl-badge cl-badge--${tone}`}
      title={`${label}: ${value || 'Unknown'}`}
    >
      <span className="cl-dot" aria-hidden="true" />
      <span className="cl-badge-label">{label}</span>
      {value || 'Unknown'}
    </span>
  );
}

function Statuses({ company }: { company: Company }) {
  return (
    <>
      <StatusBadge
        label="MoHRE"
        value={company.organizationStatus}
        tone={orgTone(company.organizationStatus)}
      />
      <StatusBadge
        label="Onboarding"
        value={company.onboardingStatus}
        tone={onboardingTone(company.onboardingStatus)}
      />
    </>
  );
}

function CopyCode({ value }: { value?: string | null }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(t);
  }, [copied]);
  if (!value) return null;
  return (
    <button
      type="button"
      className="cl-code"
      aria-label={copied ? 'Copied' : `Copy organisation code ${value}`}
      onClick={(e) => {
        e.stopPropagation();
        void navigator.clipboard
          ?.writeText(value)
          .then(() => setCopied(true))
          .catch(() => {});
      }}
    >
      {value}
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
    </button>
  );
}

function Monogram({ company }: { company: Company }) {
  return (
    <span className="cl-avatar" aria-hidden="true">
      {displayName(company).trim().slice(0, 2).toUpperCase()}
    </span>
  );
}

function Line({
  icon,
  children,
}: {
  icon: ReactNode;
  children?: string | null;
}) {
  return (
    <span className="cl-line" title={children ?? undefined}>
      {icon}
      <span dir="auto">{children || '—'}</span>
    </span>
  );
}

function DetailField({
  en,
  ar,
  value,
  rtl,
}: {
  en: string;
  ar: string;
  value?: string | number | null;
  rtl?: boolean;
}) {
  return (
    <div className="cl-field-view">
      <dt>
        <span>{en}</span>
        <Ar>{ar}</Ar>
      </dt>
      <dd dir={rtl ? 'rtl' : 'auto'} lang={rtl ? 'ar' : undefined}>
        {value || '—'}
      </dd>
    </div>
  );
}

function Card({
  en,
  ar,
  children,
  highlight,
}: {
  en: string;
  ar: string;
  children: ReactNode;
  highlight?: boolean;
}) {
  return (
    <section
      className={`cl-panel${highlight ? ' cl-panel--highlight' : ''}`}
      aria-label={en}
    >
      <h3>
        <span>{en}</span>
        <Ar>{ar}</Ar>
      </h3>
      {children}
    </section>
  );
}

/* ---------- Contact editor ---------- */

function ContactEditor({
  company,
  channel,
  onVerified,
}: {
  company: Company;
  channel: ContactChannel;
  onVerified: (challenge: ContactOtpChallenge, newValue: string) => void;
}) {
  const current =
    channel === 'email' ? company.primaryEmail : company.primaryPhone;
  const [value, setValue] = useState(current);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const validate = (v: string): string => {
    const t = v.trim();
    if (!t)
      return channel === 'email'
        ? 'Enter the new email address.'
        : 'Enter the new mobile number.';
    if (channel === 'email' && !isEmail(t))
      return 'Enter a valid email address.';
    if (channel === 'phone' && !/^5\d{8}$/.test(t.replace(/\D/g, '').slice(-9)))
      return 'Enter a valid UAE mobile number, e.g. 52 123 4567.';
    return '';
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validate(value);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const challenge = await requestContactOtp({
        company,
        channel,
        newValue:
          channel === 'phone' ? value.replace(/\D/g, '').slice(-9) : value,
      });
      onVerified(challenge, value);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="cl-panel" onSubmit={submit} noValidate>
      <label className="cl-field">
        <span className="cl-field-label">
          {channel === 'email' ? 'New email address' : 'New mobile number'}
        </span>
        <input
          className="cl-input"
          type={channel === 'email' ? 'email' : 'tel'}
          dir={channel === 'phone' ? 'ltr' : undefined}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError('');
          }}
          placeholder={channel === 'email' ? 'name@company.ae' : '52 123 4567'}
          autoFocus
        />
        {error ? (
          <span className="cl-field-error" role="alert">
            {error}
          </span>
        ) : null}
      </label>
      <button type="submit" className="cl-btn cl-btn--primary" disabled={busy}>
        {busy ? (
          <Loader2 className="cl-spin" aria-hidden="true" />
        ) : (
          <ShieldCheck aria-hidden="true" />
        )}
        Send verification code
      </button>
    </form>
  );
}

/* ---------- OTP step ---------- */

function OtpStep({
  challenge,
  channel,
  newValue,
  company,
  onDone,
}: {
  challenge: ContactOtpChallenge;
  channel: ContactChannel;
  newValue: string;
  company: Company;
  onDone: () => void;
}) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(challenge.expiresInSec);
  const [resendIn, setResendIn] = useState(challenge.resendInSec);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const timerActive = secondsLeft > 0;
  useEffect(() => {
    if (!timerActive) return;
    const t = window.setInterval(() => setSecondsLeft((s) => s - 1), 1000);
    return () => window.clearInterval(t);
  }, [timerActive]);

  const resendActive = resendIn > 0;
  useEffect(() => {
    if (!resendActive) return;
    const t = window.setInterval(() => setResendIn((s) => s - 1), 1000);
    return () => window.clearInterval(t);
  }, [resendActive]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,8}$/.test(code)) {
      setError('Enter the code you received.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await applyContactUpdate({
        company,
        channel,
        newValue,
        code,
        requestId: challenge.requestId,
      });
      onDone();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  };

  // Six boxes by default; grows if the service issues longer codes (up to 8).
  const boxes = Array.from(
    { length: Math.max(6, code.length) },
    (_, i) => code[i] ?? ''
  );

  return (
    <form className="cl-panel" onSubmit={submit} noValidate>
      <p className="cl-otp-lead">
        We sent a code to{' '}
        <strong dir="ltr">{maskContact(newValue, channel)}</strong>.
        {challenge.devOtp ? (
          <span className="cl-otp-dev"> Dev code: {challenge.devOtp}</span>
        ) : null}
      </p>
      <label className="cl-field">
        <span className="cl-field-label">Verification code</span>
        <span className={`cl-otp${error ? ' cl-otp--error' : ''}`} dir="ltr">
          {boxes.map((digit, i) => (
            <span
              key={i}
              className={`cl-otp-box${i === code.length ? ' is-next' : ''}`}
              aria-hidden="true"
            >
              {digit}
            </span>
          ))}
          <input
            ref={inputRef}
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => {
              setCode(e.target.value.replace(/\D/g, '').slice(0, 8));
              setError('');
            }}
          />
        </span>
        {error ? (
          <span className="cl-field-error" role="alert">
            {error}
          </span>
        ) : null}
      </label>
      <div className="cl-otp-meta">
        <span className="cl-otp-timer">
          <Clock3 aria-hidden="true" />
          {timerActive ? `Expires in ${clock(secondsLeft)}` : 'Code expired'}
        </span>
        {resendIn > 0 ? (
          <span>Resend available in {clock(resendIn)}</span>
        ) : (
          <button
            type="button"
            className="cl-link"
            onClick={() => {
              setResendIn(challenge.resendInSec);
              void requestContactOtp({ company, channel, newValue }).catch(() =>
                setError('Could not resend the code.')
              );
            }}
          >
            Resend code
          </button>
        )}
      </div>
      <button type="submit" className="cl-btn cl-btn--primary" disabled={busy}>
        {busy ? (
          <Loader2 className="cl-spin" aria-hidden="true" />
        ) : (
          <Check aria-hidden="true" />
        )}
        Verify and update
      </button>
    </form>
  );
}

/* ---------- Un-register ---------- */

function UnregisterStep({
  company,
  onDone,
}: {
  company: Company;
  onDone: (referenceId: string) => void;
}) {
  const [confirmText, setConfirmText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const expected = (
    company.tradeNameEn ||
    company.tradeNameAr ||
    company.organizationCode ||
    ''
  ).trim();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expected || confirmText.trim() !== expected) {
      setError('Type the company name exactly to confirm.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { referenceId } = await unregisterCompany(company);
      onDone(referenceId);
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  };

  return (
    <form className="cl-panel cl-panel--danger" onSubmit={submit} noValidate>
      <div className="cl-warn">
        <AlertCircle aria-hidden="true" />
        <p>
          Un-registering removes <strong>{displayName(company)}</strong> from
          MOHRE and your managed companies. This cannot be undone.
        </p>
      </div>
      <label className="cl-field">
        <span className="cl-field-label">
          Type <strong>{expected}</strong> to confirm
        </span>
        <input
          className="cl-input"
          value={confirmText}
          onChange={(e) => {
            setConfirmText(e.target.value);
            setError('');
          }}
          autoComplete="off"
        />
        {error ? (
          <span className="cl-field-error" role="alert">
            {error}
          </span>
        ) : null}
      </label>
      <button type="submit" className="cl-btn cl-btn--danger" disabled={busy}>
        {busy ? <Loader2 className="cl-spin" aria-hidden="true" /> : null}
        Submit un-registration
      </button>
    </form>
  );
}

/* ---------- Drawer ---------- */

type ContactOtpChallenge =
  import('../services/companyListApi').ContactOtpChallenge;

type DrawerView =
  | { kind: 'details'; company: Company }
  | { kind: 'contact'; company: Company; channel: ContactChannel }
  | {
      kind: 'otp';
      company: Company;
      channel: ContactChannel;
      newValue: string;
      challenge: ContactOtpChallenge;
    }
  | { kind: 'unregister'; company: Company };

function ContactEditCard({
  icon,
  en,
  ar,
  value,
  onUpdate,
}: {
  icon: ReactNode;
  en: string;
  ar: string;
  value?: string | null;
  onUpdate: () => void;
}) {
  return (
    <div className="cl-contact">
      <span className="cl-contact-icon">{icon}</span>
      <div className="cl-contact-value">
        <span className="cl-contact-label">
          {en} <Ar>{ar}</Ar>
        </span>
        <strong dir="ltr">{value || '—'}</strong>
      </div>
      <span className="cl-secure">
        <ShieldCheck aria-hidden="true" /> OTP protected
      </span>
      <button
        type="button"
        className="cl-btn cl-btn--secondary"
        onClick={onUpdate}
        aria-label={`Update ${en.toLowerCase()}`}
      >
        Update
      </button>
    </div>
  );
}

function Details({
  company,
  onOpenContact,
  onOpenUnregister,
}: {
  company: Company;
  onOpenContact: (company: Company, channel: ContactChannel) => void;
  onOpenUnregister: (company: Company) => void;
}) {
  return (
    <>
      <Card en="Primary contact and security" ar="بيانات التواصل" highlight>
        <ContactEditCard
          icon={<Mail aria-hidden="true" />}
          en="Primary email"
          ar="البريد الأساسي"
          value={company.primaryEmail}
          onUpdate={() => onOpenContact(company, 'email')}
        />
        <ContactEditCard
          icon={<Phone aria-hidden="true" />}
          en="Primary phone"
          ar="الهاتف الأساسي"
          value={company.primaryPhone}
          onUpdate={() => onOpenContact(company, 'phone')}
        />
      </Card>

      <Card en="Licensing and regulatory" ar="بيانات التسجيل">
        <dl className="cl-facts cl-panel-bg">
          <DetailField
            en="Registration authority"
            ar="جهة التسجيل"
            value={company.registrationAuthority}
          />
          <DetailField
            en="Licence number"
            ar="رقم الرخصة"
            value={company.licenseNumber}
          />
          <DetailField
            en="Licence place"
            ar="مكان الترخيص"
            value={company.licensePlace}
          />
          <DetailField
            en="MOHRE registration no."
            ar="رقم تسجيل وزارة الموارد البشرية"
            value={company.mohreRegistrationNumber}
          />
          <DetailField
            en="WSI registration ref."
            ar="مرجع تسجيل WSI"
            value={company.wsiRegRef}
          />
        </dl>
      </Card>

      <Card en="Governance and ownership" ar="الملكية والإدارة">
        <dl className="cl-facts cl-panel-bg">
          <DetailField
            en="Owner name"
            ar="اسم المالك"
            value={company.ownerNameEn}
          />
          <DetailField
            en="Owner name (Arabic)"
            ar="اسم المالك بالعربية"
            value={company.ownerNameAr}
            rtl
          />
          <DetailField
            en="Company admin"
            ar="مسؤول الشركة"
            value={company.companyAdmin}
          />
          <DetailField
            en="Registered person"
            ar="الشخص المسجل"
            value={company.registeredPersonName}
          />
          <DetailField
            en="Registered person mobile"
            ar="هاتف الشخص المسجل"
            value={company.registeredPersonMobile}
          />
          <DetailField
            en="Registered person mobile"
            ar="هاتف الشخص المسجل"
            value={formatDate(company.createdAt)}
          />
          {/* <DetailField
            en="Registration user ID"
            ar="معرّف مستخدم التسجيل"
            value={company.orgRegUserId}
          /> */}
        </dl>
      </Card>

      <p className="cl-system">
        <span>ID {company.id || '—'}</span>
        <span>Created {formatDate(company.createdAt)}</span>
      </p>

      <section className="cl-danger-zone" aria-label="Danger zone">
        <div>
          <h3>Un-register this company</h3>
          <p>
            Removes it from your{' '}
            <strong> MoHRE and active company listing</strong>. This cannot be
            undone.
          </p>
        </div>
        <button
          type="button"
          className="cl-btn cl-btn--ghost-danger"
          onClick={() => onOpenUnregister(company)}
        >
          Un-register company
        </button>
      </section>
    </>
  );
}

function CompanyDetailDrawer({
  view,
  onClose,
  onBack,
  onContactVerified,
  onUnregistered,
  onOpenContact,
  onOpenUnregister,
  onOpenOtp,
}: {
  view: DrawerView;
  onClose: () => void;
  onBack: (company: Company) => void;
  onContactVerified: (company: Company) => void;
  onUnregistered: (company: Company) => void;
  onOpenContact: (company: Company, channel: ContactChannel) => void;
  onOpenUnregister: (company: Company) => void;
  onOpenOtp: (
    company: Company,
    channel: ContactChannel,
    newValue: string,
    challenge: ContactOtpChallenge
  ) => void;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const previouslyFocused = useRef<Element | null>(null);

  useEffect(() => {
    previouslyFocused.current = document.activeElement;
    const panel = panelRef.current;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !panel) return;
      const focusables = panel.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      if (previouslyFocused.current instanceof HTMLElement)
        previouslyFocused.current.focus();
    };
  }, [onClose]);

  // Move focus into the panel on each step, unless an input already took it.
  useEffect(() => {
    if (!panelRef.current?.contains(document.activeElement))
      closeRef.current?.focus();
  }, [view.kind]);

  const company = view.company;
  const title =
    view.kind === 'details'
      ? 'Company details'
      : view.kind === 'contact'
        ? `Update ${view.channel === 'email' ? 'email' : 'mobile number'}`
        : view.kind === 'otp'
          ? 'Verify the change'
          : 'Un-register company';

  return (
    <div className="cl-drawer-root" role="presentation">
      <div className="cl-drawer-backdrop" onClick={onClose} />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="cl-drawer"
      >
        <header className="cl-drawer-head">
          <div className="cl-drawer-bar">
            {view.kind === 'details' ? (
              <span>{title}</span>
            ) : (
              <button
                type="button"
                className="cl-link"
                onClick={() => onBack(company)}
              >
                <ArrowLeft aria-hidden="true" /> Back to details
              </button>
            )}
            <button
              ref={closeRef}
              type="button"
              className="cl-drawer-close"
              onClick={onClose}
              aria-label="Close"
            >
              <X aria-hidden="true" />
            </button>
          </div>
          <div className="cl-identity">
            <Monogram company={company} />
            <div className="cl-identity-text">
              <h2>{displayName(company)}</h2>
              <p>
                <Ar>{company.tradeNameAr}</Ar>
              </p>
            </div>
          </div>
          <div className="cl-drawer-tags">
            <CopyCode value={company.organizationCode} />
            <Statuses company={company} />
          </div>
        </header>

        <div className="cl-drawer-body">
          {view.kind !== 'details' ? (
            <h3 className="cl-step-title">{title}</h3>
          ) : null}
          {view.kind === 'details' ? (
            <Details
              company={company}
              onOpenContact={onOpenContact}
              onOpenUnregister={onOpenUnregister}
            />
          ) : view.kind === 'contact' ? (
            <ContactEditor
              company={company}
              channel={view.channel}
              onVerified={(challenge, newValue) =>
                onOpenOtp(company, view.channel, newValue, challenge)
              }
            />
          ) : view.kind === 'otp' ? (
            <OtpStep
              challenge={view.challenge}
              channel={view.channel}
              newValue={view.newValue}
              company={company}
              onDone={() => onContactVerified(company)}
            />
          ) : (
            <UnregisterStep
              company={company}
              onDone={() => onUnregistered(company)}
            />
          )}
        </div>
      </aside>
    </div>
  );
}

/* ---------- Row ---------- */

function CompanyRowCard({
  company,
  onOpen,
}: {
  company: Company;
  onOpen: (c: Company) => void;
}) {
  return (
    // The name button gives keyboard access; its click bubbles to the row.
    <div className="cl-row" role="listitem" onClick={() => onOpen(company)}>
      <div className="cl-zone cl-zone--identity">
        <Monogram company={company} />
        <div className="cl-zone">
          <button type="button" className="cl-row-name">
            {displayName(company)}
          </button>
          <span className="cl-row-ar">
            <Ar>{company.tradeNameAr}</Ar>
          </span>
          <CopyCode value={company.organizationCode} />
        </div>
      </div>
      <div className="cl-zone">
        <span className="cl-line">
          <small>Licence</small> <strong>{company.licenseNumber || '—'}</strong>
        </span>
        <Line icon={<Building2 aria-hidden="true" />}>
          {company.registrationAuthority}
        </Line>
        <Line icon={<MapPin aria-hidden="true" />}>{company.licensePlace}</Line>
      </div>
      <div className="cl-zone">
        <Line icon={<Mail aria-hidden="true" />}>{company.primaryEmail}</Line>
        <Line icon={<Phone aria-hidden="true" />}>{company.primaryPhone}</Line>
        <Line icon={<User aria-hidden="true" />}>{company.companyAdmin}</Line>
      </div>
      <div className="cl-zone cl-zone--status">
        <Statuses company={company} />
        <span className="cl-line">
          <small>{company.mohreRegistrationNumber ? 'MOHRE' : 'Created'}</small>{' '}
          {company.mohreRegistrationNumber || formatDate(company.createdAt)}
        </span>
      </div>
      <ChevronRight className="cl-chevron" aria-hidden="true" />
    </div>
  );
}

/* ---------- Page ---------- */

export default function CompanyList() {
  const { user } = useSession();
  const userId = user?.id ?? '';

  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [drawer, setDrawer] = useState<DrawerView | null>(null);
  const closeDrawer = useCallback(() => setDrawer(null), []);

  const load = async () => {
    if (!userId) {
      setLoading(false);
      setError(
        'No signed-in user found. Sign in again to view your companies.'
      );
      return;
    }
    setLoading(true);
    setError('');
    try {
      setCompanies(await listCompanies(userId));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Data fetching is an external-system sync; the lint rule flags the
    // loading-state toggle inside the async body, which is intentional.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const active = FILTERS.find((f) => f.id === filter) ?? FILTERS[0];
    return companies.filter(
      (c) =>
        active.test(c) &&
        (!q ||
          [
            c.tradeNameEn,
            c.tradeNameAr,
            c.mohreRegistrationNumber,
            c.licenseNumber,
            c.organizationCode,
            c.ownerNameEn,
          ]
            .join(' ')
            .toLowerCase()
            .includes(q))
    );
  }, [companies, query, filter]);

  const counts = useMemo(
    () =>
      FILTERS.map((f) => ({ ...f, count: companies.filter(f.test).length })),
    [companies]
  );

  const handleContactVerified = (company: Company) => {
    setCompanies((list) =>
      list.map((c) =>
        c.organizationCode === company.organizationCode &&
        c.mohreRegistrationNumber === company.mohreRegistrationNumber
          ? company
          : c
      )
    );
    setDrawer(null);
  };

  const handleUnregistered = (company: Company) => {
    setCompanies((list) => list.filter((c) => c !== company));
    setDrawer(null);
  };

  const narrowed = Boolean(query) || filter !== 'all';

  return (
    <div className="cl">
      <header className="cl-head">
        <div className="cl-search" role="search">
          <Search aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, licence, MOHRE no. or owner"
            aria-label="Search companies"
          />
        </div>
      </header>

      <dl className="cl-kpis">
        {counts.slice(0, 3).map((k) => (
          <div key={k.id}>
            <dt>{k.id === 'all' ? 'Total companies' : k.label}</dt>
            <dd>{loading ? '—' : k.count}</dd>
          </div>
        ))}
      </dl>

      <div className="cl-tabs" role="group" aria-label="Filter by status">
        {counts.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
          >
            {f.label} <span>{f.count}</span>
          </button>
        ))}
      </div>

      {error ? (
        <ErrorBanner message={error} onRetry={() => void load()} />
      ) : null}

      {loading ? (
        <div className="cl-loading" role="status">
          <Loader2 className="cl-spin" aria-hidden="true" />
          <span>Loading companies…</span>
        </div>
      ) : !error && filtered.length === 0 ? (
        <EmptyState
          icon={<Building2 aria-hidden="true" />}
          title={narrowed ? 'No companies match' : 'No companies yet'}
          description={
            narrowed
              ? 'Try another search term or status filter.'
              : 'Companies registered under your account will appear here once onboarding completes.'
          }
        />
      ) : (
        <div className="cl-rows" role="list">
          {filtered.map((c) => (
            <CompanyRowCard
              key={
                c.id ||
                `${c.organizationCode}:${c.licenseNumber || c.mohreRegistrationNumber}`
              }
              company={c}
              onOpen={(company) => setDrawer({ kind: 'details', company })}
            />
          ))}
        </div>
      )}

      {drawer ? (
        <CompanyDetailDrawer
          view={drawer}
          onClose={closeDrawer}
          onBack={(company) => setDrawer({ kind: 'details', company })}
          onContactVerified={handleContactVerified}
          onUnregistered={handleUnregistered}
          onOpenContact={(company, channel) =>
            setDrawer({ kind: 'contact', company, channel })
          }
          onOpenUnregister={(company) =>
            setDrawer({ kind: 'unregister', company })
          }
          onOpenOtp={(company, channel, newValue, challenge) =>
            setDrawer({ kind: 'otp', company, channel, newValue, challenge })
          }
        />
      ) : null}
    </div>
  );
}
