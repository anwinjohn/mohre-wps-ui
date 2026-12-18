/**
 * Secure post-login user session: user, organizations, selected organization
 * and token metadata. Persisted through the app's encrypted storage
 * (AES-GCM via secureLocalStorage) and validated against `expiresAt` on
 * restore — an expired session is discarded rather than trusted.
 */
import type {
  OrganizationSummary,
  SessionToken,
  SessionUser,
} from '../types/login';

const SESSION_KEY = 'wps_connect_user_session';

export interface UserSession {
  user: SessionUser;
  /** All organizations the user belongs to; null when the backend sent none. */
  organizations: OrganizationSummary[] | null;
  /** The org the user chose (or the auto-selected single ACTIVE org); null until chosen or when none exist. */
  selectedOrganization: OrganizationSummary | null;
  token: SessionToken;
}

export function isTokenExpired(token: SessionToken): boolean {
  const expiresAt = Date.parse(token.expiresAt);
  if (Number.isNaN(expiresAt)) return true;
  // 60s clock-skew buffer, consistent with the API client's own expiry check.
  return expiresAt <= Date.now() + 60_000;
}

export function validateSession(value: unknown): value is UserSession {
  if (!value || typeof value !== 'object') return false;
  const s = value as Partial<UserSession>;
  return (
    typeof s.user?.id === 'string' &&
    typeof s.token?.accessToken === 'string' &&
    typeof s.token?.expiresAt === 'string' &&
    (s.organizations === null || Array.isArray(s.organizations)) &&
    (s.selectedOrganization === null ||
      (typeof s.selectedOrganization === 'object' &&
        typeof (s.selectedOrganization as OrganizationSummary).id === 'string'))
  );
}

export async function persistUserSession(session: UserSession): Promise<void> {
  const { secureLocalStorageSet } = await import('../services/secureStorage');
  await secureLocalStorageSet(SESSION_KEY, JSON.stringify(session));
}

export async function loadUserSession(): Promise<UserSession | null> {
  const { secureLocalStorageGet } = await import('../services/secureStorage');
  let raw: string | null = null;
  try {
    raw = await secureLocalStorageGet(SESSION_KEY);
  } catch {
    return null; // malformed / undecryptable values are treated as signed out
  }
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!validateSession(parsed)) return null;
    if (isTokenExpired(parsed.token)) {
      await clearUserSession();
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function clearUserSession(): Promise<void> {
  const { secureLocalStorageRemove } = await import(
    '../services/secureStorage'
  );
  secureLocalStorageRemove(SESSION_KEY);
}
