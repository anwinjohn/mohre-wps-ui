export const SUPER_ADMIN_CODE = 'super-admin';
export const MENU_GROUPS = [
  'dashboard',
  'services',
  'payroll',
  'mohre',
  'admin',
] as const;

/* ================= actions ================= */
export type PermissionAction =
  | 'view'
  | 'create'
  | 'edit'
  | 'delete'
  | 'upload'
  | 'download'
  | 'export'
  | 'submit'
  | 'approve'
  | 'reject'
  | 'approve_l2'
  | 'release';

export type ActionGroupId = 'access' | 'records' | 'files' | 'workflow';

export interface ActionGroup {
  id: ActionGroupId;
  label: string;
}

export interface ActionDef {
  id: PermissionAction;
  label: string;
  short: string; // column header
  group: ActionGroupId;
  description: string;
  /** Extra actions this one needs. `view` is implied for every action and is not listed. */
  requires: readonly PermissionAction[];
  /** Highlighted in the UI: moves money, removes data or finalises a decision. */
  critical: boolean;
}

export const ACTION_GROUPS: readonly ActionGroup[] = [
  { id: 'access', label: 'Access' },
  { id: 'records', label: 'Records' },
  { id: 'files', label: 'Files' },
  { id: 'workflow', label: 'Approval workflow' },
];

/** Order matters: it is the column order, grouped. */
export const PERMISSION_ACTIONS: readonly ActionDef[] = [
  {
    id: 'view',
    label: 'View / Access',
    short: 'View',
    group: 'access',
    requires: [],
    critical: false,
    description: 'See the menu and its data.',
  },

  {
    id: 'create',
    label: 'Create',
    short: 'Create',
    group: 'records',
    requires: [],
    critical: false,
    description: 'Create new records.',
  },
  {
    id: 'edit',
    label: 'Edit',
    short: 'Edit',
    group: 'records',
    requires: [],
    critical: false,
    description: 'Change existing records.',
  },
  {
    id: 'delete',
    label: 'Delete',
    short: 'Delete',
    group: 'records',
    requires: [],
    critical: true,
    description: 'Permanently remove records.',
  },

  {
    id: 'upload',
    label: 'Upload',
    short: 'Upload',
    group: 'files',
    requires: [],
    critical: false,
    description: 'Upload files such as wage (SIF) files or beneficiary lists.',
  },
  {
    id: 'download',
    label: 'Download',
    short: 'Download',
    group: 'files',
    requires: [],
    critical: false,
    description: 'Download files, statements and receipts.',
  },
  {
    id: 'export',
    label: 'Export',
    short: 'Export',
    group: 'files',
    requires: [],
    critical: false,
    description: 'Export data sets and reports (CSV, Excel, PDF).',
  },

  {
    id: 'submit',
    label: 'Submit for approval',
    short: 'Submit',
    group: 'workflow',
    requires: [],
    critical: false,
    description: 'Send a prepared item into the approval workflow.',
  },
  {
    id: 'approve',
    label: 'Approve',
    short: 'Approve',
    group: 'workflow',
    requires: [],
    critical: true,
    description: 'First-level approval.',
  },
  {
    id: 'reject',
    label: 'Reject',
    short: 'Reject',
    group: 'workflow',
    requires: [],
    critical: false,
    description: 'Reject or return an item to the maker.',
  },
  {
    id: 'approve_l2',
    label: 'Higher approval',
    short: 'Higher approval',
    group: 'workflow',
    requires: ['approve'],
    critical: true,
    description:
      'Second-level approval for items above the first-level limit. Includes first-level approval.',
  },
  {
    id: 'release',
    label: 'Release / Execute',
    short: 'Release',
    group: 'workflow',
    requires: [],
    critical: true,
    description:
      'Release approved payments, wage files or remittances for processing.',
  },
];

export const ALL_ACTIONS: readonly PermissionAction[] = PERMISSION_ACTIONS.map(
  (a) => a.id
);

export const ACTION_BY_ID = Object.fromEntries(
  PERMISSION_ACTIONS.map((a) => [a.id, a] as const)
) as Record<PermissionAction, ActionDef>;

/* ================= separation of duties ================= */
export interface SodConflict {
  a: PermissionAction;
  b: PermissionAction;
  reason: string;
}

/** Pairs that should not normally sit on the same role + menu (maker-checker). */
export const SOD_CONFLICTS: readonly SodConflict[] = [
  {
    a: 'create',
    b: 'approve',
    reason: 'The person who prepares an item should not approve it.',
  },
  {
    a: 'upload',
    b: 'approve',
    reason: 'The person who uploads a file should not approve it.',
  },
  {
    a: 'submit',
    b: 'approve',
    reason: 'The person who submits an item should not approve it.',
  },
  {
    a: 'approve',
    b: 'release',
    reason: 'Approving and releasing funds should be separate duties.',
  },
];

/* ================= menus ================= */
export const MENU_ICON_KEYS = [
  'dashboard',
  'users',
  'usersRound',
  'shield',
  'landmark',
  'chart',
  'bell',
  'settings',
  'help',
  'fileCheck',
  'fileCog',
  'hardHat',
  'building',
  'key',
  'tree',
  'userCog',
  'calendar',
  'history',
  'link',
  'wallet',
] as const;
export type MenuIconKey = (typeof MENU_ICON_KEYS)[number];

/** Flat list + parentId + order: re-parenting and reordering are single-field edits. Max depth is 2. */
export interface MenuItem {
  id: string;
  parentId: string | null;
  label: string;
  path: string;
  icon: MenuIconKey;
  description: string;
  order: number; // position among siblings (same parentId)
  /** Actions that make sense on this menu. `view` is always included. */
  supportedActions: PermissionAction[];
  active: boolean;
  superAdminOnly: boolean;
  revoked: boolean; // global revoke
  revokedAt: string | null;

  key: string;
  /** Sidebar section. Children inherit their parent's group. e.g. `account` */
  group: string;
  /** Page header title. */
  title: string;
  /** Page header subtitle / description. */
  subtitle: string;
  /** Component module reference. e.g. `../pages/RoleManagement` */
  element: string;
  /** Marks this item as a Dashboard view (used for role-landing mapping). */
  isDashboard: boolean;
}
export type MenuInput = Pick<
  MenuItem,
  | 'label'
  | 'path'
  | 'icon'
  | 'description'
  | 'parentId'
  | 'supportedActions'
  | 'key'
  | 'group'
  | 'title'
  | 'subtitle'
  | 'element'
  | 'isDashboard'
  | 'superAdminOnly'
>;

/* ================= roles ================= */
export interface RoleMenuPermission {
  menuId: string;
  actions: PermissionAction[]; // non-empty implies 'view'
}

export interface Role {
  id: string;
  name: string;
  code: string; // slug, unique
  description: string;
  active: boolean;
  system: boolean; // protected: cannot be deleted, deactivated or re-coded
  userCount: number; // read-only, comes from the backend
  permissions: RoleMenuPermission[]; // Super-Admin leaves this empty (implicit full access)
  createdAt: string;
}
export type RoleInput = Pick<Role, 'name' | 'code' | 'description' | 'active'>;

export type MenuLock = 'revoked' | 'super-admin-only' | 'inactive';

/** What `Sidebar` renders. */
export interface SidebarNavItem {
  id: string;
  label: string;
  path: string;
  icon: MenuIconKey;
  children: SidebarNavItem[];
}
