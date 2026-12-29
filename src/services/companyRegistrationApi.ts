import { apiClient } from './apiClient';
import { notify } from './notificationService';
import { loadUserSession } from './userSessionStore';
import { notificationApi } from './notificationBuilderApi';
/* ------------------------------------------------------------------ */
/* Endpoints + transport                                               */
/* ------------------------------------------------------------------ */

export class ApiError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

/* ------------------------------------------------------------------ */
/* Response types                                                      */
/* ------------------------------------------------------------------ */

export interface CompanyRecord {
  companyCode: number;
  companyName: string;
  companyNameAr?: string | null;
  companyStatusCode?: number | null;
  companyStatus?: string | null;
  companyStatusAr?: string | null;
  licenseNumber?: string | null;
  licensePlace?: string | null;
  licensePlaceAr?: string | null;
  registrationStatus?: string | null;
}

export interface OwnerItem {
  unifiedNumber?: string | null;
  ownerName: string;
  ownerNameAr?: string | null;
  passportNo?: string | null;
  emiratesID: string;
  personCode: string;
  isCompanyEmployer?: boolean | null;
  isDomesticEmployer?: boolean | null;
  company: CompanyRecord[];
}

interface Status {
  responseCode?: string;
  responseMessage?: string;
}

interface InnerResponse {
  message?: string;
  statusCode?: boolean;
  errors?: unknown;
  referenceId?: string | null;
}

interface Envelope<I> {
  responseDetail?: {
    respStat?: Status & { wsiRefNo?: string };
    responseList?: {
      response?: {
        respStat?: Status;
        respData?: { response?: InnerResponse; items?: I[] | null };
      };
    };
  };
}

export interface RegistrationItem {
  unifiedNumber?: string | null;
  emiratesID?: string | null;
  registrationStatus?: string | null;
  registrationNumber?: string | null;
  registrationType?: string | null;
}

/* ------------------------------------------------------------------ */
/* Envelope handling                                                   */
/* ------------------------------------------------------------------ */

const errorText = (e: unknown): string | null => {
  if (!e) return null;
  if (typeof e === 'string') return e;
  if (Array.isArray(e))
    return e.map(errorText).filter(Boolean).join(' ') || null;
  if (typeof e === 'object') {
    const o = e as Record<string, unknown>;
    return errorText(o.message ?? o.description ?? o.error);
  }
  return null;
};

/** Both the gateway status and the business status must be "000". */
function unwrap<I>(raw: Envelope<I>, fallback: string) {
  const outer = raw.responseDetail?.respStat;
  if (outer?.responseCode !== '000') {
    throw new ApiError(outer?.responseMessage || fallback, outer?.responseCode);
  }
  const inner = raw.responseDetail?.responseList?.response;
  const data = inner?.respData;
  if (
    inner?.respStat?.responseCode !== '000' ||
    data?.response?.statusCode === false
  ) {
    throw new ApiError(
      errorText(data?.response?.errors) ||
        data?.response?.message ||
        inner?.respStat?.responseMessage ||
        fallback,
      inner?.respStat?.responseCode
    );
  }
  return {
    wsiRefNo: outer.wsiRefNo ?? '',
    referenceId: data?.response?.referenceId ?? '',
    message: data?.response?.message ?? inner?.respStat?.responseMessage ?? '',
    items: data?.items ?? [],
  };
}

/* ------------------------------------------------------------------ */
/* Lookup                                                              */
/* ------------------------------------------------------------------ */

export interface LookupResult {
  wsiRefNo: string;
  owners: OwnerItem[];
}

export async function lookupCompanies(
  emiratesID: string
): Promise<LookupResult> {
  const raw = await apiClient.post<Envelope<OwnerItem>>(
    '/v1/company/registration/list',
    {
      emiratesID,
    }
  );
  console.log(raw.data);
  const { wsiRefNo, items } = unwrap(
    raw.data,
    "We couldn't look up this Emirates ID."
  );
  const owners = items
    .map((o) => ({ ...o, company: o.company ?? [] }))
    .filter((o) => o.company.length > 0);
  if (owners.length === 0) {
    throw new ApiError(
      'No companies were found for this Emirates ID.',
      'NO_DATA'
    );
  }
  return { wsiRefNo, owners };
}

