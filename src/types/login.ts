import type { AppUser } from './session';

export interface OrganizationSummary {
  id: string;
  code: string;
  name: string;
  onboardingStatus: string;
  status: string; // e.g. 'ACTIVE', 'PENDING', 'SUSPENDED'
  isDefault: boolean;
}

export interface SessionUser extends AppUser {
  displayName: string;
  mobileNumber: string | null;
  mobileVerified: boolean;
  preferredLanguage: string;
  role: string;
  isPortalAdmin: boolean;
  primaryOrganizationId: string | null;
  requiresPasswordChange: boolean;
  canOnboardCompany: boolean;
}

export interface SessionToken {
  tokenType: 'Bearer';
  accessToken: string;
  expiresIn: number;
  expiresAt: string;
  refreshToken?: string;
}

/** Full-access response schema shared by successful password and OTP login. */
export interface LoginResponse {
  user: SessionUser;
  organizations: OrganizationSummary[] | null;
  token: SessionToken;
}
