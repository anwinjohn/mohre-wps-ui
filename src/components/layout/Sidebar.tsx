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
  X,
} from 'lucide-react';
import { Logo } from './Logo';

interface NavItem {
  id: string;
  label: string;
  icon: LucideIcon;
}

export const NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'employees', label: 'Employees', icon: Users },
  { id: 'wps', label: 'WPS Services', icon: ShieldCheck },
  { id: 'mohre', label: 'MOHRE Services', icon: Landmark },
  { id: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'help', label: 'Help & Support', icon: LifeBuoy },
];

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
            {NAV.map(({ id, label, icon: Icon }) => {
              const badge = id === 'notifications' ? unreadCount : 0;
              return (
                <li key={id}>
                  <button
                    type="button"
                    className={`d-nav${active === id ? ' active' : ''}`}
                    aria-current={active === id ? 'page' : undefined}
                    onClick={() => {
                      onSelect(id);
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
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>
    </>
  );
}
