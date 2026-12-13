import LoginPanel from '../components/auth/LoginPanel';
import InfoPanel from '../components/info/InfoPanel';

type LoginPageProps = {
  onLogin: (email: string) => void | Promise<void>;
};

export default function LoginPage({ onLogin }: LoginPageProps) {
  return (
    <div className="page-shell">
      <LoginPanel onLogin={onLogin} />
      <InfoPanel />
    </div>
  );
}
