import type { AppUser, Role, TenantMembership } from '../types/session';

export interface AccountSnapshot {
  user: AppUser;
  tenants: TenantMembership[];
}

export interface PageAccessEntry {
  tenantId: string;
  path: string;
  pageKey: string;
  allowed: boolean;
  at?: string;
}

const SESSION_KEY = 'wps.session';
const AUDIT_KEY = 'wps.audit';

// Demo organisation memberships for the signed-in user. Replace with a
// `GET /me` style call.
const DEMO_TENANTS: TenantMembership[] = [
  {
    tenantId: 't-1',
    name: 'Al Rostamani International Exchange',
    role: 'admin',
  },
  { tenantId: 't-2', name: 'Gulf Logistics LLC', role: 'viewer' },
];

const wait = (ms = 400) => new Promise((r) => setTimeout(r, ms));

function nameFromEmail(email: string): string {
  const local = email.split('@')[0] ?? '';
  return (
    local
      .split(/[._-]+/)
      .filter(Boolean)
      .map((p) => p[0].toUpperCase() + p.slice(1))
      .join(' ') || 'User'
  );
}

export async function apiSignIn(
  email: string,
  _password: string
): Promise<AccountSnapshot> {
  await wait();
  const snapshot: AccountSnapshot = {
    user: { id: 'u-1', email, name: nameFromEmail(email) },
    tenants: DEMO_TENANTS,
  };
  persistSession(snapshot);
  return snapshot;
}

export async function apiSignUp(
  name: string,
  email: string,
  _password: string
): Promise<AccountSnapshot> {
  await wait();
  const snapshot: AccountSnapshot = {
    user: { id: 'u-1', email, name: name || nameFromEmail(email) },
    tenants: DEMO_TENANTS,
  };
  persistSession(snapshot);
  return snapshot;
}

export async function apiSignOut(): Promise<void> {
  await wait(150);
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // storage unavailable (private mode) - session just won't persist
  }
}

export function persistSession(snapshot: AccountSnapshot): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(snapshot));
  } catch {
    // non-fatal: app still works, session just won't survive reload
  }
}

export function restoreSession(): AccountSnapshot | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AccountSnapshot;
    if (!parsed?.user?.email || !Array.isArray(parsed.tenants)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function logPageAccess(entry: PageAccessEntry): Promise<void> {
  // Audit trail buffer. Point this at the compliance API when available.
  try {
    const raw = localStorage.getItem(AUDIT_KEY);
    const log: PageAccessEntry[] = raw
      ? (JSON.parse(raw) as PageAccessEntry[])
      : [];
    log.push({ ...entry, at: new Date().toISOString() });
    localStorage.setItem(AUDIT_KEY, JSON.stringify(log.slice(-500)));
  } catch {
    // auditing must never break navigation
  }
}

export async function fetchTenants(): Promise<TenantMembership[]> {
  await wait(150);
  return DEMO_TENANTS;
}

export type { Role };
