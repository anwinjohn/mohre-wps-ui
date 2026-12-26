import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { useEffect, Suspense } from 'react';
import { UserGroup } from 'lucide-react';
import {
  TRUSTED_DEVICES_PATH,
  useAccessRoutes,
  type NavRoute,
} from './routes';
import { ProtectedRoute, RequireAuth } from './ProtectedRoute';
import { useSession } from '../context/useSession';
import { ORGANISATION_PICKER_PATH } from '../context/sessionAuth';
import { permissionGuard } from '../services/permissionGuard';
import { AppLayout } from '../components/layout/AppLayout';
import { useShellSession } from '../hooks/useShellSession';
import bannerImage from '../assets/header_banner.webp';
import LoginPage from '../pages/Login';
import AccessDenied from '../pages/AccessDenied';
import { OrganisationPickerScreen } from '../pages/OrganisationPickerScreen';
import '../styles/shell.css';

function RouteAnnouncer({ routes }: { routes: NavRoute[] }) {
  const location = useLocation();
  const route = routes.find((r) => r.path === location.pathname);
  useEffect(() => {
    document.title = route
      ? `${route.label} · Payroll Connect`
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

function LoadingScreen() {
  return (
    <div
      className="flex min-h-screen items-center justify-center bg-slate-50"
      role="status"
      aria-live="polite"
    >
      <span className="spinner" aria-hidden="true" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}

function AccessErrorScreen({ onRetry }: { onRetry: () => void }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center">
      <h1 className="text-xl font-semibold text-slate-900">
        We couldn't load your workspace
      </h1>
      <p className="max-w-md text-slate-600">
        Your role and menus for this organisation could not be loaded. Check
        your connection and try again.
      </p>
      <button
        type="button"
        className="rounded-md bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-700"
        onClick={onRetry}
      >
        Try again
      </button>
    </main>
  );
}

/**
 * Persistent authenticated shell: AppLayout mounts once and only the routed
 * page swaps beneath it, so the sidebar/header keep their state across
 * navigation. While memberships exist but no ACTIVE organisation is selected,
 * every path resolves to the organisation picker instead of the shell.
 */
export default function AppRoutes({ keyPath }: { keyPath: string }) {
  const {
    status,
    organizations,
    selectedOrganization,
    access,
    accessError,
    retryAccess,
  } = useSession();
  const shell = useShellSession();
  const navigate = useNavigate();
  const routes = useAccessRoutes();
  const route = routes.find((r) => r.path === keyPath);

  // Route-level enforcement: a path whose menu lacks view:true must never
  // render (or fire its data-fetching effects). While access is hydrating
  // the check stays open so navigation is not falsely rejected.
  const pathAllowed =
    keyPath === TRUSTED_DEVICES_PATH || permissionGuard.canViewPath(keyPath);
  const isDashboard =
    route?.isDashboard === true ||
    keyPath === (access?.landingPath ?? '/dashboard');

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

  // Users with organisations need the role/menu listing before the shell can
  // render protected routes. Users without organisations cannot request that
  // listing; they get the dashboard onboarding state from the fallback route.
  const requiresAccess = (organizations?.length ?? 0) > 0;
  if (requiresAccess && !access) {
    if (accessError) {
      return <AccessErrorScreen onRetry={() => void retryAccess()} />;
    }
    return <LoadingScreen />;
  }

  const landingPath =
    routes.find((r) => r.isDashboard)?.path ??
    access?.landingPath ??
    '/dashboard';

  if (!pathAllowed) {
    return <Navigate to={landingPath} replace />;
  }

  return (
    <AppLayout
      routes={routes}
      onSwitchOrganization={async (org) => {
        const landing = await shell.switchOrganization(org);
        navigate(landing, { replace: true });
      }}
      onSignOut={() => void shell.signOut()}
      activeNav={keyPath}
      heroImage={isDashboard ? bannerImage : undefined}
      heroContent={
        isDashboard ? (
          <div className="d-greeting">
            <h1>
              Welcome back,{' '}
              <span>
                {shell.session.user.displayName ?? shell.session.user.name}
              </span>
            </h1>
            <span
              className="d-glass d-user d-org-selected"
              aria-label={
                shell.tenant
                  ? `Active organisation: ${shell.tenant.code} — ${shell.tenant.name}`
                  : 'No organisation selected'
              }
            >
              <span className="d-avatar" aria-hidden="true">
                <UserGroup aria-hidden="true" />
              </span>
              <span className="d-user-text">
                <small>Currently logged in: </small>
                <strong>
                  {shell.tenant
                    ? `${shell.tenant.code} — ${shell.tenant.name}`
                    : 'No organization selected'}
                </strong>
              </span>
            </span>
          </div>
        ) : undefined
      }
    >
      <RouteAnnouncer routes={routes} />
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
            {routes.map((r) => (
              <Route key={r.key} path={r.path} element={<r.element />} />
            ))}
          </Route>
          <Route path="*" element={<Navigate to={landingPath} replace />} />
        </Routes>
      </Suspense>
    </AppLayout>
  );
}