/* ------------------------------------------------------------------ */
/* Register                                                            */
/* ------------------------------------------------------------------ */

export interface RegisteringPerson {
  name: string;
  /** 15 digits, no separators. */
  eid: string;
  /** 9 national digits starting with 5 (no country code, no leading 0). */
  mobile: string;
}

export interface RegistrationRequest {
  wsiPayload: {
    webServiceData: {
      companyCode: number;
      licensePlace?: string | null;
      companyNameAr?: string | null;
      registeringPersonMobile: string;
      companyName: string;
      personCode: string;
      registeringPersonName: string;
      ownerName: string;
      licensePlaceAr?: string | null;
      emiratesID: string;
      licenseNumber?: string | null;
      ownerNameAr?: string | null;
      ownerConsent: true;
      registeringPersonEIDA: string;
    };
  };
  ownerInfo: {
    unifiedNumber?: string | null;
    ownerName: string;
    ownerNameAr?: string | null;
    passportNo?: string | null;
    emiratesID: string;
    personCode: string;
    isCompanyEmployer?: boolean | null;
    isDomesticEmployer?: boolean | null;
  };
  regPerson: {
    name: string | null;
    eid: string | null;
    mobile: string | null;
    email: string | null;
  };
}

/** Email of the signed-in user, read straight from the persisted session. */
export async function getCurrentUserEmail(): Promise<string | null> {
  const session = await loadUserSession();
  return session?.user.email ?? null;
}

export function buildRegistrationPayload(
  owner: OwnerItem,
  company: CompanyRecord,
  person: RegisteringPerson,
  userEmail: string | null
): RegistrationRequest {
  return {
    wsiPayload: {
      webServiceData: {
        companyCode: company.companyCode,
        licensePlace: company.licensePlace,
        companyNameAr: company.companyNameAr,
        registeringPersonMobile: `971${person.mobile}`,
        companyName: company.companyName,
        personCode: owner.personCode,
        registeringPersonName: person.name.trim(),
        ownerName: owner.ownerName,
        licensePlaceAr: company.licensePlaceAr,
        emiratesID: owner.emiratesID,
        licenseNumber: company.licenseNumber,
        ownerNameAr: owner.ownerNameAr,
        ownerConsent: true,
        registeringPersonEIDA: person.eid,
      },
    },
    ownerInfo: {
      unifiedNumber: owner.unifiedNumber,
      ownerName: owner.ownerName,
      ownerNameAr: owner.ownerNameAr,
      passportNo: owner.passportNo,
      emiratesID: owner.emiratesID,
      personCode: owner.personCode,
      isCompanyEmployer: owner.isCompanyEmployer,
      isDomesticEmployer: owner.isDomesticEmployer,
    },
    regPerson: {
      name: person.name,
      eid: person.eid,
      mobile: person.mobile,
      email: userEmail,
    },
  };
}

export interface RegistrationResult {
  wsiRefNo: string;
  referenceId: string;
  message: string;
  registrationNumber: string;
  registrationStatus: string;
  registrationType: string;
}

export async function registerCompany(
  payload: RegistrationRequest
): Promise<RegistrationResult> {
  const raw = await apiClient.post<Envelope<RegistrationItem>>(
    '/v1/company/registration/doRegister',
    payload
  );
  if (raw.status === 200) {
    notify.success('MoHRE onbaording request submitted.');
  } else {
    notify.error("We couldn't submit this registration.");
  }
  const { wsiRefNo, referenceId, message, items } = unwrap(
    raw.data,
    "We couldn't submit this registration."
  );
  const item = items[0];
  return {
    wsiRefNo,
    referenceId,
    message,
    registrationNumber: item?.registrationNumber ?? '',
    registrationStatus: item?.registrationStatus ?? '',
    registrationType: item?.registrationType ?? '',
  };
}

/* ------------------------------------------------------------------ */
/* Receipt notification                                                */
/* ------------------------------------------------------------------ */

const RECEIPT_TEMPLATE_CODE = 'tmpl_0006';

export interface ReceiptNotificationParams {
  fullName: string;
  reference: string;
  /** Base64 receipt PDF (no data: prefix). */
  attachmentBase64: string;
  /** Signed-in user's email — the notification recipient. */
  recipientEmail: string;
}

