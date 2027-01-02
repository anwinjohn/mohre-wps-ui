import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Mail,
  LockKeyhole,
  Eye,
  EyeOff,
  Headset,
  UserPlus,
} from 'lucide-react';
import BrandMark from './BrandMark';
import Captcha from './Captcha';
import OnboardingWizard from './OnboardingWizard';
import { draftStore } from '../../services/onboardingApi';
import { isEmail, normalizeEmail } from '../../services/validation';
import type { LoginMode } from '../../types/session';
import PasswordResetModal from './PasswordResetModal';
import OtpInput from './OtpInput';
import { errMsg } from './fieldUtils';

type LoginPanelProps = {
  /** `captchaToken` is the single-use proof the backend must re-verify. */
  onLogin: (
    email: string,
    password: string,
    captchaToken?: string
  ) => void | Promise<void>;
  /** Contextual notice shown above the form (e.g. signed out due to inactivity). */
  notice?: string;
  otpChallenge?: { enrollmentReason: 'NEW_DEVICE_OTP' | 'GEO_STEP_UP' } | null;
  onVerifyOtp?: (code: string) => Promise<void>;
  onCancelOtp?: () => void;
};

export default function LoginPanel({
  onLogin,
  notice,
  otpChallenge,
  onVerifyOtp,
  onCancelOtp,
}: LoginPanelProps) {
  const [mode, setMode] = useState<LoginMode>('login');
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [captchaValue, setCaptchaValue] = useState('');
  const [captchaValid, setCaptchaValid] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaReset, setCaptchaReset] = useState(0);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [hasDraft, setHasDraft] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpError, setOtpError] = useState('');
  const [otpSubmitting, setOtpSubmitting] = useState(false);

  const handleCaptchaValid = useCallback((valid: boolean, token?: string) => {
    setCaptchaValid(valid);
    setCaptchaToken(valid ? (token ?? '') : '');
  }, []);

  useEffect(() => {
    let live = true;
    void draftStore.read().then((id) => live && setHasDraft(!!id)).catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const emailInvalid = touched.email && !isEmail(email);
  const passwordInvalid = touched.password && !password;
  const resetCaptcha = () => setCaptchaReset((n) => n + 1);
  const blur = (key: string) => () =>
    setTouched((t) => ({ ...t, [key]: true }));

  const openOnboarding = () => {
    setMode('onboarding');
    setMessage('');
  };
  const leaveOnboarding = (note?: string) => {
    setMode('login');
    setMessage(note ?? '');
    setTouched({});
    void draftStore.read().then((id) => setHasDraft(!!id)).catch(() => setHasDraft(false));
    resetCaptcha();
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setTouched({ email: true, password: true });
    if (!captchaValid || !isEmail(email) || !password) return;
    setSubmitting(true);
    setMessage('');
    try {
      await onLogin(normalizeEmail(email), password, captchaToken);
      setPassword('');
    } catch (error) {
      setPassword('');
      setMessage(
        error instanceof Error && error.name === 'OtpServiceError'
          ? errMsg(error)
          : 'We could not sign you in. Check your email and password, then try again.'
      );
      resetCaptcha();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      className="auth-side"
      aria-label={mode === 'login' ? 'Sign in' : 'Create account'}
    >
      <div className="auth-card">
        <header className="brand">
          <BrandMark />
          <div>
            <div className="brand-name">Payroll Connect</div>
            <div className="brand-tagline">
              Bridging Enterprises &amp; Payroll Services
            </div>
          </div>
        </header>
        <div className="brand-rule" />

        {mode === 'onboarding' ? (
          <OnboardingWizard onExit={leaveOnboarding} />
        ) : otpChallenge ? (
          <section aria-labelledby="login-otp-heading">
            <h1 className="auth-heading" id="login-otp-heading">
              Verify your sign-in
            </h1>
            <p className="intro">
              {otpChallenge.enrollmentReason === 'NEW_DEVICE_OTP'
                ? 'Enter the one-time code to confirm this new device.'
                : 'Enter the one-time code to complete this additional security check.'}
            </p>
            <OtpInput
              value={otpCode}
              onChange={(value) => {
                setOtpCode(value);
                setOtpError('');
              }}
              disabled={otpSubmitting}
              invalid={Boolean(otpError)}
              describedBy={otpError ? 'login-otp-error' : undefined}
            />
            {otpError && (
              <p className="field-error" id="login-otp-error" role="alert">
                {otpError}
              </p>
            )}
            <button
              className="primary-button"
              type="button"
              disabled={otpCode.length !== 6 || otpSubmitting}
              onClick={() => {
                if (!onVerifyOtp) return;
                setOtpSubmitting(true);
                void onVerifyOtp(otpCode)
                  .catch((error: unknown) => {
                    setOtpError(errMsg(error));
                    setOtpCode('');
                  })
                  .finally(() => setOtpSubmitting(false));
              }}
            >
              {otpSubmitting ? 'Verifying…' : 'Verify code'}
            </button>
            <button
              className="text-link"
              type="button"
              disabled={otpSubmitting}
              onClick={() => {
                setOtpCode('');
                setOtpError('');
                onCancelOtp?.();
              }}
            >
              Return to login
            </button>
          </section>
        ) : (
          <>
            <h1 className="auth-heading">Welcome Back</h1>
            <p className="intro">
              Log in to track salary processing and access MoHRE services.
            </p>

            {notice && (
              <p className="form-message" role="status">
                {notice}
              </p>
 )}

            <form autoComplete="off" onSubmit={submit} noValidate>
              <label className={`field${emailInvalid ? ' is-invalid' : ''}`}>
                <Mail aria-hidden="true" />
                <input
                  type="email"
                  value={email}
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    setEmail(e.target.value)
                  }
                  onBlur={blur('email')}
                  placeholder="admin@company.com"
                  aria-label="Registered email address"
                  aria-invalid={!!emailInvalid}
                  aria-describedby={
                    emailInvalid ? 'login-email-err' : undefined
                  }
                  autoComplete="off"
                  required
                />
              </label>
              {emailInvalid && (
                <p className="field-error" id="login-email-err" role="alert">
                  Enter a valid email address.
                </p>
              )}

              <label className={`field${passwordInvalid ? ' is-invalid' : ''}`}>
                <LockKeyhole aria-hidden="true" />
                <input
                  value={password}
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    setPassword(e.target.value)
                  }
                  onBlur={blur('password')}
                  placeholder="Password"
                  aria-label="Password"
                  aria-invalid={!!passwordInvalid}
                  aria-describedby={
                    passwordInvalid ? 'login-password-err' : undefined
                  }
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                />
                <button
                  className="icon-button"
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <Eye /> : <EyeOff />}
                </button>
              </label>
              {passwordInvalid && (
                <p className="field-error" id="login-password-err" role="alert">
                  Enter your password.
                </p>
              )}

              <div className="form-options">
                <button
                  className="text-link"
                  type="button"
                  onClick={() => setResetOpen(true)}
                >
                  Forgot Password?
                </button>
              </div>

              <Captcha
                value={captchaValue}
                onChange={setCaptchaValue}
                onValidChange={handleCaptchaValid}
                resetKey={captchaReset}
              />

              <button
                className="primary-button"
                type="submit"
                disabled={!captchaValid || submitting}
              >
                {submitting ? 'Signing in…' : 'Login'}
              </button>
            </form>

            {message && (
              <p className="form-message" role="status">
                {message}
              </p>
            )}

            <div className="or-divider">
              <span />
              or
              <span />
            </div>
            <button
              className="register-button"
              type="button"
              onClick={openOnboarding}
            >
              <UserPlus size={22} aria-hidden="true" /> Create Your Account
            </button>
            {hasDraft && (
              <button
                className="text-link wiz-link wiz-center"
                type="button"
                onClick={openOnboarding}
              >
                Continue your registration
              </button>
            )}
          </>
        )}
        {resetOpen && (
          <PasswordResetModal
            initialEmail={email}
            onClose={() => setResetOpen(false)}
          />
        )}
        <div className="support">
          <Headset size={22} aria-hidden="true" />
          <span>
            Need Help? <a href="mailto:support@example.com">Contact Support</a>
          </span>
        </div>
      </div>

      <div className="auth-wave" aria-hidden="true">
        <svg viewBox="0 0 700 150" preserveAspectRatio="none">
          <path d="M0 45Q150 0 310 62T700 48V150H0Z" fill="#d3f3f1" />
          <path d="M0 85Q170 25 350 95T700 70V150H0Z" fill="#8fdcd9" />
        </svg>
      </div>
    </section>
  );
}
