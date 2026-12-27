import { BrowserRouter, useLocation } from 'react-router-dom';
import { SessionProvider } from './context/SessionContext';
import AppRoutes from './routing/AppRoutes';
import { SessionTimeoutWarning } from './components/session/SessionTimeoutWarning';

function RoutedApp() {
  const location = useLocation();
  return <AppRoutes keyPath={location.pathname} />;
}

function Shell() {
  return (
    <BrowserRouter>
      <RoutedApp />
    </BrowserRouter>
  );
}

export default function App() {
  return (
    <SessionProvider>
      <Shell />
      {/* Inside the session tree: the timeout modal reads the session. */}
      <SessionTimeoutWarning />
    </SessionProvider>
  );
}
