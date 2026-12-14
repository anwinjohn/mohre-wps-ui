import { lazy } from 'react';
import type { LazyExoticComponent } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  LayoutDashboard,
  Bell,
  LifeBuoy,
} from 'lucide-react';
import type { Role } from '../types/session';

export type PageKey =
  | 'dashboard'
  | 'employees'
  | 'wps'
  | 'mohre'
  | 'reports'
  | 'notifications'
  | 'settings'
  | 'help';

export interface AppRoute {
  /** Stable identifier used in the audit log and deep links. */
  key: PageKey;
  /** URL path. */
  path: string;
  /** Sidebar label. */
  label: string;
  icon: LucideIcon;
  /**
   * Roles allowed to open this page, evaluated against the user's role in the
   * ACTIVE tenant. `'all'` means every role may access.
   */
  access: 'all' | Role[];
  /** Grouping in the sidebar. */
  group: 'services' | 'insights' | 'account';
  badge?: number;
  title: string;
  element: LazyExoticComponent<React.ComponentType>;
}

/**
 * Single source of truth for navigation, RBAC and the audit trail.
 * Adding a page = add one entry here; guards, sidebar and sitemap follow.
 */
export const ROUTES: AppRoute[] = [
  {
    key: 'dashboard',
    path: '/dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
    access: 'all',
    group: 'insights',
    title: 'Dashboard',
    element: lazy(() => import('../pages/Dashboard')),
  },
  {
    key: 'notifications',
    path: '/notifications',
    label: 'Notifications',
    icon: Bell,
    access: 'all',
    group: 'insights',
    badge: 3,
    title: 'Notifications',
    element: lazy(() => import('../pages/Notifications')),
  },
  {
    key: 'help',
    path: '/help',
    label: 'Help & Support',
    icon: LifeBuoy,
    access: 'all',
    group: 'account',
    title: 'Help & Support',
    element: lazy(() => import('../pages/Help')),
  },
];

export const ROUTE_MAP: Record<string, AppRoute> = Object.fromEntries(
  ROUTES.map((r) => [r.path, r])
);

export function routeAllows(route: AppRoute, role: Role | undefined): boolean {
  if (route.access === 'all') return true;
  return role !== undefined && route.access.includes(role);
}

export const HOME_PATH = '/dashboard';
