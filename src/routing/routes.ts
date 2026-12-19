import type { LucideIcon } from 'lucide-react';
import {
  LayoutDashboard,
  Users,
  ShieldCheck,
  Landmark,
  BarChart3,
  Bell,
  Settings,
  LifeBuoy,
  Bug,
  KeyRound,
  ListTree,
} from 'lucide-react';
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { Role } from '../types/session';

export type PageKey =
  | 'dashboard'
  | 'employees'
  | 'wps'
  | 'mohre'
  | 'reports'
  | 'notifications'
  | 'settings'
  | 'help'
  | 'bugMonitoring'
  | 'menuManagement'
  | 'roleManagement'
  | 'notificationBuilder';

export interface AppRoute {
  key: PageKey;
  path: string;
  label: string;
  icon: LucideIcon;
  access: 'all' | Role[];
  group: 'services' | 'insights' | 'account';
  badge?: number;
  title: string;
  /** Shown as the subtitle inside the shell's top bar. */
  subtitle?: string;
  element: LazyExoticComponent<ComponentType>;
}

const ModulePlaceholder = lazy(() => import('../pages/ModulePlaceholder'));

/** Single source for menu links, route rendering, access checks and audit labels. */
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
    key: 'employees',
    path: '/employees',
    label: 'Employees',
    icon: Users,
    access: 'all',
    group: 'services',
    title: 'Employees',
    subtitle: 'Manage your workforce records and wage details.',
    element: ModulePlaceholder,
  },
  {
    key: 'wps',
    path: '/wps',
    label: 'WPS Services',
    icon: ShieldCheck,
    access: 'all',
    group: 'services',
    title: 'WPS Services',
    subtitle: 'Run employer WPS status checks and salary file validations.',
    element: ModulePlaceholder,
  },
  {
    key: 'mohre',
    path: '/mohre',
    label: 'MOHRE Services',
    icon: Landmark,
    access: 'all',
    group: 'services',
    title: 'MOHRE Services',
    subtitle: 'Access establishment and workforce services from MOHRE.',
    element: ModulePlaceholder,
  },
  {
    key: 'reports',
    path: '/reports',
    label: 'Reports & Analytics',
    icon: BarChart3,
    access: 'all',
    group: 'insights',
    title: 'Reports & Analytics',
    subtitle: 'Insights on payroll runs, compliance and workforce trends.',
    element: ModulePlaceholder,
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
    subtitle: 'Recent activity across your organisation.',
    element: lazy(() => import('../pages/Notifications')),
  },
  {
    key: 'settings',
    path: '/settings',
    label: 'Settings',
    icon: Settings,
    access: 'all',
    group: 'account',
    title: 'Settings',
    subtitle: 'Organisation profile, preferences and administration.',
    element: ModulePlaceholder,
  },
  {
    key: 'help',
    path: '/help',
    label: 'Help & Support',
    icon: LifeBuoy,
    access: 'all',
    group: 'account',
    title: 'Help & Support',
    subtitle: 'Guides and contact channels for the Payroll Connect portal.',
    element: lazy(() => import('../pages/Help')),
  },
  {
    key: 'bugMonitoring',
    path: '/admin/logs',
    label: 'Bug Report Monitoring',
    icon: Bug,
    access: 'all',
    group: 'account',
    title: 'Bug Report Monitoring',
    subtitle: 'Live feed of reported issues and API failures.',
    element: lazy(() => import('../admin/AdminApp')),
  },
  {
    key: 'roleManagement',
    path: '/settings/roles',
    label: 'Roles & Permissions',
    icon: KeyRound,
    access: 'all',
    group: 'account',
    title: 'Roles & Permissions',
    subtitle:
      'Create roles and decide which menus and actions each one can use.',
    element: lazy(() => import('../pages/RoleManagement')),
  },
  {
    key: 'menuManagement',
    path: '/settings/menus',
    label: 'Menu Management',
    icon: ListTree,
    access: 'all',
    group: 'account',
    title: 'Menu Management',
    subtitle:
      'Build the navigation tree, set its order and control who can see each menu.',
    element: lazy(() => import('../pages/MenuManagement')),
  },
  {
    key: 'notificationBuilder',
    path: '/settings/notification-templates',
    label: 'Notification Builder',
    icon: ListTree,
    access: 'all',
    group: 'account',
    title: 'Notification templates',
    subtitle:
      'Create and manage email and SMS templates for this organisation.',
    element: lazy(() => import('../pages/NotificationBuilder')),
  },
];

export const ROUTE_MAP: Record<string, AppRoute> = Object.fromEntries(
  ROUTES.map((route) => [route.path, route])
);

export function routeAllows(route: AppRoute, role: Role | undefined): boolean {
  return (
    route.access === 'all' ||
    (role !== undefined && route.access.includes(role))
  );
}

export const HOME_PATH = '/dashboard';
