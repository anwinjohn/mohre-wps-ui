import { useSyncExternalStore } from 'react';
import { createStore } from './createStore';
import type { OrganizationAccess } from '../types/access';

/**
 * Standalone access-control service, mirroring the toast/bugReport pattern:
 * a singleton external store, callable from any component/hook/service with
 * no per-page wrappers, plus a single root-mounted host for denial feedback.
 */

/** Denial entry shown by the root-mounted <PermissionGuardHost />. */
export interface GuardDenial {
  id: number;
  /** Action the user attempted, e.g. "create template". */
  action: string;
  /** Menu the action belongs to, e.g. "Notification Templates". */
  menu: string;
}

interface GuardState {
  /** Access payload for the active organisation (null while loading). */
  access: OrganizationAccess | null;
  /** True while /v1/user/access is in flight — route checks stay open. */
  hydrating: boolean;
  /** Latest denial awaiting display by the host. */
  denial: GuardDenial | null;
}

interface GuardOptions {
  /** Suppress the denial toast (pure programmatic check). */
  silent?: boolean;
  /** Custom denial message. */
  message?: string;
}

let denialSeq = 0;
const store = createStore<GuardState>({
  access: null,
  hydrating: true,
  denial: null,
});

/**
 * Collects every node (parents first, children after) from the access tree.
 * Used to resolve paths and menu keys for the can/guard checks.
 */
function flatten(nodes: OrganizationAccess['menus']): {
  byId: Map<string, OrganizationAccess['menus'][number]>;
  byPath: Map<string, OrganizationAccess['menus'][number]>;
} {
  const byId = new Map<string, OrganizationAccess['menus'][number]>();
  const byPath = new Map<string, OrganizationAccess['menus'][number]>();
  const walk = (list: OrganizationAccess['menus']) => {
    for (const node of list) {
      byId.set(node.id, node);
      if (!byPath.has(node.path)) byPath.set(node.path, node);
      walk(node.children);
    }
  };
  walk(nodes);
  return { byId, byPath };
}

export const permissionGuard = {
  /**
   * Replaces the permission matrix. Called by the session layer whenever the
   * access payload loads, changes organisation, or clears (so switching orgs
   * or signing out takes effect immediately, not on the next render).
   */
  setAccess(next: OrganizationAccess | null) {
    store.set((s) => ({ ...s, access: next, hydrating: false }));
  },

  /** Marks the guard as hydrating (access in flight) or cleared. */
  setHydrating(hydrating: boolean) {
    store.set((s) => ({ ...s, hydrating }));
  },

  /** Pure check: is `action` permitted on the menu with this key? */
  can(menuKey: string, action: string): boolean {
    const { access } = store.get();
    if (!access) return false;
    const { byId } = flatten(access.menus);
    const menu = byId.get(menuKey);
    if (!menu) return false;
    return menu.permissions[action] === true;
  },

  /**
   * Validates permission before an action runs. Denied actions are blocked
   * and surfaced through the root-mounted guard host (unless silent).
   */
  guard(menuKey: string, action: string, options: GuardOptions = {}): boolean {
    if (this.can(menuKey, action)) return true;
    if (!options.silent) {
      const { access } = store.get();
      const { byId } = access ? flatten(access.menus) : { byId: new Map() };
      const menu = byId.get(menuKey);
      store.set((s) => ({
        ...s,
        denial: {
          id: ++denialSeq,
          action: options.message ?? action,
          menu: menu?.label ?? menuKey,
        },
      }));
    }
    return false;
  },

  /**
   * Route-level check: resolves a pathname to its menu node and requires
   * `view === true`. While the access payload is still hydrating (login or
   * an organisation switch) the check stays open so routes are not falsely
   * rejected before permissions arrive.
   */
  canViewPath(pathname: string): boolean {
    const { access, hydrating } = store.get();
    if (hydrating || !access) return true;
    const { byPath } = flatten(access.menus);
    const menu = byPath.get(pathname);
    if (!menu) return false;
    return menu.permissions.view === true;
  },

  /** Dismisses the current denial (host calls this after showing it). */
  dismissDenial() {
    store.set((s) => ({ ...s, denial: null }));
  },

  subscribe: store.subscribe,
  getSnapshot: store.get,
};

export function usePermissionGuard(): GuardState {
  return useSyncExternalStore(
    permissionGuard.subscribe,
    permissionGuard.getSnapshot,
    permissionGuard.getSnapshot
  );
}
