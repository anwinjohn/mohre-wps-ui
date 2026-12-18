import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  apiSignIn,
  apiSignUp,
  apiSignOut,
  fetchTenants,
  restoreSession,
} from '../data/api';
import type { AuthContextValue, TenantMembership } from '../types/session';
import { bugReport, withBugReportOnException } from '../services/bugReportService';
import { setSessionContext } from '../services/apiClient';

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthContextValue['status']>('loading');
  const [user, setUser] = useState<AuthContextValue['user']>(null);
  const [tenants, setTenants] = useState<TenantMembership[]>([]);
  const [tenantId, setTenantId] = useState<string | null>(null);

  useEffect(() => {
    const snapshot = restoreSession();
    if (snapshot) {
      setUser(snapshot.user);
      setTenants(snapshot.tenants);
      setTenantId(snapshot.tenants[0]?.tenantId ?? null);
      setStatus('authed');
    } else {
      setStatus('anon');
    }
  }, []);

  useEffect(() => {
    setSessionContext({
      userId: user?.id ?? null,
      organisationId: tenantId,
    });
    if (!user) {
      bugReport.clearContext('userId', 'userName', 'userEmail', 'tenantId', 'tenantName');
      return;
    }
    bugReport.setContext({
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      tenantId: tenantId ?? undefined,
      tenantName: tenants.find((tenant) => tenant.tenantId === tenantId)?.name,
    });
  }, [user, tenantId, tenants]);

  const signIn = useCallback(async (email: string, password: string) => {
    const snapshot = await withBugReportOnException(
      () => apiSignIn(email, password),
      { method: 'POST', url: '/auth/sign-in', request: { email } }
    );
    setUser(snapshot.user);
    setTenants(snapshot.tenants);
    setTenantId(snapshot.tenants[0]?.tenantId ?? null);
    setStatus('authed');
  }, []);

  const signUp = useCallback(
    async (name: string, email: string, password: string) => {
      const snapshot = await withBugReportOnException(
        () => apiSignUp(name, email, password),
        { method: 'POST', url: '/auth/sign-up', request: { name, email } }
      );
      setUser(snapshot.user);
      setTenants(snapshot.tenants);
      setTenantId(snapshot.tenants[0]?.tenantId ?? null);
      setStatus('authed');
    },
    []
  );

  const signOut = useCallback(async () => {
    await withBugReportOnException(() => apiSignOut(), {
      method: 'POST',
      url: '/auth/sign-out',
    });
    setUser(null);
    setTenants([]);
    setTenantId(null);
    setStatus('anon');
  }, []);

  const switchTenant = useCallback((nextId: string) => {
    setTenantId(nextId);
  }, []);

  const refreshTenants = useCallback(async () => {
    const next = await withBugReportOnException(() => fetchTenants(), {
      method: 'GET',
      url: '/tenants',
    });
    setTenants(next);
    setTenantId((current) =>
      current && next.some((t) => t.tenantId === current)
        ? current
        : (next[0]?.tenantId ?? null)
    );
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      tenants,
      tenantId,
      activeTenant: tenants.find((t) => t.tenantId === tenantId) ?? null,
      switchTenant,
      signOut,
      refreshTenants,
      signIn,
      signUp,
    }),
    [
      status,
      user,
      tenants,
      tenantId,
      switchTenant,
      signOut,
      refreshTenants,
      signIn,
      signUp,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
