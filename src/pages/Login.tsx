import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import LoginPanel from '../components/auth/LoginPanel';
import InfoPanel from '../components/info/InfoPanel';
import { useAuth } from '../context/AuthContext';
import { HOME_PATH } from '../components/layout/Sidebar';

export default function LoginPage() {
  const { status, signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  useEffect(() => {
    if (status === 'authed') navigate(from || HOME_PATH, { replace: true });
  }, [status, navigate, from]);

  const handleLogin = async (email: string, password: string) => {
    await signIn(email, password);
    navigate(from || HOME_PATH, { replace: true });
  };

  return (
    <div className="page-shell">
      <LoginPanel onLogin={handleLogin} />
      <InfoPanel />
    </div>
  );
}
