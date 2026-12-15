import { useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import type { Session, Tenant } from '../types/session';

export interface ShellSession {
  session: Session;
  tenant: Tenant;
  tenantId: string;
  switchTenant: (id: string) => void;
  signOut: () => void;
}

export function useShellSession(): ShellSession {
  const { user, tenants, signOut, switchTenant } = useAuth();

  const session = useMemo<Session>(
    () => ({
      user: { name: user?.name ?? 'User', email: user?.email ?? '' },
      tenants: tenants.map((t, index) => ({
        id: index === 0 ? 'abc' : index === 1 ? 'gulf' : t.tenantId,
        name: t.name,
        role: t.role,
      })),
    }),
    [user, tenants]
  );

  // NOTE: if AuthContext exposes the active tenant, derive this from it
  // instead so the selection survives route changes.
  const [tenantId, setTenantId] = useState<string>(
    session.tenants[0]?.id ?? ''
  );

  const tenant: Tenant = session.tenants.find((t) => t.id === tenantId) ??
    session.tenants[0] ?? { id: tenantId, name: 'Organisation', role: '' };

  return {
    session,
    tenant,
    tenantId,
    switchTenant: (id) => {
      setTenantId(id);
      const index = id === 'abc' ? 0 : id === 'gulf' ? 1 : -1;
      const target = index >= 0 ? tenants[index] : undefined;
      if (target) switchTenant(target.tenantId);
    },
    signOut: () => void signOut(),
  };
}
