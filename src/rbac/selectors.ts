import {
  ACTION_BY_ID,
  ALL_ACTIONS,
  PERMISSION_ACTIONS,
  SOD_CONFLICTS,
  SUPER_ADMIN_CODE,
  type MenuItem,
  type MenuLock,
  type PermissionAction,
  type Role,
  type RoleMenuPermission,
  type SidebarNavItem,
  type SodConflict,
} from '../types/rbac';

export const byOrder = (a: MenuItem, b: MenuItem): number => a.order - b.order;

export const childrenOf = (
  menus: MenuItem[],
  parentId: string | null
): MenuItem[] => menus.filter((m) => m.parentId === parentId).sort(byOrder);

export const isSuperAdmin = (role: Pick<Role, 'code'>): boolean =>
  role.code === SUPER_ADMIN_CODE;

/** Actions that can be granted on a menu, in column order. `view` is always supported. */
export const supportedOf = (
  menu: Pick<MenuItem, 'supportedActions'>
): PermissionAction[] =>
  ALL_ACTIONS.filter((a) => a === 'view' || menu.supportedActions.includes(a));

/* ---------- action dependency helpers ---------- */
/**
 * Adds `view` and every required action (when supported) to a set of actions.
 * Returns [] when none of the given actions is supported.
 */
export function withDependencies(
  actions: Iterable<PermissionAction>,
  supported: readonly PermissionAction[]
): PermissionAction[] {
  const set = new Set<PermissionAction>();
  const add = (a: PermissionAction): void => {
    if (set.has(a) || !supported.includes(a)) return;
    set.add(a);
    ACTION_BY_ID[a].requires.forEach(add);
  };
  for (const a of actions) add(a);
  if (set.size > 0) set.add('view');
  return ALL_ACTIONS.filter((a) => set.has(a));
}

/** Removes an action and everything that (transitively) requires it. */
export function withoutAction(
  actions: readonly PermissionAction[],
  action: PermissionAction
): PermissionAction[] {
  const removed = new Set<PermissionAction>([action]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const def of PERMISSION_ACTIONS) {
      if (!removed.has(def.id) && def.requires.some((r) => removed.has(r))) {
        removed.add(def.id);
        changed = true;
      }
    }
  }
  return actions.filter((a) => !removed.has(a));
}

/* ---------- separation of duties ---------- */
export const findConflicts = (
  actions: readonly PermissionAction[]
): SodConflict[] =>
  SOD_CONFLICTS.filter((c) => actions.includes(c.a) && actions.includes(c.b));

export interface MenuConflict {
  menuId: string;
  conflicts: SodConflict[];
}

export function grantsConflicts(
  grants: Grants,
  menus: MenuItem[]
): MenuConflict[] {
  const known = new Set(menus.map((m) => m.id));
  return Object.entries(grants)
    .filter(([menuId]) => known.has(menuId))
    .map(([menuId, actions]) => ({ menuId, conflicts: findConflicts(actions) }))
    .filter((x) => x.conflicts.length > 0);
}

/* ---------- locks ---------- */
/** Resolves a menu's effective lock, walking up its ancestors. Precedence: revoked > super-admin-only > inactive. */
export function getMenuLock(
  menu: MenuItem,
  menus: MenuItem[]
): MenuLock | null {
  let cur: MenuItem | undefined = menu;
  let superOnly = false;
  let inactive = false;
  while (cur) {
    if (cur.revoked) return 'revoked';
    if (cur.superAdminOnly) superOnly = true;
    if (!cur.active) inactive = true;
    const parentId: string | null = cur.parentId;
    cur = parentId ? menus.find((m) => m.id === parentId) : undefined;
  }
  return superOnly ? 'super-admin-only' : inactive ? 'inactive' : null;
}

/** Locks that make a menu un-assignable to standard roles. */
export const isRoleLocked = (lock: MenuLock | null): boolean =>
  lock === 'revoked' || lock === 'super-admin-only';

export function isMenuLockedForRoles(
  menus: MenuItem[],
  menuId: string
): boolean {
  const m = menus.find((x) => x.id === menuId);
  return !m || isRoleLocked(getMenuLock(m, menus));
}

