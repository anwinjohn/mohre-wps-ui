import { useEffect, useRef } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { routeAllows, ROUTE_MAP, HOME_PATH } from '../components/layout/Sidebar';
import { logPageAccess } from '../data/api';
import { useAuth } from '../context/AuthContext';

/**
 * Route guard: enforces RBAC against the user's role in the active tenant and
 * writes every protected-page visit (allowed or denied) to the audit log.
 */
export function ProtectedRoute() {
  const { status, user, activeTenant } = useAuth();
  const location = useLocation();
  const route = ROUTE_MAP[location.pathname];

  const logKey = `${user?.id ?? '-'}|${activeTenant?.tenantId ?? '-'}|${
    location.pathname
  }`;
  const loggedKey = useRef<string | null>(null);

  useEffect(() => {
    if (status !== 'authed' || !user || !activeTenant || !route) return;
    if (loggedKey.current === logKey) return;
    loggedKey.current = logKey;
    void logPageAccess({
      tenantId: activeTenant.tenantId,
      path: location.pathname,
      pageKey: route.key,
      allowed: routeAllows(route, activeTenant.role),
    });
  }, [status, user, activeTenant, route, logKey, location.pathname]);

  if (status === 'loading') return null;

  if (route) {
    const allowed = routeAllows(route, activeTenant?.role);
    if (!allowed) {
      return (
        <Navigate
          to="/access-denied"
          replace
          state={{ from: location.pathname, pageKey: route.key }}
        />
      );
    }
  }

  return <Outlet />;
}

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'loading') return null;
  if (status === 'anon') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}

export { HOME_PATH };
