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
  setSessionContext,
  setAuthToken,
  setRefreshToken,
} from '../services/apiClient';
import { authenticateUser } from '../services/authApi';
import {
  clearUserSession,
  isTokenExpired,
  loadUserSession,
  persistUserSession,
  type UserSession,
} from '../services/userSessionStore';
import type { OrganizationSummary } from '../types/login';
import { bugReport } from '../services/bugReportService';

export type SessionStatus = 'loading' | 'authenticated' | 'anonymous';

export interface SessionContextValue {
  status: SessionStatus;
  user: UserSession['user'] | null;
  organizations: OrganizationSummary[] | null;
  selectedOrganization: OrganizationSummary | null;
  /** True once the login routing decision has been applied for this session. */
  postLoginResolved: boolean;
  /** Applies the post-login routing decision and persists the session. Returns the target path. */
  completeLogin: (
    session: UserSession
  ) => Promise<'/dashboard' | '/organisation-picker'>;
  selectOrganization: (org: OrganizationSummary) => Promise<void>;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export const ORGANISATION_PICKER_PATH = '/organisation-picker';

/** Routing decision matrix applied immediately after a successful login. */
export function resolvePostLoginPath(
  organizations: OrganizationSummary[] | null,
  selected: OrganizationSummary | null
): '/dashboard' | '/organisation-picker' {
  if (!organizations || organizations.length === 0) return '/dashboard';
  if (organizations.length === 1 && selected) return '/dashboard';
  if (selected) return '/dashboard';
  return ORGANISATION_PICKER_PATH;
}

/**
 * Post-login org auto-selection:
 *  - 0 orgs          -> selectedOrganization stays null (onboarding flow).
 *  - 1 ACTIVE org    -> selected automatically.
 *  - 1 non-ACTIVE org-> left null; the picker shows it as blocked.
 *  - many orgs       -> pre-select the isDefault org ONLY if it is ACTIVE.
 */
export function pickInitialOrganization(
  organizations: OrganizationSummary[] | null
): OrganizationSummary | null {
  if (!organizations || organizations.length === 0) return null;
  if (organizations.length === 1)
    return organizations[0].status === 'ACTIVE' ? organizations[0] : null;
  return (
    organizations.find((o) => o.isDefault && o.status === 'ACTIVE') ?? null
  );
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<UserSession | null>(null);
  const [status, setStatus] = useState<SessionStatus>('loading');
  const [postLoginResolved, setPostLoginResolved] = useState(false);

  useEffect(() => {
    let live = true;
    loadUserSession()
      .then((restored) => {
        if (!live) return;
        if (restored) {
          setSession(restored);
          setPostLoginResolved(true); // returning session: picker decision already made
          setStatus('authenticated');
          void setAuthToken(restored.token.accessToken);
        } else {
          setStatus('anonymous');
        }
      })
      .catch(() => live && setStatus('anonymous'));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    setSessionContext({
      userId: session?.user.id ?? null,
      organisationId: session?.selectedOrganization?.id ?? null,
    });
    if (!session) {
      bugReport.clearContext(
        'userId',
        'userName',
        'userEmail',
        'tenantId',
        'tenantName'
      );
      return;
    }
    bugReport.setContext({
      userId: session.user.id,
      userName: session.user.displayName || session.user.email,
      userEmail: session.user.email,
      tenantId: session.selectedOrganization?.id,
      tenantName: session.selectedOrganization?.name,
    });
  }, [session]);

  const completeLogin = useCallback(async (next: UserSession) => {
    if (isTokenExpired(next.token)) {
      await clearUserSession();
      setStatus('anonymous');
      throw new Error('Login response carried an expired token');
    }
    const selected = pickInitialOrganization(next.organizations);
    const stored: UserSession = { ...next, selectedOrganization: selected };
    await persistUserSession(stored);
    await setAuthToken(next.token.accessToken);
    setSession(stored);
    setStatus('authenticated');
    setPostLoginResolved(true);
    return resolvePostLoginPath(next.organizations, selected);
  }, []);

  const selectOrganization = useCallback(async (org: OrganizationSummary) => {
    if (org.status !== 'ACTIVE')
      throw new Error('Only an ACTIVE organisation can be selected');
    setSession((current) => {
      if (!current) return current;
      const next = { ...current, selectedOrganization: org };
      void persistUserSession(next);
      return next;
    });
  }, []);

  const signOut = useCallback(async () => {
    await clearUserSession();
    await setAuthToken(null);
    setRefreshToken(null);
    setSession(null);
    setStatus('anonymous');
    setPostLoginResolved(false);
  }, []);

  const value = useMemo<SessionContextValue>(
    () => ({
      status,
      user: session?.user ?? null,
      organizations: session?.organizations ?? null,
      selectedOrganization: session?.selectedOrganization ?? null,
      postLoginResolved,
      completeLogin,
      selectOrganization,
      signOut,
    }),
    [
      status,
      session,
      postLoginResolved,
      completeLogin,
      selectOrganization,
      signOut,
    ]
  );

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used within SessionProvider');
  return ctx;
}

/** Submits credentials and maps the backend response into a UserSession. */
export async function signInWithCredentials(
  email: string,
  password: string
): Promise<UserSession> {
  const response = await authenticateUser(email, password);
  console.log(response);
  return {
    user: response.user,
    organizations: response.organizations,
    selectedOrganization: null,
    token: response.token,
  };
}
