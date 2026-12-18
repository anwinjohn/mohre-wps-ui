import type { CompanyDetails } from '../types/onboarding';

/* ---------- email ---------- */
export const normalizeEmail = (v: string) => v.trim().toLowerCase();
export const isEmail = (v: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizeEmail(v));
export const maskEmail = (email: string) => {
  const [user = '', domain = ''] = email.split('@');
  return `${user.charAt(0)}•••@${domain}`;
};

/* ---------- UAE mobile ---------- */
// Accepts 05XXXXXXXX, 5XXXXXXXX, +9715XXXXXXXX, 009715XXXXXXXX, 9715XXXXXXXX.
// Allowed operator prefixes (50, 52, 54, 55, 56, 58) are configurable here.
const UAE_MOBILE = /^(?:\+971|00971|971|0)?(5[024568]\d{7})$/;

/** Returns E.164 (+9715XXXXXXXX) or null when not a valid UAE mobile. */
export function normalizeUaeMobile(input: string): string | null {
  const m = UAE_MOBILE.exec(input.replace(/[\s\-().]/g, ''));
  return m ? `971${m[1]}` : null;
}
export const formatPhone = (e164: string) =>
  `971 ${e164.slice(4, 6)} ${e164.slice(6, 9)} ${e164.slice(9)}`;
export const maskPhone = (e164: string) =>
  `971 ${e164[4]}• ••• ${e164.slice(-4)}`;

/* ---------- password ---------- */
export const passwordChecks = (pw: string) => [
  { label: 'at least 10 characters', ok: pw.length >= 10 },
  {
    label: 'upper and lower case letters',
    ok: /[a-z]/.test(pw) && /[A-Z]/.test(pw),
  },
  { label: 'a number', ok: /\d/.test(pw) },
  { label: 'a symbol', ok: /[^A-Za-z0-9]/.test(pw) },
];

/* ---------- company ---------- */
export const EMIRATES = [
  'Abu Dhabi',
  'Dubai',
  'Sharjah',
  'Ajman',
  'Umm Al Quwain',
  'Ras Al Khaimah',
  'Fujairah',
] as const;
export const SIGNATORY_ROLES = [
  'Owner or partner',
  'PRO',
  'HR manager',
  'Finance manager',
  'Other authorized signatory',
] as const;

export const COMPANY_LABELS: Record<keyof CompanyDetails, string> = {
  legalName: 'Legal company name',
  tradeLicenseNo: 'Trade license number',
  emirate: 'Emirate',
  mohreEstablishmentId: 'MoHRE establishment ID',
  signatoryRole: 'Your role at the company',
};

// Placeholder pattern for the trade license: replace with the authority's real format.
const LICENSE_RE = /^[A-Za-z0-9\-/]{4,24}$/;
/** MoHRE establishment ID: alphanumeric, 2 to 50 characters. */
export const MOHRE_ID_RE = /^[A-Za-z0-9]{2,50}$/;

export type CompanyErrors = Partial<Record<keyof CompanyDetails, string>>;

export function validateCompany(c: Partial<CompanyDetails>): CompanyErrors {
  const v = (k: keyof CompanyDetails) => (c[k] ?? '').trim();
  const e: CompanyErrors = {};
  if (v('legalName').length < 3) e.legalName = 'Enter the legal company name.';
  if (!LICENSE_RE.test(v('tradeLicenseNo')))
    e.tradeLicenseNo = 'Enter a valid trade license number.';
  if (!v('emirate')) e.emirate = 'Select an emirate.';
  if (!MOHRE_ID_RE.test(v('mohreEstablishmentId')))
    e.mohreEstablishmentId =
      'Enter 2 to 50 letters or numbers, with no spaces or symbols.';
  if (!v('signatoryRole')) e.signatoryRole = 'Select your role.';
  return e;
}
