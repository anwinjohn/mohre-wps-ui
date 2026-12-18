import type { LucideIcon } from 'lucide-react';
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { NavLink } from 'react-router-dom';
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
  X,
} from 'lucide-react';
import type { Role } from '../../types/session';
import { useAuth } from '../../context/AuthContext';
import { Logo } from './Logo';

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
  element: LazyExoticComponent<ComponentType>;
}

const ModulePlaceholder = lazy(() => import('../../pages/ModulePlaceholder'));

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
    element: lazy(() => import('../../pages/Dashboard')),
  },
  {
    key: 'employees',
    path: '/employees',
    label: 'Employees',
    icon: Users,
    access: 'all',
    group: 'services',
    title: 'Employees',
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
    element: lazy(() => import('../../pages/Notifications')),
  },
  {
    key: 'settings',
    path: '/settings',
    label: 'Settings',
    icon: Settings,
    access: 'all',
    group: 'account',
    title: 'Settings',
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
    element: lazy(() => import('../../pages/Help')),
  },
  {
    key: 'bugMonitoring',
    path: '/admin/logs',
    label: 'Bug Report Monitoring',
    icon: Bug,
    access: ['admin'],
    group: 'account',
    title: 'Bug Report Monitoring',
    element: lazy(() => import('../../admin/AdminApp')),
  },
  {
    key: 'roleManagement',
    path: '/settings/roles',
    label: 'Roles & Permissions',
    icon: KeyRound,
    access: ['admin'],
    group: 'account',
    title: 'Roles & Permissions',
    element: lazy(() => import('../../pages/RoleManagement')),
  },
  {
    key: 'menuManagement',
    path: '/settings/menus',
    label: 'Menu Management',
    icon: ListTree,
    access: ['admin'],
    group: 'account',
    title: 'Menu Management',
    element: lazy(() => import('../../pages/MenuManagement')),
  },
  {
    key: 'notificationBuilder',
    path: '/settings/notification-templates',
    label: 'Notification Builder',
    icon: ListTree,
    access: ['admin'],
    group: 'account',
    title: 'Notification templates',
    element: lazy(() => import('../../pages/NotificationBuilder')),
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

export interface SidebarProps {
  open: boolean;
  onClose: () => void;
  active: string;
  onSelect: (id: string) => void;
  /** Drives the badge on the "Notifications" item. */
  unreadCount: number;
}

export function Sidebar({
  open,
  onClose,
  active,
  onSelect,
  unreadCount,
}: SidebarProps) {
  const { activeTenant } = useAuth();
  return (
    <>
      <div
        className={`d-scrim${open ? ' show' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <nav
        id="d-sidebar"
        className={`d-sidebar${open ? ' open' : ''}`}
        aria-label="Main navigation"
      >
        <div className="d-side-in">
          <div className="d-brand">
            <Logo />
            <span>Payroll Connect</span>
            <button
              className="d-close"
              type="button"
              onClick={onClose}
              aria-label="Close navigation"
            >
              <X />
            </button>
          </div>
          <ul>
            {ROUTES.filter((route) =>
              routeAllows(route, activeTenant?.role)
            ).map(({ key, path, label, icon: Icon, badge: routeBadge }) => {
              const badge =
                key === 'notifications' ? unreadCount : (routeBadge ?? 0);
              return (
                <li key={key}>
                  <NavLink
                    to={path}
                    end
                    className={({ isActive }) =>
                      `d-nav${isActive || active === key ? ' active' : ''}`
                    }
                    aria-current={active === key ? 'page' : undefined}
                    onClick={() => {
                      onSelect(key);
                      onClose();
                    }}
                  >
                    <Icon aria-hidden="true" />
                    <span>{label}</span>
                    {badge > 0 ? (
                      <b className="d-badge" aria-label={`${badge} unread`}>
                        {badge}
                      </b>
                    ) : null}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>
    </>
  );
}
