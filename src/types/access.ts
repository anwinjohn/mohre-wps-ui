import type { MenuIconKey } from './rbac';

export type MenuPermissions = Record<string, boolean>;

/**
 * One sidebar entry in the role's menu tree, exactly as returned by
 * GET /v1/user/access. The backend filters the tree to what the user's
 * role-group in this organisation may see; depth is max 2 (group → item).
 * `permissions` carries granular action flags (view/create/edit/delete/
 * upload/approve/… plus custom organisation-specific keys). `view: true`
 * is the gate for sidebar visibility and route access.
 */
export interface AccessMenuNode {
  id: string;
  label: string;
  subtitle: string;
  path: string;
  icon: MenuIconKey;
  /** Sidebar section, e.g. `services`, `insights`, `account`. */
  group: string;
  order: number;
  /** Marks the dashboard view used as the landing page after selection. */
  isDashboard: boolean;
  /** Granular action flags for this node. Missing keys mean denied. */
  permissions: MenuPermissions;
  children: AccessMenuNode[];
}

export interface AccessRole {
  id: string;
  name: string;
  code: string;
}

/** Role-group + menu tree for one user in one organisation. */
export interface OrganizationAccess {
  role: AccessRole;
  /** Where the app lands right after selection (a path from the tree). */
  landingPath: string;
  menus: AccessMenuNode[];
}
