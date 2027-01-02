import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import LoginPanel from '../components/auth/LoginPanel';
import InfoPanel from '../components/info/InfoPanel';
import { useSession } from '../context/useSession';
import { beginClientSession } from '../services/clientSession';
import { enrollCurrentDevice } from '../services/deviceEnrollmentService';
import { verifyLoginOtp } from '../services/authApi';
import { otpService } from '../services/otpService';
import {
  ORGANISATION_PICKER_PATH,
  signInWithCredentials,
} from '../context/sessionAuth';
import type { UserSession } from '../services/userSessionStore';
import { HOME_PATH } from '../routing/routes';
import { useLoading } from '../services';
import {
  initializeLoginConfigSync,
  retryLoginConfigSync,
} from '../services/apiClient';

type SyncState = 'pending' | 'ready' | 'failed';

export default function LoginPage() {
  const { status, organizations, selectedOrganization, completeLogin, signOut } =
    useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const [syncState, setSyncState] = useState<SyncState>('pending');
  const [otpLogin, setOtpLogin] = useState<{
    email: string;
    clientSessionId: string;
    preAuthToken: string;
    otpRequestId: string;
    enrollmentReason: 'NEW_DEVICE_OTP' | 'GEO_STEP_UP';
    user: UserSession['user'];
    organizations: UserSession['organizations'];
  } | null>(null);
  useLoading(status === 'anonymous' && syncState === 'pending', {
    message: 'Connecting securely…',
    description: 'Preparing secure sign-in.',
    immediate: true,
  });

  useEffect(() => {
    if (status !== 'anonymous') return;
    let active = true;
    void initializeLoginConfigSync()
      .then(() => active && setSyncState('ready'))
      .catch(() => active && setSyncState('failed'));
    return () => {
      active = false;
    };
  }, [status]);

  // Shows "Signed out due to inactivity" when redirected with that reason.
  const signOutReason = new URLSearchParams(location.search).get('reason');
  const signOutNotice =
    signOutReason === 'inactivity_timeout'
      ? 'You were signed out after 15 minutes of inactivity. Sign in again to continue.'
      : signOutReason === 'session_expired'
        ? 'Your session has expired. Sign in again to continue.'
        : '';

  // A back-button revisit must not resurrect the cleared session: drop any
  // stale sign-out flag and make sure the route stays anonymous.
  useEffect(() => {
    const reason = sessionStorage.getItem('wps_signout_reason');
    if (!reason) return;
    sessionStorage.removeItem('wps_signout_reason');
    if (reason === 'inactivity_timeout' && status === 'authenticated') {
      void signOut();
    }
  }, [status, signOut]);

  // Already signed in (e.g. a restored session): route per the decision matrix.
  useEffect(() => {
    if (status !== 'authenticated') return;
    const needsPicker =
      (organizations?.length ?? 0) > 0 && !selectedOrganization;
    navigate(needsPicker ? ORGANISATION_PICKER_PATH : from || HOME_PATH, {
      replace: true,
    });
  }, [status, organizations, selectedOrganization, navigate, from]);

  if (status !== 'anonymous') return null;

  if (syncState === 'pending') return null;

  if (syncState === 'failed') {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center">
        <h1 className="text-xl font-semibold text-slate-900">
          Unable to connect
        </h1>
        <p className="max-w-md text-slate-600">
          We couldn’t prepare secure sign-in. Check your connection and try
          again.
        </p>
        <button
          type="button"
          className="rounded-md bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-700"
          onClick={() => {
            setSyncState('pending');
            void retryLoginConfigSync()
              .then(() => setSyncState('ready'))
              .catch(() => setSyncState('failed'));
          }}
        >
          Retry connection
        </button>
      </main>
    );
  }

  const handleLogin = async (
    email: string,
    password: string,
    captchaToken = ''
  ) => {
    const clientSessionId = beginClientSession('login');
    const result = await signInWithCredentials(
      email,
      password,
      captchaToken,
      clientSessionId
    );
    if (result.kind === 'otp_required') {
      const challenge = await otpService.generate(
        {
          identifier: result.email,
          channel: 'EMAIL',
          eventType: result.enrollmentReason,
          metadata: { user_id: result.user.id },
        },
        {
          headers: { 'X-Client-Session-Id': result.clientSessionId },
          authTokenOverride: result.preAuthToken,
          reportErrors: false,
          suppressAuthFailure: true,
          skipSessionContextBody: true,
        }
      );
      setOtpLogin({ ...result, otpRequestId: challenge.requestId });
      return;
    }
    const path = await completeLogin(result.session);
    // Honour a deep-link return target only when the login routes straight
    // to the dashboard; otherwise the picker gate takes precedence.
    navigate(path === '/dashboard' && from ? from : path, { replace: true });
  };

  const handleVerifyOtp = async (otpCode: string) => {
    if (!otpLogin) return;
    await otpService.validate(
      {
        identifier: otpLogin.email,
        eventType: otpLogin.enrollmentReason,
        otp: otpCode,
        requestId: otpLogin.otpRequestId,
      },
      {
        headers: { 'X-Client-Session-Id': otpLogin.clientSessionId },
        authTokenOverride: otpLogin.preAuthToken,
        reportErrors: false,
        suppressAuthFailure: true,
        skipSessionContextBody: true,
      }
    );
    const result = await verifyLoginOtp(
      otpCode,
      otpLogin.preAuthToken,
      otpLogin.clientSessionId
    );
    if (result.user_id !== otpLogin.user.id) {
      throw new Error('OTP response user did not match the pending login.');
    }
    if (otpLogin.enrollmentReason === 'NEW_DEVICE_OTP') {
      void enrollCurrentDevice(
        otpLogin.email,
        result.user_id,
        result.deviceEnrollmentToken
      );
    }
    const session: UserSession = {
      user: otpLogin.user,
      organizations: otpLogin.organizations,
      selectedOrganization: null,
      token: result.token,
    };
    const path = await completeLogin(session);
    setOtpLogin(null);
    navigate(path === '/dashboard' && from ? from : path, { replace: true });
  };

  return (
    <div className="page-shell">
      <LoginPanel
        onLogin={handleLogin}
        notice={signOutNotice}
        otpChallenge={
          otpLogin ? { enrollmentReason: otpLogin.enrollmentReason } : null
        }
        onVerifyOtp={handleVerifyOtp}
        onCancelOtp={() => setOtpLogin(null)}
      />
      <InfoPanel />
    </div>
  );
}
