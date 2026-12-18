import type { Role } from '../types/rbac';

export const SUPER_ADMIN_KEY = 'super-admin';

export const isSuperAdminCode = (code: string): boolean =>
  code === SUPER_ADMIN_KEY || code.startsWith(`${SUPER_ADMIN_KEY}-`);

export const isSuperAdminRole = (
  role: Pick<Role, 'code'> | null | undefined
): boolean => !!role && isSuperAdminCode(role.code);

export const slugify = (s: string): string =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** Next free Super-Admin code: `super-admin`, then `super-admin-<name>`, then numbered. */
export function superAdminCodeFor(name: string, takenCodes: string[]): string {
  if (!takenCodes.includes(SUPER_ADMIN_KEY)) return SUPER_ADMIN_KEY;
  const slug = slugify(name).replace(/^super-admin-?/, '') || 'role';
  let candidate = `${SUPER_ADMIN_KEY}-${slug}`;
  for (let n = 2; takenCodes.includes(candidate); n += 1) {
    candidate = `${SUPER_ADMIN_KEY}-${slug}-${n}`;
  }
  return candidate;
}
