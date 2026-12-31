import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  ChevronRight,
  Clock3,
  Loader2,
  Mail,
  Phone,
  Search,
  ShieldCheck,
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

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

type Tone = 'green' | 'amber' | 'red' | 'gray';

const normalized = (value?: string | null) => (value ?? '').trim().toLowerCase();

/** Maps the API's onboarding status vocabulary to a chip tone. */
const onboardingTone = (value: string): Tone => {
  const v = normalized(value);
  if (['approved', 'active', 'completed', 'done'].includes(v)) return 'green';
  if (['pending', 'in progress', 'inprocess', 'submitted'].includes(v)) return 'amber';
  if (['rejected', 'failed', 'blocked'].includes(v)) return 'red';
  return 'gray';
};

/** Maps the API's organization status vocabulary to a chip tone. */
const orgTone = (value: string): Tone => {
  const v = normalized(value);
  if (v === 'active') return 'green';
  if (v === 'suspended') return 'red';
  if (v === 'inactive') return 'gray';
  return 'amber';
};

function Chip({ tone, children }: { tone: Tone; children: string }) {
  return <span className={`cl-chip cl-chip--${tone}`}>{children}</span>;
}

/** Arabic text, always isolated and right-to-left. */
function Ar({ children }: { children?: string | null }) {
  if (!children) return null;
  return (
    <span className="cl-ar" lang="ar" dir="rtl">
      {children}
    </span>
  );
}

/** Bilingual label pair, English and Arabic side by side. */
function Bi({ en, ar }: { en: string; ar: string }) {
  return (
    <span className="cl-bi">
      <span>{en}</span>
      <span className="cl-bi-sep" aria-hidden="true">
        ·
      </span>
      <Ar>{ar}</Ar>
    </span>
  );
}

const messageOf = (err: unknown) =>
  err instanceof ApiError
    ? err.message
    : 'We couldn’t reach the service. Check your connection and try again.';

/* ------------------------------------------------------------------ */
/* Drawer kinds                                                        */
/* ------------------------------------------------------------------ */

type ContactOtpChallenge = import('../services/companyListApi').ContactOtpChallenge;

type DrawerView =
  | { kind: 'details'; company: Company }
  | { kind: 'contact'; company: Company; channel: ContactChannel }
  | { kind: 'otp'; company: Company; channel: ContactChannel; newValue: string; challenge: ContactOtpChallenge }
  | { kind: 'unregister'; company: Company };

/* ------------------------------------------------------------------ */
/* Contact editor + OTP                                                */
/* ------------------------------------------------------------------ */

function ContactEditor({
  company,
  channel,
  onVerified,
}: {
  company: Company;
  channel: ContactChannel;
  onVerified: (challenge: ContactOtpChallenge, newValue: string) => void;
}) {
  const current = channel === 'email' ? company.primaryEmail : company.primaryPhone;
  const [value, setValue] = useState(current);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const validate = (v: string): string => {
    const t = v.trim();
    if (!t) return channel === 'email' ? 'Enter the new email address.' : 'Enter the new mobile number.';
    if (channel === 'email' && !isEmail(t)) return 'Enter a valid email address.';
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
        newValue: channel === 'phone' ? value.replace(/\D/g, '').slice(-9) : value,
      });
      onVerified(challenge, value);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} noValidate>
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
        {busy ? <Loader2 className="cl-spin" aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />}
        Send verification code
      </button>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Otp step                                                            */
