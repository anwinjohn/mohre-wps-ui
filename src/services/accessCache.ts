import type { OrganizationAccess } from '../types/access';
import {
  secureLocalStorageGet,
  secureLocalStorageSet,
  secureLocalStorageRemove,
  secureLocalStorageKeys,
} from './secureStorage';

/**
 * Session-scoped cache for the /v1/user/access payload. The endpoint is
 * resolved once per user+organisation (or basic-user) context and persisted
 * so a browser refresh rehydrates the sidebar, navbar and route guards
 * immediately without re-calling the API. Cleared on sign-out and on any
 * organisation switch / basic-mode entry that changes the context key.
 */

const KEY_PREFIX = 'wps_connect_access.';

export type AccessContext =
  | { kind: 'org'; organisationId: string }
  | { kind: 'basic' };

function cacheKey(userId: string, context: AccessContext): string {
  return `${KEY_PREFIX}${userId}.${
    context.kind === 'basic' ? 'basic' : context.organisationId
  }`;
}

export async function loadCachedAccess(
  userId: string,
  context: AccessContext
): Promise<OrganizationAccess | null> {
  try {
    const raw = await secureLocalStorageGet(cacheKey(userId, context));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const obj = parsed as Partial<OrganizationAccess>;
    if (
      !obj.role ||
      typeof obj.landingPath !== 'string' ||
      !Array.isArray(obj.menus)
    )
      return null;
    return parsed as OrganizationAccess;
  } catch {
    return null;
  }
}

export function cacheAccess(
  userId: string,
  context: AccessContext,
  access: OrganizationAccess
): void {
  void secureLocalStorageSet(
    cacheKey(userId, context),
    JSON.stringify(access)
  ).catch(() => {
    /* cache write failure is non-fatal */
  });
}

/** Clears every cached access payload for this user (or all users on sign-out). */
export function clearCachedAccess(userId?: string): void {
  const prefix = userId ? `${KEY_PREFIX}${userId}.` : KEY_PREFIX;
  try {
    for (const key of secureLocalStorageKeys(prefix))
      secureLocalStorageRemove(key);
  } catch {
    /* storage may be disabled */
  }
}
