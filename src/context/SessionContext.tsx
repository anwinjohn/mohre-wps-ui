import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  setSessionContext,
  setAuthToken,
  setRefreshToken,
  setAuthFailureHandler,
  silentTokenRefresh,
} from '../services/apiClient';
import { authenticateUser } from '../services/authApi';import { getUserAccess } from '../services/accessApi';
import { loader } from '../services/loader/loaderService';
import { permissionGuard } from '../services/permissionGuard';
import {
  clearUserSession,
  isTokenExpired,
  loadUserSession,
  persistUserSession,
  updateSessionToken,
  type UserSession,
} from '../services/userSessionStore';
import {
  configureSessionActivity,
  isUserActive,
  markActive,
  startSessionActivityTracking,
  stopSessionActivityTracking,
} from '../services/sessionActivityService';
import type { OrganizationSummary } from '../types/login';
import type { OrganizationAccess } from '../types/access';
import { bugReport } from '../services/bugReportService';

export type SessionStatus = 'loading' | 'authenticated' | 'anonymous';

export interface SessionContextValue {
  status: SessionStatus;
  user: UserSession['user'] | null;
  organizations: OrganizationSummary[] | null;
  selectedOrganization: OrganizationSummary | null;
  /** Role-group + menu tree for the selected organisation; null until loaded. */
  access: OrganizationAccess | null;
  /** True while the role/menu listing for the current selection is in flight. */
  accessLoading: boolean;
  accessError: string | null;
  /** True once the login routing decision has been applied for this session. */
  postLoginResolved: boolean;
  /** Applies the post-login routing decision and persists the session. Returns the target path. */
  completeLogin: (
    session: UserSession
  ) => Promise<'/dashboard' | '/organisation-picker'>;
  selectOrganization: (org: OrganizationSummary) => Promise<void>;
  /**
   * Full switch flow: persist the new org, re-fetch the role/menu listing and
   * let the app re-bind. Shows the blocking loader; returns the landing path.
   */
  switchOrganization: (org: OrganizationSummary) => Promise<string>;
  /** Re-fetches access for the current selection (e.g. after an error). */
  retryAccess: () => Promise<void>;
  /** Resets the idle clock and silently refreshes the access token if due. */
  staySignedIn: () => void;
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
  const [access, setAccess] = useState<OrganizationAccess | null>(null);
  const [accessLoading, setAccessLoading] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);

  const userId = session?.user.id ?? null;
  const organizationId = session?.selectedOrganization?.id ?? null;

  // Cold-start bootstrap: restore a persisted session (if any) so status
  // always leaves 'loading'. Skipping this left the app on a blank screen.
  useEffect(() => {
    let active = true;
    void loadUserSession().then((restored) => {
      if (!active) return;
      if (restored) {
        void setAuthToken(
          restored.token.accessToken,
          Date.parse(restored.token.expiresAt)
        );
        setRefreshToken(restored.token.refreshToken ?? null);
        setSession(restored);
        setStatus('authenticated');
      } else {
        setStatus('anonymous');
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // One access fetch at a time; the latest selection wins. Concurrent calls
  // for the same user+organisation share one in-flight promise.
  const accessSeq = useRef(0);
  const inFlight = useRef<Map<string, Promise<OrganizationAccess | null>>>(
    new Map()
  );

  const fetchAccess = useCallback(
    async (
      forUserId: string,
      forOrgId: string,
      opts: { silent?: boolean } = {}
    ): Promise<OrganizationAccess | null> => {
      const key = `${forUserId}|${forOrgId}`;
      const existing = inFlight.current.get(key);
      if (existing) return existing;

      const run = (async (): Promise<OrganizationAccess | null> => {
        const seq = ++accessSeq.current;
        setAccessLoading(true);
      permissionGuard.setHydrating(true);
        setAccessError(null);
        const work = getUserAccess(forUserId, forOrgId);
        try {
          const next = await (opts.silent
            ? work
            : loader.track(work, {
                message: 'Setting up your workspace',
                description: 'Loading your role, permissions and menus…',
              }));
          if (seq !== accessSeq.current) return null; // superseded by a newer selection
          setAccess(next);
          permissionGuard.setAccess(next);
          return next;
        } catch (error) {
          if (seq !== accessSeq.current) return null;
          setAccess(null);
          permissionGuard.setAccess(null);
          permissionGuard.setHydrating(false);
          setAccessError(
            error instanceof Error
              ? error.message
              : 'Could not load your role and menus.'
          );
          return null;
        } finally {
          inFlight.current.delete(key);
          if (seq === accessSeq.current) setAccessLoading(false);
        }
      })();
      inFlight.current.set(key, run);
      return run;
    },
    []
  );

  // Re-run access resolution whenever the active user+organisation changes.
  useEffect(() => {
    if (!userId || !organizationId) {
      setAccess(null);
      setAccessError(null);
      setAccessLoading(false);
      permissionGuard.setAccess(null);
      permissionGuard.setHydrating(true);
      return;
    }
    void fetchAccess(userId, organizationId);
  }, [userId, organizationId, fetchAccess]);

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
    await setAuthToken(next.token.accessToken, Date.parse(next.token.expiresAt));
    setRefreshToken(next.token.refreshToken ?? null);
    setSession(stored);
    setStatus('authenticated');
    setPostLoginResolved(true);
    // The role/menu listing is fetched by the selection effect above; login
    // routing does not depend on it.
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

  const switchOrganization = useCallback(
    async (org: OrganizationSummary): Promise<string> => {
      if (org.status !== 'ACTIVE')
        throw new Error('Only an ACTIVE organisation can be selected');
      if (!userId) throw new Error('No signed-in user');
      return loader.track(
        async () => {
          setSession((current) => {
            if (!current) return current;
            const next = {
              ...current,
              selectedOrganization: org,
              organizations:
                current.organizations?.map((o) =>
                  o.id === org.id ? org : o
                ) ?? [org],
            };
            void persistUserSession(next);
            return next;
          });
          // The selection effect fires for the same key and joins this fetch.
          const next = await fetchAccess(userId, org.id, { silent: true });
          return next?.landingPath ?? '/dashboard';
        },
        {
          message: 'Switching organisation',
          description: `Moving to ${org.name}…`,
          immediate: true,
        }
      );
    },
    [userId, fetchAccess]
  );

  const retryAccess = useCallback(async () => {
    if (userId && organizationId) await fetchAccess(userId, organizationId);
  }, [userId, organizationId, fetchAccess]);

  const signOut = useCallback(async (reason?: string) => {
    stopSessionActivityTracking();
    await clearUserSession();
    await setAuthToken(null);
    setRefreshToken(null);
    setSession(null);
    setStatus('anonymous');
    setPostLoginResolved(false);
    loader.reset();
    if (reason) {
      try {
        sessionStorage.setItem('wps_signout_reason', reason);
      } catch {
        /* session storage may be disabled */
      }
    }
  }, []);

  useEffect(() => {
    setAuthFailureHandler(() => {
      void signOut('session_expired');
    });
    return () => setAuthFailureHandler(null);
  }, [signOut]);

  const staySignedIn = useCallback(() => {
    markActive();
    setSession((current) => {
      if (!current) return current;
      void silentTokenRefresh(current.token.expiresAt).then((refreshed) => {
        if (!refreshed) return;
        setSession((live) => {
          if (!live) return live;
          const next = updateSessionToken(live, refreshed);
          void persistUserSession(next);
          return next;
        });
      });
      return current;
    });
  }, []);

  // Idle-timeout wiring: activity tracking runs only while signed in; the
  // sign-out callback clears the session and carries the redirect reason.
  const signOutRef = useRef(signOut);
  signOutRef.current = signOut;
  useEffect(() => {
    if (status !== 'authenticated') return;
    configureSessionActivity(() => {
      void signOutRef.current('inactivity_timeout');
    });
    startSessionActivityTracking();
    return () => {
      stopSessionActivityTracking();
    };
  }, [status]);

  // Proactive silent refresh while the user is active: checks every 30 s and
  // refreshes when the access token is within 2 minutes of expiring, so long
  // active sessions never hit a 401 mid-task. Skipped when the user is idle.
  useEffect(() => {
    if (status !== 'authenticated' || !session) return;
    const check = () => {
      if (!isUserActive()) return;
      void silentTokenRefresh(session.token.expiresAt).then((refreshed) => {
        if (!refreshed) return;
        setSession((current) => {
          if (!current) return current;
          const next = updateSessionToken(current, refreshed);
          void persistUserSession(next);
          return next;
        });
      });
    };
    const t = setInterval(check, 30_000);
    return () => clearInterval(t);
  }, [status, session]);

  const value = useMemo<SessionContextValue>(
    () => ({
      status,
      user: session?.user ?? null,
      organizations: session?.organizations ?? null,
      selectedOrganization: session?.selectedOrganization ?? null,
      access,
      accessLoading,
      accessError,
      postLoginResolved,
      completeLogin,
      selectOrganization,
      switchOrganization,
      retryAccess,
      staySignedIn,
      signOut,
    }),
    [
      status,
      session,
      access,
      accessLoading,
      accessError,
      postLoginResolved,
      completeLogin,
      selectOrganization,
      switchOrganization,
      retryAccess,
      staySignedIn,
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
  return {
    user: response.user,
    organizations: response.organizations,
    selectedOrganization: null,
    token: response.token,
  };
}