/** Two levels max; a menu with children can't become a child. */
export function canReparent(
  menus: MenuItem[],
  menuId: string | null,
  parentId: string | null
): boolean {
  if (parentId === null) return true;
  if (parentId === menuId) return false;
  const parent = menus.find((m) => m.id === parentId);
  if (!parent || parent.parentId !== null) return false;
  if (menuId !== null && menus.some((m) => m.parentId === menuId)) return false;
  return true;
}

export function normalizeOrders(menus: MenuItem[]): MenuItem[] {
  const groups = new Map<string | null, MenuItem[]>();
  for (const m of menus) {
    const g = groups.get(m.parentId) ?? [];
    g.push(m);
    groups.set(m.parentId, g);
  }
  const order = new Map<string, number>();
  groups.forEach((list) =>
    list.sort(byOrder).forEach((m, i) => order.set(m.id, i))
  );
  return menus.map((m) => ({ ...m, order: order.get(m.id) ?? m.order }));
}

/* ---------- permission sanitising ---------- */
export function sanitizePermissions(
  perms: RoleMenuPermission[],
  menus: MenuItem[]
): RoleMenuPermission[] {
  const byId = new Map(menus.map((m) => [m.id, m] as const));
  const assignable = (id: string): boolean => {
    const m = byId.get(id);
    return !!m && !isRoleLocked(getMenuLock(m, menus));
  };
  const next = new Map<string, Set<PermissionAction>>();

  for (const p of perms) {
    const menu = byId.get(p.menuId);
    if (!menu || !assignable(p.menuId)) continue;
    // drops unsupported actions, adds `view` and required actions
    const actions = withDependencies(p.actions, supportedOf(menu));
    if (actions.length > 0) next.set(p.menuId, new Set(actions));
  }
  for (const id of [...next.keys()]) {
    const parentId = byId.get(id)?.parentId;
    if (parentId && !next.has(parentId) && assignable(parentId)) {
      next.set(parentId, new Set<PermissionAction>(['view']));
    }
  }
  return [...next.entries()].map(([menuId, set]) => ({
    menuId,
    actions: ALL_ACTIONS.filter((a) => set.has(a)),
  }));
}

export const sanitizeRoles = (roles: Role[], menus: MenuItem[]): Role[] =>
  roles.map((r) =>
    r.system
      ? r
      : { ...r, permissions: sanitizePermissions(r.permissions, menus) }
  );

/* ---------- editable grants (matrix draft) ---------- */
export type Grants = Record<string, PermissionAction[]>;
export type CheckState = 'all' | 'some' | 'none';

export const toGrants = (perms: RoleMenuPermission[]): Grants =>
  Object.fromEntries(perms.map((p) => [p.menuId, [...p.actions]]));

export const toPermissions = (g: Grants): RoleMenuPermission[] =>
  Object.entries(g)
    .filter(([, actions]) => actions.length > 0)
    .map(([menuId, actions]) => ({ menuId, actions }));

export function grantsEqual(a: Grants, b: Grants): boolean {
  const ka = Object.keys(a).filter((k) => (a[k] ?? []).length > 0);
  const kb = Object.keys(b).filter((k) => (b[k] ?? []).length > 0);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => {
    const x = a[k] ?? [];
    const y = b[k] ?? [];
    return x.length === y.length && x.every((v) => y.includes(v));
  });
}

/** Single-cell toggle with dependency rules. */
export function setCell(
  grants: Grants,
  menus: MenuItem[],
  menuId: string,
  action: PermissionAction,
  on: boolean
): Grants {
  const menu = menus.find((m) => m.id === menuId);
  if (!menu || isRoleLocked(getMenuLock(menu, menus))) return grants;
  const supported = supportedOf(menu);
  if (!supported.includes(action)) return grants; // not applicable to this menu

  const next: Grants = { ...grants };
  const has = (id: string): PermissionAction[] => next[id] ?? [];
  const put = (id: string, actions: PermissionAction[]) => {
    if (actions.length > 0)
      next[id] = ALL_ACTIONS.filter((a) => actions.includes(a));
    else delete next[id];
  };

  if (on) {
    // adds `view` and required actions (e.g. higher approval => approve)
    put(menuId, withDependencies([...has(menuId), action], supported));
    if (menu.parentId) put(menu.parentId, [...has(menu.parentId), 'view']); // child implies parent view
  } else if (action === 'view') {
    put(menuId, []); // no view => no access at all
    menus.filter((m) => m.parentId === menuId).forEach((c) => put(c.id, [])); // parent off => children off
  } else {
    put(menuId, withoutAction(has(menuId), action)); // also clears dependents
  }
  return next;
}

