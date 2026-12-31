import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  BookOpen,
  Building2,
  Download,
  Fingerprint,
  Hash,
  Home,
  User,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Lock,
  Search,
} from 'lucide-react';
import {
  ApiError,
  buildRegistrationPayload,
  getCurrentUserEmail,
  digitsOnly,
  formatEid,
  formatNationalMobile,
  getEidError,
  isValidMobile,
  isValidName,
  lookupCompanies,
  registerCompany,
  sendReceiptNotification,
  toNationalMobile,
  type CompanyRecord,
  type LookupResult,
  type OwnerItem,
  type RegisteringPerson,
  type RegistrationResult,
} from '../services/companyRegistrationApi';
import { isFlagEnabled } from '../config/featureFlags';
import { isEmail } from '../services/validation';
import { elementToPdfBase64 } from '../services/receiptPdf';
import '../styles/companyRegistration.css';
/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

type Step = 'lookup' | 'select' | 'details' | 'done';

const STEPS: { id: Step; label: string }[] = [
  { id: 'lookup', label: 'Emirates ID' },
  { id: 'select', label: 'Company' },
  { id: 'details', label: 'Registrant' },
  { id: 'done', label: 'Confirmation' },
];

/** Placeholder wording: have legal/compliance confirm the final text. */
const CONSENT_TEXT =
  'I confirm that the company owner has authorised this registration and consents to the processing of the owner’s and the company’s data for the purpose of completing it.';

const SEARCH_THRESHOLD = 5;

interface Submission {
  result: RegistrationResult;
  owner: OwnerItem;
  company: CompanyRecord;
  person: RegisteringPerson;
  /** Device time when the service accepted the submission. */
  submittedAt: Date;
}

type Category = 'active' | 'submitted' | 'blocked';

const companyKey = (owner: OwnerItem, c: CompanyRecord) =>
  `${owner.emiratesID}:${c.companyCode}`;

const humanize = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2');

const messageOf = (err: unknown) =>
  err instanceof ApiError
    ? err.message
    : 'We couldn’t reach the service. Check your connection and try again.';

type Tone = 'green' | 'red' | 'amber' | 'gray';

const normalizedStatus = (value?: string | null) =>
  (value ?? '').trim().toLowerCase();

const isCompanyBlocked = (c: CompanyRecord) =>
  normalizedStatus(c.companyStatus) === 'blocked' || c.companyStatusCode === 0;

const isRegistrationStatusInProcess = (value?: string | null) =>
  ['submitted', 'inprogress', 'in progress'].includes(normalizedStatus(value));

const isRegistrationInProcess = (c: CompanyRecord) =>
  isRegistrationStatusInProcess(c.registrationStatus);

const isCompanyEligible = (c: CompanyRecord) =>
  normalizedStatus(c.companyStatus) === 'active' &&
  normalizedStatus(c.registrationStatus) === 'notavailable' &&
  !isCompanyBlocked(c);

const statusTone = (c: CompanyRecord): Tone =>
  isCompanyBlocked(c) ? 'red' : isCompanyEligible(c) ? 'green' : 'gray';

const registrationTone = (s?: string | null): Tone =>
  isRegistrationStatusInProcess(s) ? 'amber' : 'gray';

function Chip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`cr-chip cr-chip--${tone}`}>{children}</span>;
}

function Arabic({ children }: { children?: string | null }) {
  if (!children) return null;
  return (
    <span className="cr-ar" lang="ar" dir="rtl">
      {children}
    </span>
  );
}

function Bi({ en, ar }: { en: string; ar: string }) {
  return (
    <span className="cr-bi">
      <span>{en}</span> |
      <span className="cr-bi-ar" lang="ar" dir="rtl">
        {ar}
      </span>
    </span>
  );
}

