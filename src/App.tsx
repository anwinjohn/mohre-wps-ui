import { useEffect, useState } from 'react';
import { BrowserRouter, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RbacProvider } from './context/RbacContext';
import AppRoutes from './routing/AppRoutes';
import AppShell from './components/AppShell';
import { HOME_PATH } from './components/layout/Sidebar';
import { initializeClientAuthentication } from './services/apiClient';

type ClientAuthStatus = 'pending' | 'ready' | 'failed';

function RoutedApp({ authenticated }: { authenticated: boolean }) {
  const location = useLocation();
  const showAppShell = authenticated && location.pathname !== HOME_PATH;
  const [authStatus, setAuthStatus] = useState<ClientAuthStatus>('pending');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    initializeClientAuthentication()
      .then(() => {
        if (active) setAuthStatus('ready');
      })
      .catch(() => {
        if (!active) return;
        setAuthStatus('failed');
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  if (authStatus === 'pending') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <span className="spinner" aria-hidden="true" />
        <span className="sr-only">Connecting securely…</span>
      </div>
    );
  }

  if (authStatus === 'failed') {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center">
        <h1 className="text-xl font-semibold text-slate-900">
          Unable to connect
        </h1>
        <p className="max-w-md text-slate-600">
          We couldn’t verify this application with the server. Check your
          connection and try again.
        </p>
        <button
          type="button"
          className="rounded-md bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-700"
          onClick={() => {
            setAuthStatus('pending');
            setAttempt((current) => current + 1);
          }}
        >
          Retry connection
        </button>
      </main>
    );
  }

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
      <RbacProvider>
        <Shell />
      </RbacProvider>
    </AuthProvider>
  );
}