/**
 * Renders the receipt template through the notification render API and submits
 * the result with the Base64 receipt PDF attached. Fire-and-forget from the
 * caller's perspective: failures are logged, never surfaced as a blocking
 * error, because the registration itself already succeeded.
 */
export async function sendReceiptNotification(
  params: ReceiptNotificationParams
): Promise<void> {
  try {
    const session = await loadUserSession();
    const rendered = await notificationApi.renderTemplate(
      RECEIPT_TEMPLATE_CODE,
      session?.selectedOrganization?.id ?? '',
      {
        fullName: params.fullName,
        reference: params.reference,
      },
      'EMAIL'
    );
    console.log({
      templateCode: RECEIPT_TEMPLATE_CODE,
      channel: rendered.channel,
      subject: rendered.subject,
      htmlBody: rendered.htmlBody,
      textBody: rendered.textBody,
      recipient: params.recipientEmail,
      attachments: [
        {
          filename: `Registration-Receipt-${params.reference}.pdf`,
          contentType: 'application/pdf',
          contentBase64: params.attachmentBase64,
        },
      ],
    });
    const sent = await apiClient.post('/v1/notifications/send', {
      templateCode: RECEIPT_TEMPLATE_CODE,
      channel: rendered.channel,
      subject: rendered.subject,
      htmlBody: rendered.htmlBody,
      textBody: rendered.textBody,
      recipient: params.recipientEmail,
      attachments: [
        {
          filename: `Registration-Receipt-${params.reference}.pdf`,
          contentType: 'application/pdf',
          contentBase64: params.attachmentBase64,
        },
      ],
    });

    if (sent.status < 200 || sent.status >= 300) {
      throw new ApiError(
        `Receipt notification API returned HTTP ${sent.status}.`,
        String(sent.status)
      );
    }
  } catch (error) {
    console.error('Receipt notification failed:', error);
  }
}

/* ------------------------------------------------------------------ */
/* Input helpers + validators                                          */
/* ------------------------------------------------------------------ */

export const digitsOnly = (s: string) => s.replace(/\D/g, '');

/** 784-YYYY-NNNNNNN-C */
export function formatEid(value: string): string {
  const d = digitsOnly(value).slice(0, 15);
  return [d.slice(0, 3), d.slice(3, 7), d.slice(7, 14), d.slice(14, 15)]
    .filter(Boolean)
    .join('-');
}

/** Luhn mod-10 over all digits, including the final check digit. */
export function passesLuhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

export const hasEidFormat = (digits: string) => /^784\d{12}$/.test(digits);

/**
 * Format is always checked. The check digit is checked only when
 * `enforceChecksum` is true (driven by the `emiratesIdChecksum` feature flag),
 * so UAT can use dummy numbers while production rejects typos.
 */
export const isValidEid = (digits: string, enforceChecksum = false) =>
  hasEidFormat(digits) && (!enforceChecksum || passesLuhn(digits));

/** Empty string when valid, otherwise the message to show the user. */
export function getEidError(digits: string, enforceChecksum: boolean): string {
  if (!hasEidFormat(digits)) {
    return 'Enter a valid 15-digit Emirates ID starting with 784.';
  }
  if (enforceChecksum && !passesLuhn(digits)) {
    return 'This Emirates ID doesn’t look right. Check the number and try again.';
  }
  return '';
}

/** Accepts 05x…, 5x…, 971…, 00971… and returns 9 national digits at most. */
export function toNationalMobile(input: string): string {
  let d = digitsOnly(input);
  if (d.startsWith('00971')) d = d.slice(5);
  else if (d.startsWith('971')) d = d.slice(3);
  if (d.startsWith('0')) d = d.slice(1);
  return d.slice(0, 9);
}

export const isValidMobile = (national: string) => /^5\d{8}$/.test(national);

/** 52 743 7352 */
export const formatNationalMobile = (national: string) =>
  [national.slice(0, 2), national.slice(2, 5), national.slice(5, 9)]
    .filter(Boolean)
    .join(' ');

export const isValidName = (name: string) =>
  /^[\p{L}][\p{L}\s.'-]{2,}$/u.test(name.trim());
