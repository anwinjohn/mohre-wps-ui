import {
  secureLocalStorageGet,
  secureLocalStorageSet,
} from '../services/secureStorage';
import type { AppUser } from '../types/session';

export interface PageAccessEntry {
  tenantId: string;
  path: string;
  pageKey: string;
  allowed: boolean;
  at?: string;
}

const AUDIT_KEY = 'wps.audit';

export async function logPageAccess(entry: PageAccessEntry): Promise<void> {
  // Audit trail buffer. Point this at the compliance API when available.
  try {
    const raw = await secureLocalStorageGet(AUDIT_KEY);
    const log: PageAccessEntry[] = raw
      ? (JSON.parse(raw) as PageAccessEntry[])
      : [];
    log.push({ ...entry, at: new Date().toISOString() });
    secureLocalStorageSet(AUDIT_KEY, JSON.stringify(log.slice(-500)));
    // localStorage.setItem(AUDIT_KEY, JSON.stringify(log.slice(-500)));
  } catch {
    // auditing must never break navigation
  }
}

/** Best-effort display name for surfaces that render before the session loads. */
export function fallbackNameFromEmail(email: string): string {
  const local = email.split('@')[0] ?? '';
  return (
    local
      .split(/[._-]+/)
      .filter(Boolean)
      .map((p) => p[0].toUpperCase() + p.slice(1))
      .join(' ') || 'User'
  );
}

export function userFromEmail(email: string): AppUser {
  return { id: '', email, name: fallbackNameFromEmail(email) };
}
