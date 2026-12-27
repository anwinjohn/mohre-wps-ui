import type {
  MenuIconKey,
  MenuItem,
  PermissionAction,
  Role,
  RoleMenuPermission,
} from '../types/rbac';

const VIEW: PermissionAction[] = ['view'];

const m = (
  id: string,
  parentId: string | null,
  label: string,
  path: string,
  icon: MenuIconKey,
  order: number,
  supportedActions: PermissionAction[] = VIEW,
  extra: Partial<MenuItem> = {}
): MenuItem =>
  ({
    id,
    parentId,
    label,
    path,
    icon,
    order,
    supportedActions,
    description: '',
    active: true,
    superAdminOnly: false,
    revoked: false,
    revokedAt: null,
    ...extra,
  }) as MenuItem;

/* Sidebar section per top-level menu. Children inherit their parent's group
   at runtime; the group is only authored here on the parent. */
const GROUP_OF: Record<string, string> = {
  dashboard: 'dashboard',
  employees: 'services',
  wps: 'services',
  remit: 'services',
  mohre: 'services',
  reports: 'services',
  notifications: 'services',
  settings: 'admin',
  help: 'services',
};
const withGroup = (id: string) => ({
  key: id,
  group: GROUP_OF[id] ?? 'account',
  title: '',
  subtitle: '',
  element: '',
  isDashboard: id === 'dashboard',
});

export const MOCK_MENUS: MenuItem[] = [
  m('dashboard', null, 'Dashboard', '/dashboard', 'dashboard', 0, VIEW, {
    description: 'Overview of compliance and payroll.',
    ...withGroup('dashboard'),
  }),

  m('employees', null, 'Employees', '/employees', 'users', 1, VIEW, {
    description: 'Workforce records.',
    ...withGroup('employees'),
  }),
  m(
    'emp-list',
    'employees',
    'Employee List',
    '/employees/list',
    'usersRound',
    0,
    ['view', 'create', 'edit', 'delete', 'upload', 'download', 'export']
  ),
  m(
    'emp-onboard',
    'employees',
    'Onboarding',
    '/employees/onboarding',
    'userCog',
    1,
    ['view', 'create', 'edit', 'submit', 'approve', 'reject']
  ),

  m('wps', null, 'WPS Services', '/wps', 'shield', 2, VIEW, {
    ...withGroup('wps'),
  }),
  m('wps-status', 'wps', 'WPS Status Check', '/wps/status', 'shield', 0, [
    'view',
    'download',
    'export',
  ]),
  m('wps-files', 'wps', 'Salary Files', '/wps/salary-files', 'wallet', 1, [
    'view',
    'create',
    'edit',
    'delete',
    'upload',
    'download',
    'export',
    'submit',
    'approve',
    'reject',
    'approve_l2',
    'release',
  ]),

  m('remit', null, 'Remittances', '/remittances', 'landmark', 3, VIEW, {
    ...withGroup('remit'),
  }),
  m(
    'remit-transfers',
    'remit',
    'Remittance Transfers',
    '/remittances/transfers',
    'wallet',
    0,
    [
      'view',
      'create',
      'upload',
      'download',
      'export',
      'submit',
      'approve',
      'reject',
      'approve_l2',
      'release',
    ]
  ),
  m(
    'remit-benef',
    'remit',
    'Beneficiaries',
    '/remittances/beneficiaries',
    'usersRound',
    1,
    [
      'view',
      'create',
      'edit',
      'delete',
      'upload',
      'download',
      'approve',
      'reject',
    ]
  ),

  m('mohre', null, 'MOHRE Services', '/mohre', 'landmark', 4, VIEW, {
    ...withGroup('mohre'),
  }),
  m(
    'mohre-wage',
    'mohre',
    'Wage Verification',
    '/mohre/wage-verification',
    'fileCheck',
    0,
    ['view', 'upload', 'download', 'submit']
  ),
  m(
    'mohre-est',
    'mohre',
    'Establishment Data',
    '/mohre/establishments',
    'building',
    1,
    ['view', 'download', 'export']
  ),

  m('reports', null, 'Reports & Analytics', '/reports', 'chart', 5, VIEW, {
    ...withGroup('reports'),
  }),
  m(
    'rep-comp',
    'reports',
    'Compliance Reports',
    '/reports/compliance',
    'fileCheck',
    0,
    ['view', 'download', 'export']
  ),
  m('rep-pay', 'reports', 'Payroll Analytics', '/reports/payroll', 'chart', 1, [
    'view',
    'download',
    'export',
  ]),

  m('notifications', null, 'Notifications', '/notifications', 'bell', 6, VIEW, {
    ...withGroup('notifications'),
  }),

  m('settings', null, 'Settings', '/settings', 'settings', 7, VIEW, {
    ...withGroup('settings'),
  }),
  m(
    'set-org',
    'settings',
    'Organisation Profile',
    '/settings/organisation',
    'building',
    0,
    ['view', 'edit']
  ),
  m(
    'set-roles',
    'settings',
    'Roles & Permissions',
    '/settings/roles',
    'key',
    1,
    ['view', 'create', 'edit', 'delete']
  ),
  m(
    'set-menus',
    'settings',
    'Menu Management',
    '/settings/menus',
    'tree',
    2,
    ['view', 'create', 'edit'],
    { superAdminOnly: true }
  ),

  m('help', null, 'Help & Support', '/help', 'help', 8, VIEW, {
    ...withGroup('help'),
  }),
];

