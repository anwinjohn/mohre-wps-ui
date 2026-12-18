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
  const { status, organizations, selectedOrganization, completeLogin } =
    useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  // Already signed in (e.g. a restored session): route per the decision matrix.
  useEffect(() => {
    if (status !== 'authenticated') return;
    const needsPicker =
      (organizations?.length ?? 0) > 0 && !selectedOrganization;
    navigate(needsPicker ? ORGANISATION_PICKER_PATH : from || HOME_PATH, {
      replace: true,
    });
  }, [status, organizations, selectedOrganization, completeLogin, navigate, from]);

  const handleLogin = async (email: string, password: string) => {
    const session = await signInWithCredentials(email, password);
    const path = await completeLogin(session);
    // Honour a deep-link return target only when the login routes straight
    // to the dashboard; otherwise the picker gate takes precedence.
    navigate(path === '/dashboard' && from ? from : path, { replace: true });
  };

  return (
    <div className="page-shell">
      <LoginPanel onLogin={handleLogin} />
      <InfoPanel />
    </div>
  );
}
