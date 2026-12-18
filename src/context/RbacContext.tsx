import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { MOCK_MENUS, MOCK_ROLES } from '../data/rbac';
import {
  byOrder,
  canReparent,
  childrenOf,
  normalizeOrders,
  sanitizePermissions,
  sanitizeRoles,
} from '../rbac/selectors';
import type {
  MenuInput,
  MenuItem,
  PermissionAction,
  Role,
  RoleInput,
  RoleMenuPermission,
} from '../types/rbac';

interface RbacState {
  menus: MenuItem[];
  roles: Role[];
}

export interface RbacContextValue extends RbacState {
  loading: boolean;
  saveMenu: (input: MenuInput, id?: string) => void;
  moveMenu: (id: string, direction: -1 | 1) => void;
  setMenuActive: (id: string, active: boolean) => void;
  setMenuSuperAdminOnly: (id: string, value: boolean) => void;
  revokeMenuGlobally: (id: string) => void;
  restoreMenu: (id: string) => void;
  saveRole: (input: RoleInput, id?: string) => string;
  deleteRole: (id: string) => void;
  setRolePermissions: (
    roleId: string,
    permissions: RoleMenuPermission[]
  ) => void;
}

const RbacContext = createContext<RbacContextValue | null>(null);
const uid = (prefix: string) =>
  `${prefix}-${Math.random().toString(36).slice(2, 9)}`;

/** Every menu change is committed through here so roles are re-sanitised atomically. */
function commitMenus(prev: RbacState, menus: MenuItem[]): RbacState {
  const next = normalizeOrders(menus);
  return { menus: next, roles: sanitizeRoles(prev.roles, next) };
}

export function RbacProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<RbacState>({ menus: [], roles: [] });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Replace with your API calls.
    const t = window.setTimeout(() => {
      setState({
        menus: MOCK_MENUS,
        roles: sanitizeRoles(MOCK_ROLES, MOCK_MENUS),
      });
      setLoading(false);
    }, 350);
    return () => window.clearTimeout(t);
  }, []);

  const patchMenu = useCallback((id: string, fn: (m: MenuItem) => MenuItem) => {
    setState((prev) =>
      commitMenus(
        prev,
        prev.menus.map((m) => (m.id === id ? fn(m) : m))
      )
    );
  }, []);

  const saveMenu = useCallback((input: MenuInput, id?: string) => {
    setState((prev) => {
      if (!canReparent(prev.menus, id ?? null, input.parentId)) return prev;
      if (id) {
        return commitMenus(
          prev,
          prev.menus.map((m) =>
            m.id !== id
              ? m
              : {
                  ...m,
                  ...input,
                  order:
                    m.parentId !== input.parentId
                      ? Number.MAX_SAFE_INTEGER
                      : m.order,
                }
          )
        );
      }
      const siblings = prev.menus.filter((m) => m.parentId === input.parentId);
      const created: MenuItem = {
        id: uid('menu'),
        ...input,
        order: siblings.length,
        active: true,
        superAdminOnly: false,
        revoked: false,
        revokedAt: null,
      };
      return commitMenus(prev, [...prev.menus, created]);
    });
  }, []);

  const moveMenu = useCallback((id: string, direction: -1 | 1) => {
    setState((prev) => {
      const target = prev.menus.find((m) => m.id === id);
      if (!target) return prev;
      const siblings = childrenOf(prev.menus, target.parentId);
      const i = siblings.findIndex((m) => m.id === id);
      const j = i + direction;
      if (i < 0 || j < 0 || j >= siblings.length) return prev;
      const reordered = [...siblings];
      [reordered[i], reordered[j]] = [reordered[j], reordered[i]];
      const order = new Map(reordered.map((m, idx) => [m.id, idx] as const));
      return {
        ...prev,
        menus: prev.menus.map((m) => ({
          ...m,
          order: order.get(m.id) ?? m.order,
        })),
      };
    });
  }, []);

  const setMenuActive = useCallback(
    (id: string, active: boolean) => patchMenu(id, (m) => ({ ...m, active })),
    [patchMenu]
  );
  const setMenuSuperAdminOnly = useCallback(
    (id: string, superAdminOnly: boolean) =>
      patchMenu(id, (m) => ({ ...m, superAdminOnly })),
    [patchMenu]
  );
  const revokeMenuGlobally = useCallback(
    (id: string) =>
      patchMenu(id, (m) => ({
        ...m,
        revoked: true,
        revokedAt: new Date().toISOString(),
      })),
    [patchMenu]
  );
  const restoreMenu = useCallback(
    (id: string) =>
      patchMenu(id, (m) => ({ ...m, revoked: false, revokedAt: null })),
    [patchMenu]
  );

  const saveRole = useCallback((input: RoleInput, id?: string): string => {
    const roleId = id ?? uid('role');
    setState((prev) => ({
      ...prev,
      roles: id
        ? prev.roles.map((r) =>
            r.id !== id
              ? r
              : r.system
                ? { ...r, name: input.name, description: input.description } // code + active are locked
                : { ...r, ...input }
          )
        : [
            ...prev.roles,
            {
              id: roleId,
              ...input,
              system: false,
              userCount: 0,
              permissions: [],
              createdAt: new Date().toISOString(),
            },
          ],
    }));
    return roleId;
  }, []);

  const deleteRole = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      roles: prev.roles.filter((r) => r.id !== id || r.system),
    }));
  }, []);

  const setRolePermissions = useCallback(
    (roleId: string, permissions: RoleMenuPermission[]) => {
      setState((prev) => ({
        ...prev,
        roles: prev.roles.map((r) =>
          r.id !== roleId || r.system
            ? r
            : {
                ...r,
                permissions: sanitizePermissions(permissions, prev.menus),
              }
        ),
      }));
    },
    []
  );

  const value = useMemo<RbacContextValue>(
    () => ({
      ...state,
      loading,
      saveMenu,
      moveMenu,
      setMenuActive,
      setMenuSuperAdminOnly,
      revokeMenuGlobally,
      restoreMenu,
      saveRole,
      deleteRole,
      setRolePermissions,
    }),
    [
      state,
      loading,
      saveMenu,
      moveMenu,
      setMenuActive,
      setMenuSuperAdminOnly,
      revokeMenuGlobally,
      restoreMenu,
      saveRole,
      deleteRole,
      setRolePermissions,
    ]
  );

  return <RbacContext.Provider value={value}>{children}</RbacContext.Provider>;
}

export function useRbac(): RbacContextValue {
  const ctx = useContext(RbacContext);
  if (!ctx) throw new Error('useRbac must be used inside <RbacProvider>');
  return ctx;
}

// kept so unused-import linting stays quiet if you trim features
export type { PermissionAction };
export { byOrder };