const g = (
  menuId: string,
  ...actions: PermissionAction[]
): RoleMenuPermission => ({ menuId, actions });
const now = '2026-01-05T08:00:00.000Z';

// Parent "view" entries and implied actions (view, approve under approve_l2) are omitted on purpose:
// the provider sanitizes on load and adds them.
export const MOCK_ROLES: Role[] = [
  {
    id: 'role-super',
    name: 'Super-Admin',
    code: 'super-admin',
    system: true,
    active: true,
    description:
      'Full access to every menu that has not been revoked. Cannot be edited or removed.',
    userCount: 2,
    permissions: [],
    createdAt: now,
  },
  {
    id: 'role-admin',
    name: 'Company Admin',
    code: 'company-admin',
    system: false,
    active: true,
    description: 'Runs the organisation account day to day.',
    userCount: 4,
    createdAt: now,
    permissions: [
      g('dashboard', 'view'),
      g(
        'emp-list',
        'view',
        'create',
        'edit',
        'delete',
        'upload',
        'download',
        'export'
      ),
      g('emp-onboard', 'view', 'create', 'edit', 'submit'),
      g('wps-status', 'view', 'download', 'export'),
      g('wps-files', 'view', 'download', 'export'),
      g('mohre-wage', 'view', 'upload', 'submit'),
      g('rep-comp', 'view', 'download', 'export'),
      g('rep-pay', 'view'),
      g('notifications', 'view'),
      g('set-org', 'view', 'edit'),
      g('set-roles', 'view'),
      g('help', 'view'),
    ],
  },
  {
    id: 'role-hr',
    name: 'HR Officer',
    code: 'hr-officer',
    system: false,
    active: true,
    description: 'Maintains employee records.',
    userCount: 9,
    createdAt: now,
    permissions: [
      g('dashboard', 'view'),
      g('emp-list', 'view', 'create', 'edit', 'upload', 'download'),
      g('emp-onboard', 'view', 'create', 'edit', 'submit'),
      g('notifications', 'view'),
      g('help', 'view'),
    ],
  },
  {
    id: 'role-maker',
    name: 'Payroll Maker',
    code: 'payroll-maker',
    system: false,
    active: true,
    description:
      'Prepares and uploads wage files and remittances. Cannot approve.',
    userCount: 6,
    createdAt: now,
    permissions: [
      g('dashboard', 'view'),
      g('wps-status', 'view'),
      g('wps-files', 'view', 'create', 'edit', 'upload', 'download', 'submit'),
      g('remit-transfers', 'view', 'create', 'upload', 'submit'),
      g('remit-benef', 'view', 'create', 'edit', 'upload'),
      g('notifications', 'view'),
    ],
  },
  {
    id: 'role-approver',
    name: 'Finance Approver',
    code: 'finance-approver',
    system: false,
    active: true,
    description: 'First-level checker for wage files and remittances.',
    userCount: 3,
    createdAt: now,
    permissions: [
      g('dashboard', 'view'),
      g('wps-files', 'view', 'download', 'approve', 'reject'),
      g('remit-transfers', 'view', 'download', 'approve', 'reject'),
      g('remit-benef', 'view', 'download', 'approve', 'reject'),
      g('rep-pay', 'view', 'download', 'export'),
      g('notifications', 'view'),
    ],
  },
  {
    id: 'role-director',
    name: 'Finance Director',
    code: 'finance-director',
    system: false,
    active: true,
    description: 'Higher approval for large wage files and remittances.',
    userCount: 1,
    createdAt: now,
    permissions: [
      g('dashboard', 'view'),
      g('wps-files', 'view', 'download', 'approve_l2', 'reject'),
      g('remit-transfers', 'view', 'download', 'approve_l2', 'reject'),
      g('rep-pay', 'view', 'download', 'export'),
      g('notifications', 'view'),
    ],
  },
  {
    id: 'role-treasury',
    name: 'Treasury Operator',
    code: 'treasury-operator',
    system: false,
    active: true,
    description: 'Releases approved payments. Cannot approve.',
    userCount: 2,
    createdAt: now,
    permissions: [
      g('dashboard', 'view'),
      g('wps-files', 'view', 'download', 'release'),
      g('remit-transfers', 'view', 'download', 'release'),
      g('notifications', 'view'),
    ],
  },
  {
    id: 'role-view',
    name: 'Viewer',
    code: 'viewer',
    system: false,
    active: false,
    description: 'Read-only access.',
    userCount: 0,
    createdAt: now,
    permissions: [
      g('dashboard', 'view'),
      g('emp-list', 'view'),
      g('wps-status', 'view'),
      g('help', 'view'),
    ],
  },
];
