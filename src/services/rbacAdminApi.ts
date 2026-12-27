/**
 * RBAC admin APIs: menu catalogue and role definitions backing the
 * Menu Management and Role Management screens. Every call routes through
 * apiClient so requests inherit the encrypted envelope, bearer token,
 * tenant-stamped headers and retry behaviour used app-wide.
 */
import { apiClient } from './apiClient';
import type {
  MenuItem,
  MenuInput,
  Role,
  RoleInput,
  RoleMenuPermission,
} from '../types/rbac';

function assertObject(value: unknown, what: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${what} response had an unexpected shape`);
  }
  return value as Record<string, unknown>;
}

function assertArray(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`${what} response had an unexpected shape`);
  }
  return value;
}

/** Accepts both flat `{ menus: [...] }` and bare-array listings. */
function listOf(body: Record<string, unknown>, key: string): unknown[] {
  const inner = key in body ? body[key] : body;
  return assertArray(inner, key.charAt(0).toUpperCase() + key.slice(1));
}

/* ---------- menus ---------- */

/** GET /v1/admin/menus — full menu catalogue (parents + children, any role). */
export async function getMenus(): Promise<MenuItem[]> {
  const response = await apiClient.get<unknown>('/v1/admin/menus');
  const body = assertObject(response.data, 'Menus');
  return listOf(body, 'menus') as MenuItem[];
}

/** POST /v1/admin/menus — creates a menu and returns the persisted record. */
export async function createMenu(input: MenuInput): Promise<MenuItem> {
  const response = await apiClient.post<unknown>('/v1/admin/menus', input);
  return assertObject(response.data, 'Menu') as unknown as MenuItem;
}

/** PUT /v1/admin/menus/{id} — full menu update. */
export async function updateMenu(
  id: string,
  input: MenuInput
): Promise<MenuItem> {
  const response = await apiClient.put<unknown>(`/v1/admin/menus/${id}`, input);
  return assertObject(response.data, 'Menu') as unknown as MenuItem;
}

/** PATCH /v1/admin/menus/{id} — partial flag update (active/superAdminOnly/revoked). */
export async function patchMenu(
  id: string,
  changes: Partial<Pick<MenuItem, 'active' | 'superAdminOnly' | 'revoked'>>
): Promise<void> {
  await apiClient.patch<unknown>(`/v1/admin/menus/${id}`, changes);
}

/** PATCH /v1/admin/menus/{id}/order — sibling reorder (also used for move). */
export async function reorderMenu(id: string, order: number): Promise<void> {
  await apiClient.patch<unknown>(`/v1/admin/menus/${id}/order`, { order });
}

/* ---------- roles ---------- */

/** GET /v1/admin/roles — all roles with their menu permissions. */
export async function getRoles(): Promise<Role[]> {
  const response = await apiClient.get<unknown>('/v1/admin/roles');
  const body = assertObject(response.data, 'Roles');
  return listOf(body, 'roles') as Role[];
}

/** POST /v1/admin/roles — creates a role; the response carries the server id. */
export async function createRole(input: RoleInput): Promise<Role> {
  const response = await apiClient.post<unknown>('/v1/admin/roles', input);
  return assertObject(response.data, 'Role') as unknown as Role;
}

/** PUT /v1/admin/roles/{id} — updates the role's editable fields. */
export async function updateRole(id: string, input: RoleInput): Promise<Role> {
  const response = await apiClient.put<unknown>(`/v1/admin/roles/${id}`, input);
  return assertObject(response.data, 'Role') as unknown as Role;
}

/** DELETE /v1/admin/roles/{id} — permanently removes the role and its grants. */
export async function deleteRoleApi(id: string): Promise<void> {
  await apiClient.delete<unknown>(`/v1/admin/roles/${id}`);
}

/** PUT /v1/admin/roles/{id}/permissions — replaces the role's menu grants. */
export async function setRolePermissionsApi(
  roleId: string,
  permissions: RoleMenuPermission[]
): Promise<Role> {
  const response = await apiClient.put<unknown>(
    `/v1/admin/roles/${roleId}/permissions`,
    { permissions }
  );
  return assertObject(response.data, 'Role') as unknown as Role;
}
