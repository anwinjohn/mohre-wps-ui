import { useMemo } from 'react';
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { AccessMenuNode } from '../types/access';
import { useSession } from '../context/useSession';

/** Landing path for a signed-in user whose menus have no dashboard entry. */
export const HOME_PATH = '/dashboard';
export const TRUSTED_DEVICES_PATH = '/settings/trusted-devices';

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
  [TRUSTED_DEVICES_PATH]: lazy(() => import('../pages/TrustedDevices')),
  '/admin/logs': lazy(() => import('../admin/AdminApp')),
  '/company/mohre-registration': lazy(async () => {
    const page = await import('../pages/CompanyRegistration');
    return { default: page.CompanyRegistration };
  }),
  '/company/mange': lazy(() => import('../pages/CompanyList')),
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

const TRUSTED_DEVICES_ROUTE: NavRoute = {
  key: 'trusted-devices',
  path: TRUSTED_DEVICES_PATH,
  label: 'Trusted Devices',
  subtitle: 'Manage devices associated with your account',
  group: 'account',
  isDashboard: false,
  element: elementFor(TRUSTED_DEVICES_PATH),
};

function addTrustedDevicesRoute(routes: NavRoute[]): NavRoute[] {
  return routes.some((route) => route.path === TRUSTED_DEVICES_PATH)
    ? routes
    : [...routes, TRUSTED_DEVICES_ROUTE];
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
  const { access, organizations } = useSession();
  return useMemo(() => {
    if (access)
      return addTrustedDevicesRoute(flattenAccessRoutes(access.menus));

    // Users without an organisation cannot call /v1/user/access. Keep the
    // dashboard route available so its onboarding banner can render instead
    // of leaving the authenticated shell with an empty route table.
    if ((organizations?.length ?? 0) === 0) {
      return addTrustedDevicesRoute([
        {
          key: '/dashboard',
          path: '/dashboard',
          label: 'Dashboard',
          subtitle: 'Overview',
          group: '',
          isDashboard: true,
          element: elementFor('/dashboard'),
        },
      ]);
    }

    return [];
  }, [access, organizations]);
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
  [TRUSTED_DEVICES_PATH]: 'Trusted Devices',
  '/admin/logs': 'Audit Logs',
};

export function staticRouteLabel(path: string): string | undefined {
  return STATIC_LABELS[path];
}

/** Stable page key for a bundled path, used for audit logging. */
export function staticRouteKey(path: string): string | undefined {
  return STATIC_LABELS[path] ? path : undefined;
}
