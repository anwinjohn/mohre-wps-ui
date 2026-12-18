export type OnboardingStep =
  | 'identity'
  | 'verify-email'
  | 'mobile'
  | 'verify-mobile'
  | 'company'
  | 'review'
  | 'submitted';

export type OtpChannel = 'email' | 'phone';

export const STEP_LABELS = [
  'Your details',
  'Verify email',
  'Mobile number',
  'Verify mobile',
  'Company details',
  'Review',
] as const;

export const STEP_NUMBER: Record<OnboardingStep, number> = {
  identity: 1,
  'verify-email': 2,
  mobile: 3,
  'verify-mobile': 4,
  company: 5,
  review: 6,
  submitted: 6,
};

export type CompanyDetails = {
  legalName: string;
  tradeLicenseNo: string;
  emirate: string;
  mohreEstablishmentId: string;
  signatoryRole: string;
};

/** What the server returns about a draft. Never contains the password or OTPs. */
export type DraftSnapshot = {
  draftId: string;
  step: OnboardingStep; // first incomplete step, derived by the server
  fullName: string;
  email: string;
  phone?: string; // E.164
  emailVerified: boolean;
  phoneVerified: boolean;
  company: Partial<CompanyDetails>;
  reference?: string; // set once submitted
  updatedAt: number;
  expiresAt: number;
};

export type OtpChallenge = {
  requestId?: string;
  destinationMasked: string;
  expiresInSec: number;
  resendInSec: number; // cooldown before the next send is allowed
  sendsRemaining: number; // further sends still allowed in the current window
  maxSends: number;
};
export type IssuedChallenge = OtpChallenge & { issuedAt: number };

export type CaptchaChallenge = {
  challengeId: string;
  image: string; // data: URI or URL
  length: number;
};
