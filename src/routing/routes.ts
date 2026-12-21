import { useMemo } from 'react';
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { AccessMenuNode } from '../types/access';
import { useSession } from '../context/SessionContext';

/** Landing path for a signed-in user whose menus have no dashboard entry. */
export const HOME_PATH = '/dashboard';

export type PageKey = string;

export interface NavRoute {
  /** Stable id used for active-state matching (the API's menu id). */
  key: PageKey;
  path: string;
  label: string;
  subtitle: string;
  group: string;
  isDashboard: boolean;
  element: LazyExoticComponent<ComponentType>;
}

/* Page modules that exist in the bundle. Menus returned by the access API
   resolve to one of these; unknown paths fall back to the placeholder. */
const PAGE_MODULES: Record<string, LazyExoticComponent<ComponentType>> = {
  '/dashboard': lazy(() => import('../pages/Dashboard')),
  '/notifications': lazy(() => import('../pages/Notifications')),
  '/help': lazy(() => import('../pages/Help')),
  '/settings/roles': lazy(() => import('../pages/RoleManagement')),
  '/settings/menus': lazy(() => import('../pages/MenuManagement')),
  '/settings/notification-templates': lazy(
    () => import('../pages/NotificationBuilder')
  ),
  '/admin/logs': lazy(() => import('../admin/AdminApp')),
  '/company/mohreRegistration': lazy(async () => {
    const page = await import('../pages/CompanyRegistration');
    return { default: page.CompanyRegistration };
  }),
};

const FALLBACK_PAGE = lazy(() => import('../pages/ModulePlaceholder'));

function elementFor(path: string): LazyExoticComponent<ComponentType> {
  return PAGE_MODULES[path] ?? FALLBACK_PAGE;
}

function toRoute(node: AccessMenuNode): NavRoute {
  return {
    key: node.id,
    path: node.path,
    label: node.label,
    subtitle: node.subtitle,
    group: node.group,
    isDashboard: node.isDashboard,
    element: elementFor(node.path),
  };
}

/** Flattens the access tree into renderable routes, in sidebar order. */
export function flattenAccessRoutes(menus: AccessMenuNode[]): NavRoute[] {
  const routes: NavRoute[] = [];
  const walk = (nodes: AccessMenuNode[]) => {
    for (const node of nodes) {
      // Strict visibility rule: only nodes the role can view become routes.
      if (node.permissions.view !== true) continue;
      routes.push(toRoute(node));
      walk(node.children);
    }
  };
  walk(menus);
  return routes;
}

/**
 * Hook: the live route table for the signed-in role. Empty until the access
 * API has returned; consumers render a loading state in the meantime.
 */
export function useAccessRoutes(): NavRoute[] {
  const { access } = useSession();
  return useMemo(() => flattenAccessRoutes(access?.menus ?? []), [access]);
}

/** Stable label lookup for the route announcer / header title. */
export function routeTitle(
  routes: NavRoute[],
  path: string
): string | undefined {
  return routes.find((r) => r.path === path)?.label;
}

/**
 * Label for a path known statically (pages that exist in the bundle), used
 * where the dynamic menu tree is unavailable — e.g. the access-denied page
 * rendered outside the authenticated shell.
 */
const STATIC_LABELS: Record<string, string> = {
  '/dashboard': 'Dashboard',
  '/notifications': 'Notifications',
  '/help': 'Help & Support',
  '/settings/roles': 'Role Management',
  '/settings/menus': 'Menu Management',
  '/settings/notification-templates': 'Notification Templates',
  '/admin/logs': 'Audit Logs',
};

export function staticRouteLabel(path: string): string | undefined {
  return STATIC_LABELS[path];
}

/** Stable page key for a bundled path, used for audit logging. */
export function staticRouteKey(path: string): string | undefined {
  return STATIC_LABELS[path] ? path : undefined;
}
