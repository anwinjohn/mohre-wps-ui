import { useEffect, useRef } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { staticRouteKey } from './routes';
import { logPageAccess } from '../data/api';
import { useSession } from '../context/useSession';
import { ORGANISATION_PICKER_PATH } from '../context/sessionAuth';

/**
 * Route guard: requires an ACTIVE selected organization before the shell
 * loads, and writes every protected-page visit to the audit log. Path-level
 * authorization comes from the access API — routes only exist for menus the
 * user's role can see, so any other path falls through to the catch-all.
 */
export function ProtectedRoute() {
  const { user, selectedOrganization, organizations } = useSession();
  const location = useLocation();
  const routeKey = staticRouteKey(location.pathname);

  const logKey = `${user?.id ?? '-'}|${selectedOrganization?.id ?? '-'}|${
    location.pathname
  }`;
  const loggedKey = useRef<string | null>(null);

  useEffect(() => {
    if (!user || !selectedOrganization || !routeKey) return;
    if (loggedKey.current === logKey) return;
    loggedKey.current = logKey;
    void logPageAccess({
      tenantId: selectedOrganization.id,
      path: location.pathname,
      pageKey: routeKey,
      allowed: true,
    });
  }, [user, selectedOrganization, routeKey, logKey, location.pathname]);

  // No organisation membership at all: the user goes through onboarding on
  // the dashboard, so no gate applies.
  if (!organizations || organizations.length === 0) return <Outlet />;

  // Has memberships but nothing selected yet: back to the picker.
  if (!selectedOrganization) {
    return (
      <Navigate
        to={ORGANISATION_PICKER_PATH}
        replace
        state={{ from: location.pathname }}
      />
    );
  }

  return <Outlet />;
}

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const location = useLocation();

  if (status === 'loading') return null;
  if (status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}
