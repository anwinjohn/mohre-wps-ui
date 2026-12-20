import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import LoginPanel from '../components/auth/LoginPanel';
import InfoPanel from '../components/info/InfoPanel';
import {
  ORGANISATION_PICKER_PATH,
  signInWithCredentials,
  useSession,
} from '../context/SessionContext';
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

  const handleLogin = async (email: string, password: string) => {
    const session = await signInWithCredentials(email, password);
    const path = await completeLogin(session);
    // Honour a deep-link return target only when the login routes straight
    // to the dashboard; otherwise the picker gate takes precedence.
    navigate(path === '/dashboard' && from ? from : path, { replace: true });
  };

  return (
    <div className="page-shell">
      <LoginPanel onLogin={handleLogin} notice={signOutNotice} />
      <InfoPanel />
    </div>
  );
}
