/**
 * Post-selection access APIs. Every call routes through apiClient so the
 * requests inherit the encrypted envelope, bearer token, tenant-stamped
 * headers (X-User-Id / X-Organisation-Id) and retry behaviour used app-wide.
 */
import { apiClient } from './apiClient';
import type { DashboardData } from '../types/session';
import type { OrganizationSummary } from '../types/login';
import type { OrganizationAccess } from '../types/access';

function assertObject(value: unknown, what: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${what} response had an unexpected shape`);
  }
  return value as Record<string, unknown>;
}

/**
 * GET /v1/user/organizations — the organisation memberships for a user,
 * matching the login payload's `organizations` schema exactly.
 */
export async function getUserOrganizations(
  userId: string
): Promise<OrganizationSummary[]> {
  const response = await apiClient.get<{
    organizations: OrganizationSummary[] | null;
  }>('/v1/user/organizations', { query: { userId } });
  const body = assertObject(response.data, 'Organizations');
  return Array.isArray(body.organizations)
    ? (body.organizations as OrganizationSummary[])
    : [];
}

/**
 * POST /v1/user/access — resolves the role-group metadata plus the
 * hierarchical menu tree for the requester. Two shapes share one contract:
 *
 * - org-scoped:  { userId, basicUser: false, organisationId } → the role
 *   granted in that organisation.
 * - basic user:  { userId, basicUser: true }                  → the baseline
 *   menu used by the company-onboarding flow (no organisation attached).
 */
export async function getUserAccess(
  userId: string,
  organizationId: string
): Promise<OrganizationAccess> {
  return requestUserAccess({
    userId,
    basicUser: false,
    organisationId: organizationId,
  });
}

export async function getBasicUserAccess(
  userId: string
): Promise<OrganizationAccess> {
  return requestUserAccess({ userId, basicUser: true });
}

async function requestUserAccess(payload: {
  userId: string;
  basicUser: boolean;
  organisationId?: string;
}): Promise<OrganizationAccess> {
  const response = await apiClient.post<unknown>('/v1/user/access', payload);
  console.log(response.data);
  const body = assertObject(response.data, 'Access');
  const role = assertObject(body.role, 'Access role');
  if (
    typeof role.id !== 'string' ||
    typeof role.name !== 'string' ||
    typeof role.code !== 'string' ||
    typeof body.landingPath !== 'string' ||
    !Array.isArray(body.menus)
  ) {
    throw new Error('Access response had an unexpected shape');
  }
  // Every node must carry a permissions object; the view flag drives both
  // sidebar visibility and route access, so a missing map is a hard error.
  const assertPermissions = (nodes: unknown[]): void => {
    for (const node of nodes) {
      const obj = assertObject(node, 'Access menu');
      const perms = assertObject(obj.permissions, 'Access menu permissions');
      if (typeof perms.view !== 'boolean') {
        throw new Error('Access menu is missing a boolean view permission');
      }
      if (Array.isArray(obj.children)) assertPermissions(obj.children);
    }
  };
  assertPermissions(body.menus);
  return body as unknown as OrganizationAccess;
}

/**
 * GET /v1/dashboard/summary — all dashboard widget data for one
 * organisation, keyed by the user requesting it.
 */
export async function getDashboardSummary(
  userId: string,
  organizationId: string
): Promise<DashboardData> {
  const response = await apiClient.get<unknown>('/v1/dashboard/summary', {
    query: { userId, organizationId },
  });
  const body = assertObject(response.data, 'Dashboard summary');
  if (
    !body.employees ||
    !body.wps ||
    !body.payroll ||
    !Array.isArray(body.services) ||
    !body.trends ||
    !Array.isArray(body.activity) ||
    !Array.isArray(body.pending)
  ) {
    throw new Error('Dashboard summary response had an unexpected shape');
  }
  return body as unknown as DashboardData;
}
