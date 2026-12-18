import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useEffect, Suspense } from 'react';
import { ROUTES, ROUTE_MAP, HOME_PATH } from '../components/layout/Sidebar';
import { ProtectedRoute, RequireAuth } from './ProtectedRoute';
import { useAuth } from '../context/AuthContext';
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

export default function AppRoutes() {
  const { activeTenant } = useAuth();

  return (
    <>
      <RouteAnnouncer />
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/access-denied" element={<AccessDenied />} />
          <Route
            path="/"
            element={
              <RequireAuth>
                <ProtectedRoute />
              </RequireAuth>
            }
          >
            {ROUTES.map((route) => (
              <Route
                key={route.key}
                path={route.path}
                element={<route.element />}
              />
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
    </>
  );
}
