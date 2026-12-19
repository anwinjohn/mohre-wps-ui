import { useMemo } from 'react';
import { useSession } from '../context/SessionContext';
import type { Session, Tenant } from '../types/session';
import type { OrganizationSummary } from '../types/login';

export interface ShellSession {
  session: Session;
  /**
   * Active organisation for the header chip: code + name. Null while the
   * user has no selected organisation (onboarding state).
   */
  tenant: Tenant | null;
  /** Full switch flow; resolves to the new organisation's landing path. */
  switchOrganization: (org: OrganizationSummary) => Promise<string>;
  signOut: () => Promise<void>;
}

/**
 * Adapts the secure session store into the shape the shell chrome expects.
 * The tenant chip mirrors the session's selectedOrganization; switching runs
 * the session's full flow (persist, re-fetch role/menus, loader).
 */
export function useShellSession(): ShellSession {
  const { user, organizations, selectedOrganization, switchOrganization, signOut } =
    useSession();

  const role = user?.role ?? '';

  const session = useMemo<Session>(
    () => ({
      user: {
        name: user?.displayName || user?.name || 'User',
        email: user?.email ?? '',
        displayName: user?.displayName || user?.name || 'User',
      },
      tenants: (organizations ?? []).map((org) => ({
        id: org.id,
        code: org.code,
        name: org.name,
        role,
      })),
    }),
    [user, organizations, role]
  );

  const tenant: Tenant | null = selectedOrganization
    ? {
        id: selectedOrganization.id,
        code: selectedOrganization.code,
        name: selectedOrganization.name,
        role,
      }
    : null;

  return {
    session,
    tenant,
    switchOrganization: (org) => switchOrganization(org),
    signOut,
  };
}