/* ------------------------------------------------------------------ */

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
      await applyContactUpdate({ company, channel, newValue, code, requestId: challenge.requestId });
      onDone();
    } catch (err) {
      setError(messageOf(err));
    }
  };
  return (
    <form onSubmit={submit} noValidate>
      <p className="cl-otp-lead">
        We sent a code to <strong>{maskContact(newValue, channel)}</strong>.
        {challenge.devOtp ? (
          <span className="cl-otp-dev"> Dev code: {challenge.devOtp}</span>
        ) : null}
      </p>
      <label className="cl-field">
        <span className="cl-field-label">Verification code</span>
        <input
          ref={inputRef}
          className="cl-input cl-input--code"
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          onChange={(e) => {
            setCode(e.target.value.replace(/\D/g, '').slice(0, 8));
            setError('');
          }}
          placeholder="••••••"
        />
        {error ? (
          <span className="cl-field-error" role="alert">
            {error}
          </span>
        ) : null}
      </label>
      <div className="cl-otp-meta">
        <span className="cl-otp-timer">
          <Clock3 aria-hidden="true" /> Expires in {Math.max(secondsLeft, 0)}s
        </span>
        {resendIn > 0 ? (
          <span className="cl-otp-resend">Resend available in {resendIn}s</span>
        ) : (
          <button
            type="button"
            className="cl-link"
            onClick={() => {
              setResendIn(challenge.resendInSec);
              void requestContactOtp({ company, channel, newValue }).catch(() => setError('Could not resend the code.'));
            }}
          >
            Resend code
          </button>
        )}
      </div>
      <button type="submit" className="cl-btn cl-btn--primary" disabled={busy}>
        {busy ? <Loader2 className="cl-spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
        Verify and update
      </button>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Un-register                                                         */
/* ------------------------------------------------------------------ */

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
  const expected = company.tradeNameEn;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (confirmText.trim() !== expected) {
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
    }
  };
  return (
    <form onSubmit={submit} noValidate>
      <div className="cl-warn">
        <AlertCircle aria-hidden="true" />
        <p>
          Un-registering removes{' '}
          <strong>{company.tradeNameEn || company.tradeNameAr || 'this company'}</strong> from your
          managed companies and notifies the company admin. This cannot be undone.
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

/* ------------------------------------------------------------------ */
/* Slide-over drawer                                                   */
/* ------------------------------------------------------------------ */

function Drawer({
  view,
  onClose,
  onContactVerified,
  onUnregistered,
  onOpenContact,
  onOpenUnregister,
  onOpenOtp,
}: {
  view: DrawerView;
  onClose: () => void;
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
  const panelRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<Element | null>(null);

  useEffect(() => {
    previouslyFocused.current = document.activeElement;
    const panel = panelRef.current;
    panel?.querySelector<HTMLElement>('button, input, [href]')?.focus();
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

  if (!view) return null;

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
          <div className="cl-drawer-title">
            <h2>{title}</h2>
            <p className="cl-drawer-sub">
              <span dir="ltr">{company.tradeNameEn || company.tradeNameAr || 'Unnamed company'}</span>
              {company.tradeNameAr ? (
                <>
                  {' '}
                  · <Ar>{company.tradeNameAr}</Ar>
                </>
              ) : null}
            </p>
          </div>
          <button type="button" className="cl-drawer-close" onClick={onClose} aria-label="Close">
            <X aria-hidden="true" />
          </button>
        </header>

        <div className="cl-drawer-body">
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

/* ------------------------------------------------------------------ */
/* Details view inside the drawer                                      */
/* ------------------------------------------------------------------ */

function Details({
  company,
  onOpenContact,
  onOpenUnregister,
}: {
  company: Company;
  onOpenContact: (company: Company, channel: ContactChannel) => void;
  onOpenUnregister: (company: Company) => void;
}) {
  type Row = { en: string; ar: string; value: string | null };
  const rows: Row[] = [
    { en: 'MOHRE registration no.', ar: 'رقم تسجيل وزارة الموارد البشرية', value: company.mohreRegistrationNumber },
    { en: 'Registration authority', ar: 'جهة التسجيل', value: company.registrationAuthority },
    { en: 'Licence place', ar: 'مكان الترخيص', value: company.licensePlace },
    { en: 'Licence number', ar: 'رقم الرخصة', value: company.licenseNumber },
    { en: 'Organisation code', ar: 'رمز المنشأة', value: company.organizationCode },
    { en: 'WSI registration ref.', ar: 'مرجع تسجيل WSI', value: company.wsiRegRef },
    { en: 'Company admin', ar: 'مسؤول الشركة', value: company.companyAdmin },
    { en: 'Registered person', ar: 'الشخص المسجل', value: company.registeredPersonName },
    { en: 'Registered person mobile', ar: 'هاتف الشخص المسجل', value: company.registeredPersonMobile },
  ];

  return (
    <div>
      <div className="cl-drawer-chips">
        <Chip tone={onboardingTone(company.onboardingStatus)}>
          {company.onboardingStatus || 'Unknown'}
        </Chip>
        <Chip tone={orgTone(company.organizationStatus)}>
          {company.organizationStatus || 'Unknown'}
        </Chip>
      </div>

      <section className="cl-section" aria-label="Contacts">
        <h3 className="cl-section-title">
          <Bi en="Contacts" ar="بيانات التواصل" />
        </h3>
        <div className="cl-contact-row">
          <Mail aria-hidden="true" />
          <div className="cl-contact-value">
            <span dir="ltr">{company.primaryEmail || '—'}</span>
            <span className="cl-contact-label">
              <Bi en="Primary email" ar="البريد الأساسي" />
            </span>
          </div>
          <button type="button" className="cl-link" onClick={() => onOpenContact(company, 'email')}>
            Update
          </button>
        </div>
        <div className="cl-contact-row">
          <Phone aria-hidden="true" />
          <div className="cl-contact-value">
            <span dir="ltr">{company.primaryPhone || '—'}</span>
            <span className="cl-contact-label">
              <Bi en="Primary phone" ar="الهاتف الأساسي" />
            </span>
          </div>
          <button type="button" className="cl-link" onClick={() => onOpenContact(company, 'phone')}>
            Update
          </button>
        </div>
      </section>

      <section className="cl-section" aria-label="Registration details">
        <h3 className="cl-section-title">
          <Bi en="Registration" ar="بيانات التسجيل" />
        </h3>
        <dl className="cl-facts">
          {rows
            .filter((r) => r.value)
            .map((r) => (
              <div className="cl-fact" key={r.en}>
                <dt>
                  <Bi en={r.en} ar={r.ar} />
                </dt>
                <dd>{r.value}</dd>
              </div>
            ))}
        </dl>
      </section>

      <div className="cl-drawer-actions">
        <button
          type="button"
          className="cl-btn cl-btn--ghost-danger"
          onClick={() => onOpenUnregister(company)}
        >
          Un-register company
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function CompanyList() {
  const { user } = useSession();
  const userId = user?.id ?? '';

  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [drawer, setDrawer] = useState<DrawerView | null>(null);

  const load = async () => {
    if (!userId) {
      setLoading(false);
      setError('No signed-in user found. Sign in again to view your companies.');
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
    if (!q) return companies;
    return companies.filter((c) =>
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
        .includes(q)
    );
  }, [companies, query]);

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

  const counts = useMemo(
    () => ({
      total: companies.length,
      approved: companies.filter((c) => onboardingTone(c.onboardingStatus) === 'green').length,
      pending: companies.filter((c) => onboardingTone(c.onboardingStatus) === 'amber').length,
      rejected: companies.filter((c) => onboardingTone(c.onboardingStatus) === 'red').length,
    }),
    [companies]
  );

  return (
    <div className="cl">
      <header className="cl-head">
        <div>
          <h1 className="cl-title">My companies</h1>
          <p className="cl-lead">
            {counts.total} compan{counts.total === 1 ? 'y' : 'ies'} under your
            account{counts.pending > 0 ? ` · ${counts.pending} pending` : ''}
          </p>
        </div>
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

      {error ? <ErrorBanner message={error} onRetry={() => void load()} /> : null}

      {loading ? (
        <div className="cl-loading" role="status">
          <Loader2 className="cl-spin" aria-hidden="true" />
          <span>Loading companies…</span>
        </div>
      ) : !error && filtered.length === 0 ? (
        <EmptyState
          icon={<Building2 aria-hidden="true" />}
          title={query ? 'No companies match your search' : 'No companies yet'}
          description={
            query
              ? 'Try a different name, licence number or registration number.'
              : 'Companies registered under your account will appear here once onboarding completes.'
          }
        />
      ) : (
        <div className="cl-cards" role="list">
          {filtered.map((c) => (
            <CompanyCard
              key={c.id || `${c.organizationCode}:${c.licenseNumber || c.mohreRegistrationNumber}`}
              company={c}
              onOpen={(company) => setDrawer({ kind: 'details', company })}
            />
          ))}
        </div>
      )}

      {drawer ? (
        <Drawer
          view={drawer}
          onClose={() => setDrawer(null)}
          onContactVerified={handleContactVerified}
          onUnregistered={handleUnregistered}
          onOpenContact={(company, channel) => setDrawer({ kind: 'contact', company, channel })}
          onOpenUnregister={(company) => setDrawer({ kind: 'unregister', company })}
          onOpenOtp={(company, channel, newValue, challenge) =>
            setDrawer({ kind: 'otp', company, channel, newValue, challenge })
          }
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Card                                                                */
/* ------------------------------------------------------------------ */

function CompanyCard({ company, onOpen }: { company: Company; onOpen: (c: Company) => void }) {
  return (
    <button type="button" className="cl-card" role="listitem" onClick={() => onOpen(company)}>
      <div className="cl-card-head">
        <span className="cl-avatar" aria-hidden="true">
          {(company.tradeNameEn || company.tradeNameAr || '?')
            .trim()
            .slice(0, 2)
            .toUpperCase()}
        </span>
        <div className="cl-card-id">
          <p className="cl-card-name">
            <span dir="ltr">{company.tradeNameEn || company.tradeNameAr || 'Unnamed company'}</span>
            {company.tradeNameAr ? (
              <>
                {' '}
                · <Ar>{company.tradeNameAr}</Ar>
              </>
            ) : null}
          </p>
          <p className="cl-card-meta">
            <span dir="ltr">{company.licenseNumber || company.organizationCode}</span>
            {' · '}
            <span>{company.registrationAuthority}</span>
          </p>
        </div>
        <ChevronRight className="cl-card-chevron" aria-hidden="true" />
      </div>
      <div className="cl-card-chips">
        <Chip tone={onboardingTone(company.onboardingStatus)}>
          {company.onboardingStatus || 'Unknown'}
        </Chip>
        <Chip tone={orgTone(company.organizationStatus)}>
          {company.organizationStatus || 'Unknown'}
        </Chip>
      </div>
    </button>
  );
}
