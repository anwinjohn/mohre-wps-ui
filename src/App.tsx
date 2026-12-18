import { useEffect, useState } from 'react';
import { BrowserRouter, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RbacProvider } from './context/RbacContext';
import AppRoutes from './routing/AppRoutes';
import {
  initializeClientAuthentication,
  retryClientAuthentication,
} from './services/apiClient';
import { OrganisationPickerScreen } from '../src/pages/OrganisationPickerScreen';

type ClientAuthStatus = 'pending' | 'ready' | 'failed';

function RoutedApp({ authenticated }: { authenticated: boolean }) {
  const location = useLocation();
  const [authStatus, setAuthStatus] = useState<ClientAuthStatus>('pending');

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
  }, []);

  const retryConnection = () => {
    setAuthStatus('pending');
    retryClientAuthentication()
      .then(() => setAuthStatus('ready'))
      .catch(() => setAuthStatus('failed'));
  };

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
          onClick={retryConnection}
        >
          Retry connection
        </button>
      </main>
    );
  }

  return (
    <AppRoutes authenticated={authenticated} keyPath={location.pathname} />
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
