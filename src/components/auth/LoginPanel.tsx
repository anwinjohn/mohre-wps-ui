import { useState } from 'react';
import {
  Mail,
  LockKeyhole,
  Eye,
  EyeOff,
  Headset,
  Building2,
  UserPlus,
  ShieldCheck,
  ChevronLeft,
} from 'lucide-react';
import BrandMark from './BrandMark';
import Captcha from './Captcha';
import type { LoginMode } from '../../types/session';

type LoginPanelProps = {
  onLogin: (email: string, password: string) => void | Promise<void>;
};

type FormState = {
  email: string;
  password: string;
  company: string;
  contact: string;
};

export default function LoginPanel({ onLogin }: LoginPanelProps) {
  const [mode, setMode] = useState<LoginMode>('login');
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState<FormState>({
    email: '',
    password: '',
    company: '',
    contact: '',
  });
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [captchaValue, setCaptchaValue] = useState('');
  const [captchaValid, setCaptchaValid] = useState(false);
  const [captchaReset, setCaptchaReset] = useState(0);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const update =
    (key: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((old) => ({ ...old, [key]: e.target.value }));

  const blur = (key: string) => () =>
    setTouched((t) => ({ ...t, [key]: true }));

  const emailInvalid = touched.email && !/^\S+@\S+\.\S+$/.test(form.email);
  const passwordInvalid = touched.password && !form.password;
  const resetCaptcha = () => setCaptchaReset((n) => n + 1);

  const switchMode = (next: LoginMode) => {
    setMode(next);
    setMessage('');
    setTouched({});
    resetCaptcha();
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setTouched({ email: true, password: true });
    const validEmail = /^\S+@\S+\.\S+$/.test(form.email);
    if (!captchaValid || !validEmail || (mode === 'login' && !form.password))
      return;
    if (mode === 'login') {
      setSubmitting(true);
      setMessage('');
      try {
        await onLogin(form.email, form.password);
      } catch {
        setMessage('We could not sign you in. Please try again.');
        resetCaptcha();
      } finally {
        setSubmitting(false);
      }
      return;
    }
    setMessage(
      'Connect your company onboarding workflow to submit registration.'
    );
    resetCaptcha();
  };

  return (
    <aside
      className="auth-side"
      aria-label={mode === 'login' ? 'Sign in' : 'Company registration'}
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

        {mode === 'login' ? (
          <>
            <h1 className="auth-heading">Welcome Back</h1>
            <p className="intro">
              Log in to track salary processing and access MoHRE services.
            </p>
          </>
        ) : (
          <>
            <button
              className="back-link"
              type="button"
              onClick={() => switchMode('login')}
            >
              <ChevronLeft size={17} /> Back to login
            </button>
            <h1>Register Your Company</h1>
            <p className="intro">
              Start your corporate registration to access workforce and salary
              services.
            </p>
          </>
        )}

        <form onSubmit={submit} noValidate>
          {mode === 'register' && (
            <label className="field">
              <Building2 aria-hidden="true" />
              <input
                value={form.company}
                onChange={update('company')}
                placeholder="Company / Establishment Name"
                aria-label="Company or establishment name"
                required
              />
            </label>
          )}

          <label className={`field${emailInvalid ? ' is-invalid' : ''}`}>
            <Mail aria-hidden="true" />
            <input
              type="email"
              value={form.email}
              onChange={update('email')}
              onBlur={blur('email')}
              placeholder="admin@company.com"
              aria-label="Registered email address"
              aria-invalid={!!emailInvalid}
              autoComplete="username"
              required
            />
          </label>
          {emailInvalid && (
            <p className="field-error" role="alert">
              Enter a valid email address.
            </p>
          )}

          {mode === 'register' && (
            <label className="field">
              <Headset aria-hidden="true" />
              <input
                value={form.contact}
                onChange={update('contact')}
                placeholder="Authorized Contact Number"
                aria-label="Authorized contact number"
                type="tel"
                required
              />
            </label>
          )}

          {mode === 'login' && (
            <label className={`field${passwordInvalid ? ' is-invalid' : ''}`}>
              <LockKeyhole aria-hidden="true" />
              <input
                value={form.password}
                onChange={update('password')}
                onBlur={blur('password')}
                placeholder="Password"
                aria-label="Password"
                aria-invalid={!!passwordInvalid}
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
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
          )}
          {passwordInvalid && (
            <p className="field-error" role="alert">
              Enter your password.
            </p>
          )}

          {mode === 'login' && (
            <div className="form-options">
              <button
                className="text-link"
                type="button"
                onClick={() =>
                  setMessage('Connect your password recovery flow here.')
                }
              >
                Forgot Password?
              </button>
            </div>
          )}

          <Captcha
            value={captchaValue}
            onChange={setCaptchaValue}
            onValidChange={setCaptchaValid}
            resetKey={captchaReset}
          />

          <button
            className="primary-button"
            type="submit"
            disabled={!captchaValid || submitting}
          >
            {submitting
              ? 'Signing in…'
              : mode === 'login'
                ? 'Login'
                : 'Continue Registration'}
          </button>
        </form>

        {message && (
          <p className="form-message" role="status">
            {message}
          </p>
        )}

        {mode === 'login' ? (
          <>
            <div className="or-divider">
              <span />
              or
              <span />
            </div>
            <button
              className="register-button"
              type="button"
              onClick={() => switchMode('register')}
            >
              <UserPlus size={22} aria-hidden="true" /> Register Your Company
            </button>
          </>
        ) : (
          <p className="registration-note">
            <ShieldCheck size={17} aria-hidden="true" /> Registration is subject
            to establishment verification and authorization.
          </p>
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
    </aside>
  );
}
