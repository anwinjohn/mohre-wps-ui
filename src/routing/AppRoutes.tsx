import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useEffect, Suspense } from 'react';
import { ROUTES, ROUTE_MAP, HOME_PATH } from './routes';
import { ProtectedRoute, RequireAuth } from './ProtectedRoute';
import { useAuth } from '../context/AuthContext';
import { AppLayout } from '../components/layout/AppLayout';
import { useShellSession } from '../hooks/useShellSession';
import bannerImage from '../assets/header_banner.webp';
import LoginPage from '../pages/Login';
import AccessDenied from '../pages/AccessDenied';

function RouteAnnouncer() {
  const location = useLocation();
  const route = ROUTE_MAP[location.pathname];
  useEffect(() => {
    document.title = route
      ? `${route.title} · Payroll Connect`
      : 'Payroll Connect';
  }, [route, location.pathname]);
  return null;
}

function PageFallback() {
  return (
    <div className="page-loading" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      Loading…
    </div>
  );
}

/**
 * Persistent authenticated shell: AppLayout mounts once and only the routed
 * page swaps beneath it, so the sidebar/header keep their state across
 * navigation. The Dashboard supplies the hero banner treatment; every other
 * page renders in the plain top bar.
 */
export default function AppRoutes({
  authenticated,
  keyPath,
}: {
  authenticated: boolean;
  keyPath: string;
}) {
  const { activeTenant } = useAuth();
  const shell = useShellSession();
  const route = ROUTE_MAP[keyPath];
  const isDashboard = route?.key === 'dashboard';

  if (!authenticated) {
    return (
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/access-denied" element={<AccessDenied />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </Suspense>
    );
  }

  return (
    <AppLayout
      session={shell.session}
      tenant={shell.tenant}
      onSwitchTenant={shell.switchTenant}
      onSignOut={shell.signOut}
      activeNav={route?.key ?? ''}
      onNavigate={() => {
        /* Active state is driven by the router's NavLink matching. */
      }}
      heroImage={isDashboard ? bannerImage : undefined}
      heroContent={
        isDashboard ? (
          <div className="d-greeting">
            <h1>
              Welcome back, <span>{shell.session.user.name}</span>
            </h1>
          </div>
        ) : undefined
      }
    >
      <RouteAnnouncer />
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route
            path="/"
            element={
              <RequireAuth>
                <ProtectedRoute />
              </RequireAuth>
            }
          >
            {ROUTES.map((r) => (
              <Route key={r.key} path={r.path} element={<r.element />} />
            ))}
          </Route>
          <Route
            path="*"
            element={
              <Navigate to={activeTenant ? HOME_PATH : '/login'} replace />
            }
          />
        </Routes>
      </Suspense>
    </AppLayout>
  );
}
