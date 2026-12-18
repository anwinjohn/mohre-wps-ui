import { useMemo } from 'react';
import { useSession } from '../context/SessionContext';
import type { Session, Tenant } from '../types/session';

export interface ShellSession {
  session: Session;
  /** Null when the user has no selected organisation (onboarding state). */
  tenant: Tenant | null;
  switchTenant: (id: string) => Promise<void>;
  signOut: () => Promise<void>;
}

/**
 * Adapts the secure session store into the shape the shell chrome expects.
 * The tenant list is derived from the login response's organizations; the
 * active tenant mirrors the session's selectedOrganization.
 */
export function useShellSession(): ShellSession {
  const {
    user,
    organizations,
    selectedOrganization,
    selectOrganization,
    signOut,
  } = useSession();

  const role = user?.role ?? '';

  const session = useMemo<Session>(
    () => ({
      user: {
        name: user?.displayName || user?.name || 'User',
        email: user?.email ?? '',
      },
      tenants: (organizations ?? []).map((org) => ({
        id: org.id,
        name: org.name,
        role,
      })),
    }),
    [user, organizations, role]
  );

  const tenant: Tenant | null = selectedOrganization
    ? {
        id: selectedOrganization.id,
        name: selectedOrganization.name,
        role,
      }
    : null;

  return {
    session,
    tenant,
    switchTenant: (id) => {
      const target = (organizations ?? []).find((org) => org.id === id);
      if (target && target.status === 'ACTIVE') return selectOrganization(target);
      return Promise.resolve();
    },
    signOut,
  };
}
