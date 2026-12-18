import { NavLink } from 'react-router-dom';
import { X } from 'lucide-react';
import { ROUTES, routeAllows } from '../../routing/routes';
import { useSession } from '../../context/SessionContext';
import type { Role } from '../../types/session';
import { Logo } from './Logo';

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
  const { user } = useSession();
  const role: Role | undefined =
    user?.role === 'admin' || user?.role === 'manager' || user?.role === 'viewer'
      ? user.role
      : undefined;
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
              routeAllows(route, role)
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
