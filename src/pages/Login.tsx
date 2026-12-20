import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import LoginPanel from '../components/auth/LoginPanel';
import InfoPanel from '../components/info/InfoPanel';
import {
  ORGANISATION_PICKER_PATH,
  signInWithCredentials,
  useSession,
} from '../context/SessionContext';
import { HOME_PATH } from '../routing/routes';

export default function LoginPage() {
  const { status, organizations, selectedOrganization, completeLogin, signOut } =
    useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  // Shows "Signed out due to inactivity" when redirected with that reason.
  const signOutNotice =
    new URLSearchParams(location.search).get('reason') === 'inactivity_timeout'
      ? 'You were signed out after 15 minutes of inactivity. Sign in again to continue.'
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
