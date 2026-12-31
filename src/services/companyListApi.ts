/**
 * Company list management APIs: the companies under the signed-in user,
 * contact updates gated by an OTP challenge, and un-registration.
 *
 * Endpoints (all relative to the API base URL):
 *   GET    /v1/company/list?userId=...        → companies under the user
 *   POST   /v1/company/contact-otp            → request an OTP for a change
 *   POST   /v1/company/contact                → apply the verified change
 *   POST   /v1/company/unregister             → un-register a company
 */
import { apiClient, ApiError } from './apiClient';

/** Exact API response schema for one company. */
export interface Company {
  id: string | null;
  organizationCode: string;
  tradeNameEn: string;
  tradeNameAr: string;
  mohreRegistrationNumber: string;
  registrationAuthority: string;
  licensePlace: string;
  licenseNumber: string;
  /** e.g. 'APPROVED', 'PENDING', 'REJECTED' */
  onboardingStatus: string;
  /** e.g. 'ACTIVE', 'INACTIVE', 'SUSPENDED' */
  organizationStatus: string;
  primaryEmail: string;
  primaryPhone: string;
  ownerNameEn: string;
  ownerNameAr: string;
  registeredPersonName: string;
  registeredPersonMobile: string;
  /** ISO 8601 string */
  createdAt: string | null;
  wsiRegRef: string;
  orgRegUserId: string | null;
  companyAdmin: string;
}

/** Wrapper the API may use; raw arrays are also accepted. */
interface ListEnvelope {
  items?: Company[];
  companies?: Company[];
  data?: Company[];
}

function asArray(value: unknown): Company[] | null {
  if (Array.isArray(value)) return value as Company[];
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    for (const key of ['items', 'companies', 'data']) {
      if (Array.isArray(o[key])) return o[key] as Company[];
      const nested = o[key];
      if (
        nested &&
        typeof nested === 'object' &&
        Array.isArray((nested as Record<string, unknown>).data)
      ) {
        return (nested as { data: Company[] }).data;
      }
    }
    return null;
  }
  return null;
}

/** List of the user's companies; empty list when the backend has none. */
export async function listCompanies(userId: string): Promise<Company[]> {
  const raw = await apiClient.post<ListEnvelope | Company[]>(
    '/v1/company/listing',
    { user_id: userId }
  );
  console.log(raw.data);
  const companies = asArray(raw.data);
  if (!companies) {
    throw new ApiError(
      raw.status,
      raw.data,
      'The company list service returned an unexpected response.'
    );
  }
  return companies;
}

/* ------------------------------------------------------------------ */
/* Contact update — OTP verified                                       */
/* ------------------------------------------------------------------ */

export type ContactChannel = 'email' | 'phone';

export interface ContactOtpChallenge {
  destinationMasked: string;
  expiresInSec: number;
  resendInSec: number;
  requestId: string;
  /** Demo mode only — the backend returns this in live mode. */
  devOtp?: string;
}

/** Requests an OTP to authorise a contact change for one company. */
export async function requestContactOtp(input: {
  company: Company;
  channel: ContactChannel;
  newValue: string;
}): Promise<ContactOtpChallenge> {
  const requestId = crypto.randomUUID();
  const response = await apiClient.post<{
    destinationMasked?: string;
    destination_masked?: string;
    expires_in?: number;
    expiresInSec?: number;
    resend_in?: number;
    resendInSec?: number;
    request_id?: string;
    requestId?: string;
    dev_otp?: string;
  }>('/v1/company/contact-otp', {
    organizationCode: input.company.organizationCode,
    channel: input.channel,
    newValue:
      input.channel === 'email' ? input.newValue.trim() : input.newValue,
    request_id: requestId,
  });
  if (response.status < 200 || response.status >= 300) {
    throw new ApiError(
      response.status,
      response.data,
      'We could not send the verification code. Try again.'
    );
  }
  const body = (response.data ?? {}) as Record<string, unknown>;
  return {
    destinationMasked:
      (body.destinationMasked as string) ??
      (body.destination_masked as string) ??
      maskContact(input.newValue, input.channel),
    expiresInSec: Number(body.expiresInSec ?? body.expires_in ?? 300),
    resendInSec: Number(body.resendInSec ?? body.resend_in ?? 30),
    requestId:
      (body.requestId as string) ?? (body.request_id as string) ?? requestId,
    devOtp: (body.dev_otp as string) ?? undefined,
  };
}

/** Applies the OTP-verified contact change for one company. */
export async function applyContactUpdate(input: {
  company: Company;
  channel: ContactChannel;
  newValue: string;
  code: string;
  requestId: string;
}): Promise<Company> {
  const response = await apiClient.post<Company | { company?: Company }>(
    '/v1/company/contact',
    {
      organizationCode: input.company.organizationCode,
      channel: input.channel,
      newValue: input.newValue,
      otp: input.code,
      request_id: input.requestId,
    }
  );
  if (response.status < 200 || response.status < 0 || response.status >= 300) {
    throw new ApiError(
      response.status,
      response.data,
      'The code was not accepted. Check it and try again.'
    );
  }
  const body = (response.data ?? {}) as Record<string, unknown>;
  const updated = (body.company as Company | undefined) ?? null;
  if (updated) return updated;
  // No updated entity returned — mutate the local copy.
  return {
    ...input.company,
    primaryEmail:
      input.channel === 'email'
        ? input.newValue.trim()
        : input.company.primaryEmail,
    primaryPhone:
      input.channel === 'phone' ? input.newValue : input.company.primaryPhone,
  };
}

/** Submits the un-registration request for one company. */
export async function unregisterCompany(
  company: Company
): Promise<{ referenceId: string }> {
  const response = await apiClient.post<{
    referenceId?: string;
    reference_id?: string;
  }>('/v1/company/unregister', {
    organizationCode: company.organizationCode,
    mohreRegistrationNumber: company.mohreRegistrationNumber,
  });
  if (response.status < 200 || response.status >= 300) {
    throw new ApiError(
      response.status,
      response.data,
      'We could not submit the un-registration. Try again.'
    );
  }
  const body = (response.data ?? {}) as Record<string, unknown>;
  return {
    referenceId:
      (body.referenceId as string) ?? (body.reference_id as string) ?? '',
  };
}

/** Masks a contact for display in the OTP step ("j***@d…", "+971 5• ••• 789"). */
export function maskContact(value: string, channel: ContactChannel): string {
  if (channel === 'email') {
    const [user, domain] = value.split('@');
    if (!user || !domain) return '•••';
    return `${user.slice(0, 1)}${'•'.repeat(Math.max(user.length - 1, 1))}@${domain.slice(0, 1)}${'•'.repeat(Math.max(domain.length - 1, 3))}${domain.slice(-3)}`;
  }
  const digits = value.replace(/\D/g, '');
  const tail = digits.slice(-3);
  return `+971 •• ••• ${tail}`;
}
