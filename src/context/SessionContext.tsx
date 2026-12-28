import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  setSessionContext,
  setClientSessionId,
  setAuthToken,
  setRefreshToken,
  setAuthFailureHandler,
  silentTokenRefresh,
} from '../services/apiClient';
import { beginClientSession, getOrCreateClientSessionId } from '../services/clientSession';
import { getBasicUserAccess, getUserAccess } from '../services/accessApi';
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
import type { OrganizationAccess } from '../types/access';
import type { OrganizationSummary } from '../types/login';
import { bugReport } from '../services/bugReportService';
import {
  cacheAccess,
  clearCachedAccess,
  loadCachedAccess,
  type AccessContext,
} from '../services/accessCache';
import { SessionContext } from './sessionContextCore';
import type { SessionContextValue, SessionStatus } from './sessionContextCore';
import {
  pickInitialOrganization,
  resolvePostLoginPath,
} from './sessionAuth';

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
        setClientSessionId(getOrCreateClientSessionId('login'));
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

      const runRef: { current: Promise<OrganizationAccess | null> | null } = {
        current: null,
      };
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
          cacheAccess(forUserId, {
            kind: 'org',
            organisationId: forOrgId,
          }, next);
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
          if (runRef.current && inFlight.current.get(key) === runRef.current)
            inFlight.current.delete(key);
          if (seq === accessSeq.current) setAccessLoading(false);
        }
      })();
      runRef.current = run;
      inFlight.current.set(key, run);
      return run;
    },
    []
  );

  // Re-run access resolution whenever the active user+organisation changes.
  // The payload is cached per user+org (or basic-user) context, so a browser
  // refresh rehydrates from storage instead of re-calling /v1/user/access;
  // the network call fires only on a genuine context switch (or when the
  // user explicitly retries after a failure).
  const accessContextKey =
    userId && organizationId
      ? `${userId}|${organizationId}`
      : userId
        ? `${userId}|basic`
        : null;
  useEffect(() => {
    if (!accessContextKey) {
      setAccess(null);
      setAccessError(null);
      setAccessLoading(false);
      permissionGuard.setAccess(null);
      permissionGuard.setHydrating(true);
      return;
    }
    const [forUserId, contextPart] = accessContextKey.split('|');
    const context: AccessContext =
      contextPart === 'basic'
        ? { kind: 'basic' }
        : { kind: 'org', organisationId: contextPart };
    const seq = ++accessSeq.current;
    setAccessLoading(true);
    permissionGuard.setHydrating(true);
    setAccessError(null);
    void loadCachedAccess(forUserId, context).then((cached) => {
      if (seq !== accessSeq.current) return;
      if (cached) {
        setAccess(cached);
        setAccessError(null);
        setAccessLoading(false);
        permissionGuard.setAccess(cached);
        permissionGuard.setHydrating(false);
        return;
      }
      // Cache miss: the first visit to this user+org context (or a basic
      // context that has never been onboarded) resolves over the network.
      if (context.kind === 'org') {
        void fetchAccess(forUserId, context.organisationId);
      } else {
        setAccessLoading(false);
        permissionGuard.setHydrating(false);
      }
    });
  }, [accessContextKey, fetchAccess]);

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
    setClientSessionId(beginClientSession('login'));
    const selected = pickInitialOrganization(next.organizations);
    const stored: UserSession = { ...next, selectedOrganization: selected };
    await persistUserSession(stored);
    await setAuthToken(next.token.accessToken, Date.parse(next.token.expiresAt));
    setRefreshToken(next.token.refreshToken ?? null);
    setSession(stored);
    setStatus('authenticated');
    markActive();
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

  /**
   * Loads the basic-user (organisation-free) menu for the onboarding flow.
   * Fills the same `access` slot the org-scoped tree uses, so the sidebar,
   * route table and permission guard all work off the basic menu afterwards.
   */
  const loadBasicUserAccess = useCallback(async (): Promise<OrganizationAccess | null> => {
    if (!userId) throw new Error('No signed-in user');
    const seq = ++accessSeq.current;
    setAccessLoading(true);
    permissionGuard.setHydrating(true);
    setAccessError(null);
    try {
      const next = await loader.track(getBasicUserAccess(userId), {
        message: 'Setting up your workspace',
        description: 'Loading your role, permissions and menus…',
      });
      if (seq !== accessSeq.current) return null;
      setAccess(next);
      permissionGuard.setAccess(next);
      cacheAccess(userId, { kind: 'basic' }, next);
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
      if (seq === accessSeq.current) setAccessLoading(false);
    }
  }, [userId]);

  const signOut = useCallback(async (reason?: string) => {
    stopSessionActivityTracking();
    clearCachedAccess(session?.user.id);
    await clearUserSession();
    await setAuthToken(null);
    setRefreshToken(null);
    setSessionContext({ userId: null, organisationId: null });
    setClientSessionId(null);
    accessSeq.current += 1;
    inFlight.current.clear();
    setAccess(null);
    setAccessError(null);
    setAccessLoading(false);
    permissionGuard.setAccess(null);
    permissionGuard.setHydrating(true);
    setSession(null);
    setStatus('anonymous');
    setPostLoginResolved(false);
    loader.reset();
    if (typeof window !== 'undefined') {
      window.history.replaceState(window.history.state, '', '/login');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
    if (reason) {
      try {
        sessionStorage.setItem('wps_signout_reason', reason);
      } catch {
        /* session storage may be disabled */
      }
    }
  }, [session]);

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
      loadBasicUserAccess,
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
      loadBasicUserAccess,
      staySignedIn,
      signOut,
    ]
  );

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}
