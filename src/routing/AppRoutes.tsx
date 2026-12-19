import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useEffect, Suspense } from 'react';
import { ROUTES, ROUTE_MAP, HOME_PATH } from './routes';
import { ProtectedRoute, RequireAuth } from './ProtectedRoute';
import {
  ORGANISATION_PICKER_PATH,
  useSession,
} from '../context/SessionContext';
import { AppLayout } from '../components/layout/AppLayout';
import { useShellSession } from '../hooks/useShellSession';
import bannerImage from '../assets/header_banner.webp';
import LoginPage from '../pages/Login';
import AccessDenied from '../pages/AccessDenied';
import { OrganisationPickerScreen } from '../pages/OrganisationPickerScreen';
import { useLoading } from '../services';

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
  useLoading(true, {
    message: 'Loading page…',
    description: 'Preparing the requested page.',
  });
  return (
    <span className="sr-only" role="status" aria-live="polite">
      Loading page…
    </span>
  );
}

function LoadingScreen() {
  useLoading(true, {
    message: 'Restoring your session…',
    description: 'Checking your saved sign-in details.',
    immediate: true,
  });
  return null;
}

/**
 * Persistent authenticated shell: AppLayout mounts once and only the routed
 * page swaps beneath it, so the sidebar/header keep their state across
 * navigation. While memberships exist but no ACTIVE organisation is selected,
 * every path resolves to the organisation picker instead of the shell.
 */
export default function AppRoutes({ keyPath }: { keyPath: string }) {
  const { status, organizations, selectedOrganization } = useSession();
  const shell = useShellSession();
  const route = ROUTE_MAP[keyPath];
  const isDashboard = route?.key === 'dashboard';

  if (status === 'loading') return <LoadingScreen />;

  if (status === 'anonymous') {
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

  // Memberships exist but nothing is selected yet (single non-ACTIVE org, or
  // several orgs with no ACTIVE default chosen): gate everything behind the
  // picker. Users with zero organisations skip this and onboard on the
  // dashboard instead.
  const needsPicker = (organizations?.length ?? 0) > 0 && !selectedOrganization;

  if (needsPicker) {
    return (
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route
            path={ORGANISATION_PICKER_PATH}
            element={<OrganisationPickerScreen />}
          />
          <Route
            path="*"
            element={<Navigate to={ORGANISATION_PICKER_PATH} replace />}
          />
        </Routes>
      </Suspense>
    );
  }

  return (
    <AppLayout
      session={shell.session}
      tenant={shell.tenant}
      onSwitchTenant={(id) => void shell.switchTenant(id)}
      onSignOut={() => void shell.signOut()}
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
          <Route path="*" element={<Navigate to={HOME_PATH} replace />} />
        </Routes>
      </Suspense>
    </AppLayout>
  );
}
