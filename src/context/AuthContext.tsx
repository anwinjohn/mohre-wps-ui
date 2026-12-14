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

  const signIn = useCallback(async (email: string, password: string) => {
    const snapshot = await apiSignIn(email, password);
    setUser(snapshot.user);
    setTenants(snapshot.tenants);
    setTenantId(snapshot.tenants[0]?.tenantId ?? null);
    setStatus('authed');
  }, []);

  const signUp = useCallback(
    async (name: string, email: string, password: string) => {
      const snapshot = await apiSignUp(name, email, password);
      setUser(snapshot.user);
      setTenants(snapshot.tenants);
      setTenantId(snapshot.tenants[0]?.tenantId ?? null);
      setStatus('authed');
    },
    []
  );

  const signOut = useCallback(async () => {
    await apiSignOut();
    setUser(null);
    setTenants([]);
    setTenantId(null);
    setStatus('anon');
  }, []);

  const switchTenant = useCallback((nextId: string) => {
    setTenantId(nextId);
  }, []);

  const refreshTenants = useCallback(async () => {
    const next = await fetchTenants();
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
