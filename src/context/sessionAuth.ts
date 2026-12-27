import {
  authenticateUser,
  createLoginDeviceProof,
  normalizeFullAccessToken,
  type EnrollmentReason,
} from '../services/authApi';
import type { OrganizationSummary } from '../types/login';
import type { UserSession } from '../services/userSessionStore';
import { notify } from '../services';

export const ORGANISATION_PICKER_PATH = '/organisation-picker';

/** Routing decision matrix applied immediately after a successful login. */
export function resolvePostLoginPath(
  organizations: OrganizationSummary[] | null,
  selected: OrganizationSummary | null
): '/dashboard' | '/organisation-picker' {
  if (!organizations || organizations.length === 0) return '/dashboard';
  if (organizations.length === 1 && selected) return '/dashboard';
  if (selected) return '/dashboard';
  return ORGANISATION_PICKER_PATH;
}

/** Select an active default organisation when one is available. */
export function pickInitialOrganization(
  organizations: OrganizationSummary[] | null
): OrganizationSummary | null {
  if (!organizations || organizations.length === 0) return null;
  if (organizations.length === 1)
    return organizations[0].status === 'ACTIVE' ? organizations[0] : null;
  return (
    organizations.find(
      (organization) =>
        organization.isDefault && organization.status === 'ACTIVE'
    ) ?? null
  );
}

/** Submits credentials and maps the backend response into a UserSession. */
export async function signInWithCredentials(
  email: string,
  password: string,
  captchaToken: string,
  clientSessionId: string
): Promise<
  | { kind: 'authenticated'; session: UserSession }
  | {
      kind: 'otp_required';
      email: string;
      clientSessionId: string;
      preAuthToken: string;
      enrollmentReason: EnrollmentReason;
      user: UserSession['user'];
      organizations: UserSession['organizations'];
    }
> {
  const proof = await createLoginDeviceProof(email, clientSessionId);
  const response = await authenticateUser(
    email,
    password,
    captchaToken,
    clientSessionId,
    proof
  );
  console.log(response);
  if (response.status === 200 && 'token' in response.data) {
    return {
      kind: 'authenticated',
      session: {
        user: response.data.user,
        organizations: response.data.organizations,
        selectedOrganization: null,
        token: normalizeFullAccessToken(response.data.token),
      },
    };
  }
  if (
    response.status === 202 &&
    'pre_auth_token' in response.data &&
    response.data.pre_auth_token
  ) {
    return {
      kind: 'otp_required',
      email,
      clientSessionId,
      preAuthToken: response.data.pre_auth_token,
      enrollmentReason: response.data.enrollment_reason,
      user: response.data.user,
      organizations: response.data.organizations,
    };
  }
  const msg =
    'detail' in response.data && response.data.detail
      ? String(response.data.detail)
      : 'Unable to authenticate, Please try again !';
  notify.error(msg, { reportable: false });
  throw new Error(
    'The login response did not match the authentication contract.'
  );
}
