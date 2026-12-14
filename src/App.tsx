import { BrowserRouter, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import AppRoutes from './routing/AppRoutes';
import AppShell from './components/AppShell';
import { HOME_PATH } from './routing/routes';

function RoutedApp({ authenticated }: { authenticated: boolean }) {
  const location = useLocation();
  const showAppShell = authenticated && location.pathname !== HOME_PATH;

  return showAppShell ? (
    <AppShell>
      <AppRoutes />
    </AppShell>
  ) : (
    <AppRoutes />
  );
}

function Shell() {
  const { status, activeTenant } = useAuth();

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <span className="spinner" aria-hidden="true" />
        <span className="sr-only">Loading…</span>
      </div>
    );
  }

  const isAuthedArea = status === 'authed' && Boolean(activeTenant);

  return (
    <BrowserRouter>
      <RoutedApp authenticated={isAuthedArea} />
    </BrowserRouter>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}
