import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  createMenu,
  createRole,
  deleteRoleApi,
  getMenus,
  getRoles,
  patchMenu as patchMenuApi,
  reorderMenu,
  setRolePermissionsApi,
  updateMenu,
  updateRole,
} from '../services/rbacAdminApi';
import {
  canReparent,
  childrenOf,
  normalizeOrders,
  sanitizePermissions,
  sanitizeRoles,
} from '../rbac/selectors';
import type {
  MenuInput,
  MenuItem,
  Role,
  RoleInput,
  RoleMenuPermission,
} from '../types/rbac';
import { useSession } from './useSession';

interface RbacState {
  menus: MenuItem[];
  roles: Role[];
}

export interface RbacContextValue extends RbacState {
  loading: boolean;
  /** Set when the initial load (or a mutation round-trip) failed. */
  error: string | null;
  retry: () => void;
  saveMenu: (input: MenuInput, id?: string) => Promise<void>;
  moveMenu: (id: string, direction: -1 | 1) => Promise<void>;
  setMenuActive: (id: string, active: boolean) => Promise<void>;
  setMenuSuperAdminOnly: (id: string, value: boolean) => Promise<void>;
  revokeMenuGlobally: (id: string) => Promise<void>;
  restoreMenu: (id: string) => Promise<void>;
  saveRole: (input: RoleInput, id?: string) => Promise<string>;
  deleteRole: (id: string) => Promise<void>;
  setRolePermissions: (
    roleId: string,
    permissions: RoleMenuPermission[]
  ) => Promise<void>;
}

const RbacContext = createContext<RbacContextValue | null>(null);

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'The request failed. Please try again.';
}

/** Every menu change is committed through here so roles are re-sanitised atomically. */
function commitMenus(prev: RbacState, menus: MenuItem[]): RbacState {
  const next = normalizeOrders(menus);
  return { menus: next, roles: sanitizeRoles(prev.roles, next) };
}

export function RbacProvider({ children }: { children: ReactNode }) {
  const { status } = useSession();
  const [state, setState] = useState<RbacState>({ menus: [], roles: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadSeq, setLoadSeq] = useState(0);

  // Wait for the session to resolve before the first load: the admin
  // endpoints require an access token, and firing while status is still
  // 'loading' or 'anonymous' only produces a 401 the user must retry.
  const ready = status === 'authenticated';

  useEffect(() => {
    if (!ready) return;
    let active = true;
    setLoading(true);
    setError(null);
    const work = Promise.all([getMenus(), getRoles()]);
    void work
      .then(([menus, roles]) => {
        if (!active) return;
        setState({ menus, roles: sanitizeRoles(roles, menus) });
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(errorMessage(err));
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [ready, loadSeq]);

  const retry = useCallback(() => setLoadSeq((n) => n + 1), []);

  const run = useCallback(
    async (mutation: () => Promise<void>) => {
      setError(null);
      try {
        await mutation();
      } catch (err) {
        setError(errorMessage(err));
        // A failed mutation may have left the server and client out of
        // step; reload the catalogue so the UI reflects the stored truth.
        try {
          const [menus, roles] = await Promise.all([getMenus(), getRoles()]);
          setState({ menus, roles: sanitizeRoles(roles, menus) });
        } catch {
          /* keep showing the optimistic state plus the error banner */
        }
      }
    },
    []
  );

  const patchMenu = useCallback((id: string, fn: (m: MenuItem) => MenuItem) => {
    setState((prev) =>
      commitMenus(
        prev,
        prev.menus.map((m) => (m.id === id ? fn(m) : m))
      )
    );
  }, []);

  const saveMenu = useCallback(
    (input: MenuInput, id?: string) =>
      run(async () => {
        if (id) {
          setState((prev) => {
            if (!canReparent(prev.menus, id, input.parentId)) return prev;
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
          });
          await updateMenu(id, input);
        } else {
          await createMenu(input);
          const menus = await getMenus();
          setState((prev) => commitMenus(prev, menus));
        }
      }),
    [run]
  );

  const moveMenu = useCallback(
    (id: string, direction: -1 | 1) =>
      run(async () => {
        let movedIds: { id: string; order: number }[] = [];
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
          movedIds = [...order.entries()].map(([mid, ord]) => ({
            id: mid,
            order: ord,
          }));
          return {
            ...prev,
            menus: prev.menus.map((m) => ({
              ...m,
              order: order.get(m.id) ?? m.order,
            })),
          };
        });
        await Promise.all(
          movedIds.map((m) => reorderMenu(m.id, m.order))
        );
      }),
    [run]
  );

  const setMenuActive = useCallback(
    (id: string, active: boolean) =>
      run(async () => {
        patchMenu(id, (m) => ({ ...m, active }));
        await patchMenuApi(id, { active });
      }),
    [run, patchMenu]
  );
  const setMenuSuperAdminOnly = useCallback(
    (id: string, superAdminOnly: boolean) =>
      run(async () => {
        patchMenu(id, (m) => ({ ...m, superAdminOnly }));
        await patchMenuApi(id, { superAdminOnly });
      }),
    [run, patchMenu]
  );
  const revokeMenuGlobally = useCallback(
    (id: string) =>
      run(async () => {
        patchMenu(id, (m) => ({
          ...m,
          revoked: true,
          revokedAt: new Date().toISOString(),
        }));
        await patchMenuApi(id, { revoked: true });
      }),
    [run, patchMenu]
  );
  const restoreMenu = useCallback(
    (id: string) =>
      run(async () => {
        patchMenu(id, (m) => ({ ...m, revoked: false, revokedAt: null }));
        await patchMenuApi(id, { revoked: false });
      }),
    [run, patchMenu]
  );

  const saveRole = useCallback(
    async (input: RoleInput, id?: string): Promise<string> => {
      setError(null);
      if (id) {
        try {
          setState((prev) => ({
            ...prev,
            roles: prev.roles.map((r) =>
              r.id !== id
                ? r
                : r.system
                  ? { ...r, name: input.name, description: input.description }
                  : { ...r, ...input }
            ),
          }));
          await updateRole(id, input);
          return id;
        } catch (err) {
          setError(errorMessage(err));
          throw err;
        }
      }
      const created = await createRole(input);
      setState((prev) => ({ ...prev, roles: [...prev.roles, created] }));
      return created.id;
    },
    []
  );

  const deleteRole = useCallback(
    (id: string) =>
      run(async () => {
        setState((prev) => ({
          ...prev,
          roles: prev.roles.filter((r) => r.id !== id || r.system),
        }));
        await deleteRoleApi(id);
      }),
    [run]
  );

  const setRolePermissions = useCallback(
    (roleId: string, permissions: RoleMenuPermission[]) =>
      run(async () => {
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
        const updated = await setRolePermissionsApi(roleId, permissions);
        setState((prev) => ({
          ...prev,
          roles: prev.roles.map((r) => (r.id !== roleId ? r : updated)),
        }));
      }),
    [run]
  );

  const value = useMemo<RbacContextValue>(
    () => ({
      ...state,
      loading,
      error,
      retry,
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
      error,
      retry,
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