/** Row "all": a parent row applies to itself + its children; a child row to itself. */
export function setMenuAll(
  grants: Grants,
  menus: MenuItem[],
  menuId: string,
  on: boolean
): Grants {
  const menu = menus.find((m) => m.id === menuId);
  if (!menu) return grants;
  const targets = [menu, ...menus.filter((m) => m.parentId === menuId)];
  let next = grants;
  for (const t of targets) {
    if (on)
      for (const a of supportedOf(t))
        next = setCell(next, menus, t.id, a, true);
    else next = setCell(next, menus, t.id, 'view', false);
  }
  return next;
}

/** Column "all" over the rows currently in scope (respects search). Unsupported rows are skipped. */
export function setColumn(
  grants: Grants,
  menus: MenuItem[],
  action: PermissionAction,
  on: boolean,
  scopeIds: string[]
): Grants {
  let next = grants;
  for (const id of scopeIds) next = setCell(next, menus, id, action, on);
  return next;
}

const toState = (count: number, total: number): CheckState =>
  total === 0 || count === 0 ? 'none' : count === total ? 'all' : 'some';

export function columnState(
  grants: Grants,
  menus: MenuItem[],
  action: PermissionAction,
  scopeIds: string[]
): CheckState {
  const ids = scopeIds.filter((id) => {
    const m = menus.find((x) => x.id === id);
    return (
      !!m &&
      !isRoleLocked(getMenuLock(m, menus)) &&
      supportedOf(m).includes(action)
    );
  });
  return toState(
    ids.filter((id) => (grants[id] ?? []).includes(action)).length,
    ids.length
  );
}

export function rowState(
  grants: Grants,
  menus: MenuItem[],
  menuId: string
): CheckState {
  const targets = [
    menuId,
    ...menus.filter((m) => m.parentId === menuId).map((m) => m.id),
  ]
    .map((id) => menus.find((m) => m.id === id))
    .filter((m): m is MenuItem => !!m && !isRoleLocked(getMenuLock(m, menus)));
  let total = 0;
  let count = 0;
  for (const t of targets) {
    const supported = supportedOf(t);
    total += supported.length;
    count += (grants[t.id] ?? []).filter((a) => supported.includes(a)).length;
  }
  return toState(count, total);
}

/* ---------- runtime check (guards, buttons) ---------- */
export function can(
  role: Role | undefined,
  menus: MenuItem[],
  menuId: string,
  action: PermissionAction
): boolean {
  if (!role || !role.active) return false;
  const menu = menus.find((m) => m.id === menuId);
  if (!menu) return false;
  const lock = getMenuLock(menu, menus);
  if (lock === 'revoked' || lock === 'inactive') return false;
  if (isSuperAdmin(role)) return supportedOf(menu).includes(action);
  if (lock === 'super-admin-only') return false;
  return role.permissions.some(
    (p) => p.menuId === menuId && p.actions.includes(action)
  );
}

/* ---------- Sidebar integration ---------- */
export function buildSidebarNav(
  menus: MenuItem[],
  role: Role | undefined
): SidebarNavItem[] {
  if (!role || !role.active) return [];
  const superAdmin = isSuperAdmin(role);
  const granted = new Set(
    role.permissions
      .filter((p) => p.actions.includes('view'))
      .map((p) => p.menuId)
  );
  const visible = (m: MenuItem): boolean => {
    const lock = getMenuLock(m, menus);
    if (lock === 'revoked' || lock === 'inactive') return false;
    if (lock === 'super-admin-only') return superAdmin;
    return superAdmin || granted.has(m.id);
  };
  const leaf = (m: MenuItem): SidebarNavItem => ({
    id: m.id,
    label: m.label,
    path: m.path,
    icon: m.icon,
    children: [],
  });
  return childrenOf(menus, null)
    .filter(visible)
    .map((p) => ({
      ...leaf(p),
      children: childrenOf(menus, p.id).filter(visible).map(leaf),
    }));
}