function Fact({ label, children }: { label: ReactNode; children?: ReactNode }) {
  if (children === undefined || children === null || children === '')
    return null;
  return (
    <div className="cr-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Why a company can't be picked, or null when it can. */
function blockedReason(c: CompanyRecord, done: boolean): string | null {
  if (done || normalizedStatus(c.registrationStatus) === 'submitted')
    return 'Registration submitted';
  if (isCompanyBlocked(c)) return 'This company is blocked from onboarding';
  if (isRegistrationInProcess(c)) return 'Registration is already in progress';
  if (!isCompanyEligible(c)) return 'Not eligible for onboarding';
  return null;
}

/** Which status block a company belongs to. Mirrors blockedReason. */
function categoryOf(c: CompanyRecord, done: boolean): Category {
  if (isCompanyBlocked(c)) return 'blocked';
  if (done || isRegistrationInProcess(c)) return 'submitted';
  return isCompanyEligible(c) ? 'active' : 'blocked';
}

/* ------------------------------------------------------------------ */
/* Owner card                                                          */
/* ------------------------------------------------------------------ */

const yesNo = (v?: boolean | null) =>
  v === undefined || v === null ? null : v ? 'Yes' : 'No';

function OwnerCard({ owner }: { owner: OwnerItem }) {
  const attributes = [
    {
      Icon: Fingerprint,
      en: 'Emirates ID',
      ar: 'الهوية الإماراتية',
      value: formatEid(owner.emiratesID),
    },
    {
      Icon: BookOpen,
      en: 'Passport no.',
      ar: 'رقم جواز السفر',
      value: owner.passportNo,
    },
    {
      Icon: Hash,
      en: 'Unified no.',
      ar: 'الرقم الموحد',
      value: owner.unifiedNumber,
    },
    { Icon: User, en: 'Person code', ar: 'رمز الشخص', value: owner.personCode },
    {
      Icon: Building2,
      en: 'Company employer',
      ar: 'صاحب عمل لمنشأة',
      value: yesNo(owner.isCompanyEmployer),
    },
    {
      Icon: Home,
      en: 'Domestic employer',
      ar: 'صاحب عمل منزلي',
      value: yesNo(owner.isDomesticEmployer),
    },
  ].filter((a) => a.value !== undefined && a.value !== null && a.value !== '');

  return (
    <div className="cr-owner-card">
      <div className="cr-owner-head">
        <span className="cr-avatar" aria-hidden="true">
          {owner.ownerName
            .split(' ')
            .map((p) => p[0])
            .slice(0, 2)
            .join('')}
        </span>
        <div className="cr-owner-id">
          <p className="cr-owner-label">
            <Bi en="Owner" ar="المالك" />
          </p>
          <p className="cr-owner-names">
            <span className="cr-owner-name" dir="ltr">
              {owner.ownerName}
            </span>
            {owner.ownerNameAr ? (
              <span className="cr-owner-name cr-name-ar" lang="ar" dir="rtl">
                {owner.ownerNameAr}
              </span>
            ) : null}
          </p>
        </div>
      </div>
      <dl className="cr-owner-grid">
        {attributes.map(({ Icon, en, ar, value }) => (
          <div className="cr-owner-attr" key={en}>
            <Icon aria-hidden="true" />
            <div>
              <dt>
                <Bi en={en} ar={ar} />
              </dt>
              <dd dir="ltr">{value}</dd>
            </div>
          </div>
        ))}
      </dl>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Printable receipt                                                   */
/* ------------------------------------------------------------------ */

const formatTimestamp = (d: Date) =>
  `${new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'Asia/Dubai',
  }).format(d)} (UAE time, UTC+4)`;

type Row = [en: string, ar: string, value: ReactNode];

function ReceiptTable({
  en,
  ar,
  rows,
}: {
  en: string;
  ar: string;
  rows: Row[];
}) {
  return (
    <table className="cr-print-table">
      <thead>
        <tr>
          <th colSpan={3}>
            <Bi en={en} ar={ar} />
          </th>
        </tr>
      </thead>
      <tbody>
        {rows
          .filter(([, , v]) => v !== undefined && v !== null && v !== '')
          .map(([rowEn, rowAr, value]) => (
            <tr key={rowEn}>
              <th scope="row">{rowEn}</th>
              <td>{value}</td>
              <th scope="row" lang="ar" dir="rtl">
                {rowAr}
              </th>
            </tr>
          ))}
      </tbody>
    </table>
  );
}

const arValue = (s?: string | null) =>
  s ? (
    <span className="cr-print-ar" lang="ar" dir="rtl">
      {s}
    </span>
  ) : null;

/** Hidden on screen. Portalled to <body> so print CSS can drop the app chrome. */
function PrintReceipt({ entry }: { entry: Submission }) {
  const { result, owner, company, person, submittedAt } = entry;
  return createPortal(
    <div className="cr-print-root" dir="ltr">
      <header className="cr-print-header">
        <div>
          <p className="cr-print-title">Company Registration</p>
          <p>Submission receipt</p>
        </div>
        <div lang="ar" dir="rtl">
          <p className="cr-print-title">تسجيل الشركة</p>
          <p>إيصال تقديم الطلب</p>
        </div>
      </header>

      <div className="cr-print-summary">
        <div>
          <p className="cr-print-label">
            <Bi en="Registration number" ar="رقم التسجيل" />
          </p>
          <p className="cr-print-regno">{result.registrationNumber || '—'}</p>
        </div>
        <span className="cr-print-badge">{'Submitted'}</span>
      </div>
      <p className="cr-print-message">
        {result.message || 'Transaction successful'}
      </p>

      <ReceiptTable
        en="Submission"
        ar="بيانات الطلب"
        rows={[
          ['Reference ID', 'الرقم المرجعي', result.referenceId],
          ['WSI reference', 'مرجع WSI', result.wsiRefNo],
          ['Submitted at', 'وقت التقديم', formatTimestamp(submittedAt)],
          ['Registration type', 'نوع التسجيل', result.registrationType],
        ]}
      />
      <ReceiptTable
        en="Company"
        ar="الشركة"
        rows={[
          ['Name (English)', 'الاسم بالإنجليزية', company.companyName],
          ['Name (Arabic)', 'الاسم بالعربية', arValue(company.companyNameAr)],
          ['Licence no.', 'رقم الرخصة', company.licenseNumber],
          ['Licence place', 'مكان الترخيص', company.licensePlace],
          [
            'Licence place (Arabic)',
            'مكان الترخيص بالعربية',
            arValue(company.licensePlaceAr),
          ],
          ['Company code', 'رمز الشركة', company.companyCode],
        ]}
      />
      <ReceiptTable
        en="Owner"
        ar="المالك"
        rows={[
          ['Name (English)', 'الاسم بالإنجليزية', owner.ownerName],
          ['Name (Arabic)', 'الاسم بالعربية', arValue(owner.ownerNameAr)],
          ['Emirates ID', 'الهوية الإماراتية', formatEid(owner.emiratesID)],
        ]}
      />
      <ReceiptTable
        en="Registering person"
        ar="مقدم الطلب"
        rows={[
          ['Name', 'الاسم', <bdi>{person.name}</bdi>],
          [
            'Mobile',
            'رقم الهاتف المتحرك',
            `+971 ${formatNationalMobile(person.mobile)}`,
          ],
        ]}
      />
    </div>,
    document.body
  );
}

/* ------------------------------------------------------------------ */
/* Stepper                                                             */
/* ------------------------------------------------------------------ */

function Stepper({ step }: { step: Step }) {
  const current = STEPS.findIndex((s) => s.id === step);
  return (
    <ol className="cr-stepper" aria-label="Progress">
      {STEPS.map((s, i) => (
        <li
          key={s.id}
          className={`cr-step${i < current ? ' is-done' : ''}${i === current ? ' is-current' : ''}`}
          aria-current={i === current ? 'step' : undefined}
        >
          <span className="cr-step-dot" aria-hidden="true">
            {i < current ? <Check /> : i + 1}
          </span>
          <span className="cr-step-label">{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

/* ------------------------------------------------------------------ */
/* Form field wrapper                                                  */
/* ------------------------------------------------------------------ */

function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="cr-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error ? (
        <p className="cr-field-error" id={`${id}-msg`} role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="cr-field-hint" id={`${id}-msg`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Best-effort notification after the portalled receipt has mounted. */
async function dispatchReceiptNotification(entry: Submission) {
  try {
    const [email] = await Promise.all([
      getCurrentUserEmail(),
      new Promise((resolve) => requestAnimationFrame(() => resolve(null))),
    ]);
    if (!email) {
      console.warn('Receipt notification skipped: no signed-in email found.');
      return;
    }
    const root = document.querySelector<HTMLElement>('.cr-print-root');
    if (!root) {
      console.warn('Receipt notification skipped: receipt did not mount.');
      return;
    }
    const attachmentBase64 = await elementToPdfBase64(root);
    await sendReceiptNotification({
      reference: entry.result.registrationNumber || entry.result.referenceId,
      attachmentBase64,
      recipientEmail: email,
      correlationId: String(entry.company.companyCode),
      companyName: entry.company.companyName,
      companyNameAr: entry.company.companyNameAr || entry.company.companyName,
      licenseNumber:
        entry.company.licenseNumber || String(entry.company.companyCode),
      registrationNumber: entry.result.registrationNumber,
    });
  } catch (error) {
    console.error('Receipt notification dispatch failed:', error);
  }
}

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export function CompanyRegistration() {
  const [step, setStep] = useState<Step>('lookup');

  // Step 1
  const [eid, setEid] = useState('');
  const [eidTouched, setEidTouched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [lookupError, setLookupError] = useState('');

  // Step 2
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Category | null>(null);

  // Step 3
  const [person, setPerson] = useState<RegisteringPerson>({
    name: '',
    eid: '',
    email: '',
    mobile: '',
  });
  const [sameAsOwner, setSameAsOwner] = useState(false);
  const [consent, setConsent] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  // Step 4 + history for "register another company"
  const [submitted, setSubmitted] = useState<Record<string, Submission>>({});
  const [last, setLast] = useState<Submission | null>(null);
  const [copied, setCopied] = useState(false);

  // Read once per visit from the synced app config (see config/featureFlags.ts).
  const enforceChecksum = useMemo(
    () => isFlagEnabled('emiratesIdChecksum'),
    []
  );

  const headingRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const notifiedSubmissions = useRef(new WeakSet<Submission>());
  useEffect(() => {
    let cancelled = false;
    getCurrentUserEmail().then((v) => {
      if (!cancelled) {
        setPerson((current) => ({
          ...current,
          email: current.email || v || '',
        }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Move focus to the step heading so keyboard / screen-reader users land on
  // the new content. (The lookup step autofocuses its input instead.)
  useEffect(() => {
    if (step !== 'lookup') headingRef.current?.focus();
  }, [step]);

  // Wait until React has committed the done view and PrintReceipt's portal.
  // The submit handler runs before that DOM exists, so dispatching there can
  // silently skip receipt capture. WeakSet keeps each successful submission
  // to one notification, including React Strict Mode effect replays.
  useEffect(() => {
    if (step !== 'done' || !last || notifiedSubmissions.current.has(last))
      return;
    notifiedSubmissions.current.add(last);
    void dispatchReceiptNotification(last);
  }, [step, last]);

  /* ----- derived ----- */

  const selection = (() => {
    if (!lookup || !selectedKey) return null;
    for (const owner of lookup.owners) {
      const company = owner.company.find(
        (c) => companyKey(owner, c) === selectedKey
      );
      if (
        company &&
        isCompanyEligible(company) &&
        !submitted[companyKey(owner, company)]
      )
        return { owner, company };
    }
    return null;
  })();

  const totalCompanies =
    lookup?.owners.reduce((n, o) => n + o.company.length, 0) ?? 0;
  const q = query.trim().toLowerCase();
  const matches = (c: CompanyRecord) =>
    !q ||
    c.companyName.toLowerCase().includes(q) ||
    (c.companyNameAr ?? '').includes(query.trim()) ||
    (c.licenseNumber ?? '').toLowerCase().includes(q) ||
    String(c.companyCode).includes(q);

  /** A company can be picked when nothing blocks it. */
  const isAvailable = (o: OwnerItem, c: CompanyRecord) =>
    !blockedReason(c, Boolean(submitted[companyKey(o, c)]));

  const eligibleLeft = lookup
    ? lookup.owners.reduce(
        (n, o) => n + o.company.filter((c) => isAvailable(o, c)).length,
        0
      )
    : 0;

  const categoryFor = (o: OwnerItem, c: CompanyRecord) =>
    categoryOf(c, Boolean(submitted[companyKey(o, c)]));

  const counts: Record<Category, number> = {
    active: 0,
    submitted: 0,
    blocked: 0,
  };
  lookup?.owners.forEach((o) =>
    o.company.forEach((c) => {
      counts[categoryFor(o, c)] += 1;
    })
  );

  const errors = {
    name: isValidName(person.name)
      ? ''
      : 'Enter the registering person’s full name.',
    eid: getEidError(person.eid, enforceChecksum),
    email: isEmail(person.email) ? '' : 'Enter a valid email address.',
    mobile: isValidMobile(person.mobile)
      ? ''
      : 'Enter a valid UAE mobile number, for example 52 123 4567.',
    consent: consent ? '' : 'Consent is required to submit this registration.',
  };
  const show = (k: keyof typeof errors) => (touched[k] ? errors[k] : '');
  const touch = (k: string) => setTouched((t) => ({ ...t, [k]: true }));

  /* ----- actions ----- */

  const search = async (e: FormEvent) => {
    e.preventDefault();
    setEidTouched(true);
    if (getEidError(eid, enforceChecksum)) return;
    setSearching(true);
    setLookupError('');
    try {
      const r = await lookupCompanies(eid);
      setLookup(r);
      setSelectedKey(null);
      setQuery('');
      setFilter(null);
      setStep('select');
    } catch (err) {
      setLookupError(messageOf(err));
    } finally {
      setSearching(false);
    }
  };

  const goDetails = () => {
    if (!selection || !isAvailable(selection.owner, selection.company)) {
      setSelectedKey(null);
      return;
    }
    if (sameAsOwner) {
      setPerson((p) => ({
        ...p,
        name: selection.owner.ownerName,
        eid: selection.owner.emiratesID,
      }));
    }
    setSubmitError('');
    setTouched({});
    setConsent(false); // consent is per registration, never carried over
    setStep('details');
  };

  const toggleSame = (checked: boolean) => {
    setSameAsOwner(checked);
    if (checked && selection) {
      setPerson((p) => ({
        ...p,
        name: selection.owner.ownerName,
        eid: selection.owner.emiratesID,
        email: person.email,
      }));
    } else {
      setPerson((p) => ({
        ...p,
        name: '',
        eid: '',
      }));
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (
      !selection ||
      !isAvailable(selection.owner, selection.company) ||
      submitting
    ) {
      setStep('select');
      setSelectedKey(null);
      return;
    }
    setTouched({
      name: true,
      eid: true,
      email: true,
      mobile: true,
      consent: true,
    });
    if (
      errors.name ||
      errors.eid ||
      errors.email ||
      errors.mobile ||
      errors.consent
    ) {
      requestAnimationFrame(() =>
        formRef.current
          ?.querySelector<HTMLElement>('[aria-invalid="true"]')
          ?.focus()
      );
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    try {
      const result = await registerCompany(
        buildRegistrationPayload(selection.owner, selection.company, person)
      );
      const entry: Submission = {
        result,
        owner: selection.owner,
        company: selection.company,
        person: { ...person },
        submittedAt: new Date(),
      };
      setSubmitted((s) => ({
        ...s,
        [companyKey(selection.owner, selection.company)]: entry,
      }));
      setLast(entry);
      setCopied(false);
      setStep('done');
    } catch (err) {
      setSubmitError(messageOf(err));
    } finally {
      setSubmitting(false);
    }
  };

  const registerAnother = () => {
    setSelectedKey(null);
    setSubmitError('');
    setStep('select');
  };

  const startOver = () => {
    setLookup(null);
    setSelectedKey(null);
    setEid('');
    setEidTouched(false);
    setLookupError('');
    setQuery('');
    setFilter(null);
    setStep('lookup');
  };

  const copyNumber = async () => {
    if (!last?.result.registrationNumber) return;
    try {
      await navigator.clipboard.writeText(last.result.registrationNumber);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable: the number stays selectable on screen */
    }
  };

  /** Opens the browser's print dialog, where "Save as PDF" is chosen. */
  const savePdf = () => {
    const title = document.title;
    // Browsers suggest the document title as the PDF file name.
    document.title = `Registration-Receipt-${last?.result.registrationNumber || last?.result.referenceId || ''}`;
    window.addEventListener(
      'afterprint',
      () => {
        document.title = title;
      },
      { once: true }
    );
    window.print();
  };

  /* ================================================================ */

  return (
    <div className="cr">
      <Stepper step={step} />

      {/* ---------------- Step 1: lookup ---------------- */}
      {step === 'lookup' && (
        <section className="cr-card cr-card--narrow" aria-labelledby="cr-h">
          <h2 id="cr-h" ref={headingRef} tabIndex={-1}>
            Find companies by Emirates ID
          </h2>
          <p className="cr-lead">
            Enter the company owner’s Emirates ID to see the companies
            registered under it.
          </p>

          <form onSubmit={search} noValidate>
            <Field
              id="cr-eid"
              label="Emirates ID number"
              error={eidTouched ? getEidError(eid, enforceChecksum) : ''}
              hint="15 digits, starting with 784"
            >
              <input
                id="cr-eid"
                className="cr-input cr-input--lg"
                inputMode="numeric"
                autoComplete="off"
                autoFocus
                placeholder="784-YYYY-NNNNNNN-C"
                value={formatEid(eid)}
                onChange={(e) =>
                  setEid(digitsOnly(e.target.value).slice(0, 15))
                }
                onBlur={() => eid && setEidTouched(true)}
                aria-invalid={
                  eidTouched && Boolean(getEidError(eid, enforceChecksum))
                }
                aria-describedby="cr-eid-msg"
              />
            </Field>

            {lookupError ? (
              <div className="cr-alert" role="alert">
                <AlertCircle aria-hidden="true" />
                <p>{lookupError}</p>
              </div>
            ) : null}

            <button
              type="submit"
              className="cr-btn cr-btn--primary cr-btn--block"
              disabled={searching}
            >
              {searching ? (
                <>
                  <Loader2 className="cr-spin" aria-hidden="true" /> Searching…
                </>
              ) : (
                <>
                  <Search aria-hidden="true" /> Search companies
                </>
              )}
            </button>
          </form>
        </section>
      )}

      {/* ---------------- Step 2: select company ---------------- */}
      {step === 'select' && lookup && (
        <section aria-labelledby="cr-h">
          <header className="cr-head">
            <div>
              <h2 id="cr-h" ref={headingRef} tabIndex={-1}>
                Select a company
              </h2>
              <p className="cr-lead">
                {totalCompanies} compan{totalCompanies === 1 ? 'y' : 'ies'}{' '}
                found for <strong>{formatEid(eid)}</strong>. Choose one to
                register.
              </p>
            </div>
            <button
              type="button"
              className="cr-btn cr-btn--ghost"
              onClick={startOver}
            >
              <ArrowLeft aria-hidden="true" /> Change Emirates ID
            </button>
          </header>

          {Object.keys(submitted).length > 0 ? (
            <div className="cr-note" role="status">
              <CheckCircle2 aria-hidden="true" />
              <p>
                {Object.keys(submitted).length} registration
                {Object.keys(submitted).length === 1 ? '' : 's'} submitted in
                this session.
                {eligibleLeft === 0
                  ? ' No eligible companies remain for this owner.'
                  : ''}
              </p>
            </div>
          ) : null}

          {/* <div className="cr-stats" role="group" aria-label="Filter by status">
            {CATEGORIES.map(({ id, en, ar, hint, Icon }) => (
              <button
                key={id}
                type="button"
                className={`cr-stat cr-stat--${id}`}
                aria-pressed={filter === id}
                onClick={() => setFilter((f) => (f === id ? null : id))}
              >
                <Icon aria-hidden="true" />
                <span className="cr-stat-count">{counts[id]}</span>
                <span className="cr-stat-name">
                  <Bi en={en} ar={ar} />
                </span>
                <span className="cr-stat-hint">{hint}</span>
              </button>
            ))}
          </div> */}

          {totalCompanies > SEARCH_THRESHOLD ? (
            <div className="cr-toolbar">
              <label className="cr-search">
                <Search aria-hidden="true" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={`Search ${totalCompanies} companies by name, licence or code`}
                  aria-label="Search companies"
                  dir="auto"
                />
              </label>
            </div>
          ) : null}

          <div role="radiogroup" aria-label="Companies" className="cr-owners">
            {lookup.owners.map((owner) => {
              const unavailableCount = owner.company.filter(
                (c) => !isAvailable(owner, c)
              ).length;
              // Selectable companies first; otherwise keep the API order.
              const list = owner.company
                .filter(
                  (c) =>
                    matches(c) && (!filter || categoryFor(owner, c) === filter)
                )
                .sort(
                  (a, b) =>
                    Number(!isAvailable(owner, a)) -
                    Number(!isAvailable(owner, b))
                );
              return (
                <div
                  className="cr-owner"
                  key={owner.emiratesID + owner.personCode}
                >
                  <OwnerCard owner={owner} />

                  <div className="cr-list-meta">
                    <h3>
                      <Bi en="Companies" ar="الشركات" />
                    </h3>
                    <p>
                      {owner.company.length - unavailableCount} available
                      {unavailableCount > 0
                        ? ` · ${unavailableCount} unavailable`
                        : ''}
                    </p>
                  </div>

                  {list.length === 0 ? (
                    <p className="cr-empty">
                      {filter && !q
                        ? `No ${filter} companies for this owner.`
                        : 'No companies match your search.'}
                    </p>
                  ) : (
                    <div className="cr-companies">
                      {list.map((c) => {
                        const key = companyKey(owner, c);
                        const done = Boolean(submitted[key]);
                        const reason = blockedReason(c, done);
                        const category = categoryFor(owner, c);
                        const checked = selectedKey === key;
                        return (
                          <label
                            key={key}
                            className={`cr-company cr-company--${category}${checked ? ' is-checked' : ''}${reason ? ' is-disabled' : ''}`}
                            title={reason ?? undefined}
                            aria-disabled={Boolean(reason)}
                          >
                            <input
                              type="radio"
                              name="cr-company"
                              className="cr-radio"
                              checked={checked}
                              disabled={Boolean(reason)}
                              onChange={() => {
                                if (isAvailable(owner, c)) setSelectedKey(key);
                              }}
                            />

                            <span className="cr-company-head">
                              <span className="cr-company-name" dir="ltr">
                                {c.companyName}
                              </span>
                              {c.companyNameAr ? (
                                <span
                                  className="cr-company-name cr-name-ar"
                                  lang="ar"
                                  dir="rtl"
                                >
                                  {c.companyNameAr}
                                </span>
                              ) : null}
                            </span>

                            <span className="cr-company-meta">
                              <span className="cr-mark" aria-hidden="true">
                                {checked ? <Check /> : reason ? <Lock /> : null}
                              </span>

                              <span className="cr-cell">
                                <Bi en="Licence no." ar="رقم الرخصة" />
                                <span dir="ltr">{c.licenseNumber || '—'}</span>
                              </span>

                              <span className="cr-cell">
                                <Bi en="Company code" ar="رمز الشركة" />
                                <span dir="ltr">{c.companyCode}</span>
                              </span>

                              <span className="cr-cell">
                                <Bi en="Licence place" ar="مكان الترخيص" />
                                <span>{c.licensePlace || '—'}</span>
                                <Arabic>{c.licensePlaceAr}</Arabic>
                              </span>

                              <span className="cr-cell cr-cell--status">
                                <Bi en="Status" ar="الحالة" />
                                <span className="cr-chips">
                                  {isCompanyBlocked(c) ? (
                                    <Chip tone="red">Blocked</Chip>
                                  ) : c.companyStatus ? (
                                    <Chip tone={statusTone(c)}>
                                      {c.companyStatus}
                                    </Chip>
                                  ) : null}
                                  {isCompanyEligible(c) ? (
                                    <Chip tone="green">
                                      Eligible for Onboarding
                                    </Chip>
                                  ) : null}
                                  {done ||
                                  normalizedStatus(c.registrationStatus) ===
                                    'submitted' ? (
                                    <Chip tone="amber">
                                      Registration Submitted
                                    </Chip>
                                  ) : isRegistrationInProcess(c) ? (
                                    <Chip tone="amber">In Process</Chip>
                                  ) : c.registrationStatus ? (
                                    <Chip
                                      tone={registrationTone(
                                        c.registrationStatus
                                      )}
                                    >
                                      Registration:{' '}
                                      {humanize(c.registrationStatus)}
                                    </Chip>
                                  ) : null}
                                </span>
                                {reason ? (
                                  <span className="cr-reason">
                                    {isCompanyBlocked(c)
                                      ? 'This company is blocked from onboarding.'
                                      : reason}
                                  </span>
                                ) : null}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="cr-bar">
            <p aria-live="polite">
              {selection ? (
                <>
                  Selected: <strong>{selection.company.companyName}</strong>
                </>
              ) : (
                'Select a company to continue.'
              )}
            </p>
            <button
              type="button"
              className="cr-btn cr-btn--primary"
              disabled={!selection}
              onClick={goDetails}
            >
              Continue <ArrowRight aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {/* ---------------- Step 3: registrant + consent ---------------- */}
      {step === 'details' && selection && (
        <section aria-labelledby="cr-h">
          <header className="cr-head">
            <div>
              <h2 id="cr-h" ref={headingRef} tabIndex={-1}>
                Registering person &amp; consent
              </h2>
              <p className="cr-lead">
                Tell us who is submitting this registration on behalf of the
                owner.
              </p>
            </div>
          </header>

          <div className="cr-split">
            <form
              className="cr-card"
              onSubmit={submit}
              noValidate
              ref={formRef}
            >
              <label className="cr-check">
                <input
                  type="checkbox"
                  checked={sameAsOwner}
                  onChange={(e) => toggleSame(e.target.checked)}
                />
                <span>The registering person is the owner</span>
              </label>

              <Field id="cr-name" label="Full name" error={show('name')}>
                <input
                  id="cr-name"
                  className="cr-input"
                  autoComplete="name"
                  value={person.name}
                  readOnly={sameAsOwner}
                  onChange={(e) =>
                    setPerson((p) => ({ ...p, name: e.target.value }))
                  }
                  onBlur={() => touch('name')}
                  aria-invalid={Boolean(show('name'))}
                  aria-describedby="cr-name-msg"
                />
              </Field>

              <Field id="cr-p-eid" label="Emirates ID" error={show('eid')}>
                <input
                  id="cr-p-eid"
                  className="cr-input"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="784-YYYY-NNNNNNN-C"
                  value={formatEid(person.eid)}
                  readOnly={sameAsOwner}
                  onChange={(e) =>
                    setPerson((p) => ({
                      ...p,
                      eid: digitsOnly(e.target.value).slice(0, 15),
                    }))
                  }
                  onBlur={() => touch('eid')}
                  aria-invalid={Boolean(show('eid'))}
                  aria-describedby="cr-p-eid-msg"
                />
              </Field>

              <Field
                id="cr-mobile"
                label="Mobile number"
                error={show('mobile')}
                // hint="We’ll send registration updates to this number."
              >
                <div
                  className={`cr-phone${show('mobile') ? ' is-invalid' : ''}`}
                >
                  <span className="cr-phone-prefix" aria-hidden="true">
                    +971
                  </span>
                  <input
                    id="cr-mobile"
                    inputMode="tel"
                    autoComplete="tel-national"
                    placeholder="52 123 4567"
                    value={formatNationalMobile(person.mobile)}
                    onChange={(e) =>
                      setPerson((p) => ({
                        ...p,
                        mobile: toNationalMobile(e.target.value),
                      }))
                    }
                    onBlur={() => touch('mobile')}
                    aria-invalid={Boolean(show('mobile'))}
                    aria-describedby="cr-mobile-msg"
                  />
                </div>
              </Field>
              {/* <Field
                id="cr-p-email"
                label="Primary Email"
                error={show('email')}
              >
                <input
                  id="cr-p-email"
                  type="email"
                  className="cr-input"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="name@example.com"
                  value={person.email}
                  onChange={(e) =>
                    setPerson((p) => ({
                      ...p,
                      email: e.target.value.slice(0, 254),
                    }))
                  }
                  onBlur={() => {
                    setPerson((p) => ({ ...p, email: p.email.trim() }));
                    touch('email');
                  }}
                  aria-invalid={Boolean(show('email'))}
                  aria-describedby="cr-p-email-msg"
                />
              </Field> */}

              <div
                className={`cr-consent${show('consent') ? ' is-invalid' : ''}`}
              >
                <label className="cr-check">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => {
                      setConsent(e.target.checked);
                      touch('consent');
                    }}
                    aria-invalid={Boolean(show('consent'))}
                    aria-describedby="cr-consent-msg"
                  />
                  <span>
                    <strong>Owner consent</strong>
                    <span className="cr-consent-text">{CONSENT_TEXT}</span>
                  </span>
                </label>
                {show('consent') ? (
                  <p
                    className="cr-field-error"
                    id="cr-consent-msg"
                    role="alert"
                  >
                    {errors.consent}
                  </p>
                ) : null}
              </div>

              {submitError ? (
                <div className="cr-alert" role="alert">
                  <AlertCircle aria-hidden="true" />
                  <p>{submitError}</p>
                </div>
              ) : null}

              <div className="cr-actions">
                <button
                  type="button"
                  className="cr-btn cr-btn--ghost"
                  onClick={() => setStep('select')}
                  disabled={submitting}
                >
                  <ArrowLeft aria-hidden="true" /> Back
                </button>
                <button
                  type="submit"
                  className="cr-btn cr-btn--primary"
                  disabled={submitting}
                >
                  {submitting ? (
                    <>
                      <Loader2 className="cr-spin" aria-hidden="true" />{' '}
                      Submitting…
                    </>
                  ) : (
                    'Submit registration'
                  )}
                </button>
              </div>
            </form>

            <aside className="cr-card cr-summary" aria-label="Selected company">
              <p className="cr-owner-label">Registering</p>
              <p className="cr-company-name">{selection.company.companyName}</p>
              <Arabic>{selection.company.companyNameAr}</Arabic>
              <dl className="cr-facts cr-facts--stack">
                <Fact label="Licence no.">
                  {selection.company.licenseNumber}
                </Fact>
                <Fact label="Licence place">
                  {selection.company.licensePlace}
                </Fact>
                <Fact label="Company code">
                  {selection.company.companyCode}
                </Fact>
                <Fact label="Owner">{selection.owner.ownerName}</Fact>
                <Fact label="Owner Emirates ID">
                  {formatEid(selection.owner.emiratesID)}
                </Fact>
              </dl>
              <button
                type="button"
                className="cr-link"
                onClick={() => setStep('select')}
                disabled={submitting}
              >
                Choose a different company
              </button>
            </aside>
          </div>
        </section>
      )}

      {/* ---------------- Step 4: confirmation ---------------- */}
      {step === 'done' && last && (
        <section
          className="cr-card cr-card--narrow cr-done"
          aria-labelledby="cr-h"
        >
          <span className="cr-done-icon" aria-hidden="true">
            <CheckCircle2 />
          </span>
          <h2 id="cr-h" ref={headingRef} tabIndex={-1}>
            Registration submitted
          </h2>
          <p className="cr-lead">
            {last.result.message || 'Transaction successful'} for{' '}
            <strong>{last.company.companyName}</strong>.
          </p>

          <div className="cr-regno">
            <div>
              <p className="cr-owner-label">Registration number</p>
              <p className="cr-regno-value">
                {last.result.registrationNumber || '—'}
              </p>
            </div>
            {last.result.registrationNumber ? (
              <button
                type="button"
                className="cr-btn cr-btn--ghost"
                onClick={() => void copyNumber()}
              >
                {copied ? (
                  <Check aria-hidden="true" />
                ) : (
                  <Copy aria-hidden="true" />
                )}
                {copied ? 'Copied' : 'Copy'}
              </button>
            ) : null}
          </div>

          <dl className="cr-facts cr-facts--stack cr-receipt">
            <Fact label="Status">
              {last.result.registrationStatus ? (
                <Chip tone={registrationTone(last.result.registrationStatus)}>
                  {humanize(last.result.registrationStatus)}
                </Chip>
              ) : null}
            </Fact>
            <Fact label="Registration type">
              {last.result.registrationType}
            </Fact>
            <Fact label="Reference ID">{last.result.referenceId}</Fact>
            <Fact label="Submitted at">
              {formatTimestamp(last.submittedAt)}
            </Fact>
            <Fact label="WSI reference">{last.result.wsiRefNo}</Fact>
            <Fact label="Company">{last.company.companyName}</Fact>
            <Fact label="Licence no.">{last.company.licenseNumber}</Fact>
            <Fact label="Owner">{last.owner.ownerName}</Fact>
            <Fact label="Registered by">{last.person.name}</Fact>
            <Fact label="Mobile">{`+971 ${formatNationalMobile(last.person.mobile)}`}</Fact>
          </dl>

          <button
            type="button"
            className="cr-btn cr-btn--primary cr-btn--block cr-btn--pdf"
            onClick={savePdf}
          >
            <Download aria-hidden="true" /> Save to PDF
          </button>
          <p className="cr-field-hint cr-pdf-hint">
            In the print window, choose “Save as PDF”.
          </p>

          <PrintReceipt entry={last} />

          <div className="cr-actions cr-actions--center">
            <button
              type="button"
              className="cr-btn cr-btn--ghost"
              onClick={startOver}
            >
              New Emirates ID
            </button>
            <button
              type="button"
              className="cr-btn cr-btn--ghost"
              onClick={registerAnother}
            >
              Register another company <ArrowRight aria-hidden="true" />
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
