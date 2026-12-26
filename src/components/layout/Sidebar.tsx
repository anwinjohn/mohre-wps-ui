import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { ChevronDown, Laptop, X } from 'lucide-react';
import { MENU_ICONS } from '../../rbac/menuIcons';
import type { AccessMenuNode } from '../../types/access';
import { useSession } from '../../context/useSession';
import { Logo } from './Logo';

export interface SidebarProps {
  open: boolean;
  onClose: () => void;
  active: string;
  onSelect: (id: string) => void;
  /** Drives the badge on the "Notifications" item. */
  unreadCount: number;
}

const GROUP_LABELS: Record<string, string> = {
  services: 'Services',
  insights: 'Insights',
  account: 'Account',
  operations: 'Operations',
  treasury: 'Treasury',
};

function groupLabel(group: string): string {
  return GROUP_LABELS[group] ?? group.charAt(0).toUpperCase() + group.slice(1);
}

function BrandBlock({ onClose }: { onClose: () => void }) {
  return (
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
  );
}

/**
 * Sidebar bound to the role's dynamic menu tree from the access API.
 * Items render in their API order, clustered by group. Sub-menus stay
 * collapsed by default and open when a child becomes the active route.
 */
export function Sidebar({
  open,
  onClose,
  active,
  onSelect,
  unreadCount,
}: SidebarProps) {
  const {
    access,
    accessLoading,
    accessError,
    retryAccess,
    selectedOrganization,
  } = useSession();
  const menus = access?.menus ?? [];
  // Strict visibility rule: hide any node whose role cannot view it.
  const visibleMenus = menus.filter((m) => m.permissions.view === true);
  const [manualOpen, setManualOpen] = useState<Set<string>>(new Set());

  const activeGroupId = visibleMenus.find(
    (m) => m.path === active || m.children.some((c) => c.path === active)
  )?.id;

  const toggle = (id: string) =>
    setManualOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const groups: { group: string; items: AccessMenuNode[] }[] = [];
  for (const m of visibleMenus) {
    const last = groups[groups.length - 1];
    if (last && last.group === m.group) last.items.push(m);
    else groups.push({ group: m.group, items: [m] });
  }

  if (accessLoading) {
    return (
      <aside className="d-sidebar" aria-label="Main navigation">
        <div className="d-side-in">
          <BrandBlock onClose={onClose} />
          <div aria-hidden="true">
            {[16, 16, 16, 16, 16, 16].map((h, i) => (
              <div
                key={i}
                className="rm-skel"
                style={{
                  height: h,
                  margin: '10px 10px',
                  marginLeft: i % 3 === 2 ? 30 : 10,
                  borderRadius: 8,
                }}
              />
            ))}
          </div>
        </div>
      </aside>
    );
  }

  if (accessError) {
    return (
      <aside className="d-sidebar" aria-label="Main navigation">
        <div className="d-side-in">
          <BrandBlock onClose={onClose} />
          <div role="alert" style={{ padding: '8px 10px' }}>
            <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.85)' }}>
              We couldn't load your menus.
            </p>
            <button
              type="button"
              onClick={() => void retryAccess()}
              style={{
                marginTop: 8,
                fontSize: 13,
                color: '#fff',
                textDecoration: 'underline',
                background: 'none',
                border: 0,
                cursor: 'pointer',
              }}
            >
              Try again
            </button>
          </div>
        </div>
      </aside>
    );
  }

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
          <BrandBlock onClose={onClose} />
          {groups.length === 0 ? (
            <p
              style={{
                padding: '8px 10px',
                fontSize: 13,
                color: 'rgba(255,255,255,0.7)',
              }}
            >
              No menus are available for your role in{' '}
              {selectedOrganization?.name ?? 'this organisation'}.
            </p>
          ) : (
            groups.map(({ group, items }) => (
              <div key={group}>
                {groups.length > 1 && (
                  <p
                    style={{
                      padding: '14px 10px 6px',
                      fontSize: 11,
                      letterSpacing: '0.08em',
                      textTransform: 'uppercase',
                      color: 'rgba(255,255,255,0.55)',
                      fontWeight: 600,
                    }}
                  >
                    {groupLabel(group)}
                  </p>
                )}
                <ul>
                  {items.map((item) => {
                    const Icon = MENU_ICONS[item.icon] ?? MENU_ICONS.dashboard;
                    const hasKids = item.children.length > 0;
                    const expanded =
                      hasKids &&
                      (manualOpen.has(item.id) || activeGroupId === item.id);
                    return (
                      <li key={item.id}>
                        <div
                          style={{ display: 'flex', alignItems: 'center' }}
                        >
                          <NavLink
                            to={item.path}
                            end
                            className={({ isActive }) =>
                              `d-nav${isActive || active === item.id ? ' active' : ''}`
                            }
                            aria-current={
                              active === item.id ? 'page' : undefined
                            }
                            onClick={() => {
                              onSelect(item.id);
                              onClose();
                            }}
                          >
                            <Icon aria-hidden="true" />
                            <span>{item.label}</span>
                            {item.id === 'notifications' && unreadCount > 0 ? (
                              <b
                                className="d-badge"
                                aria-label={`${unreadCount} unread`}
                              >
                                {unreadCount}
                              </b>
                            ) : null}
                          </NavLink>
                          {hasKids && (
                            <button
                              type="button"
                              className="d-nav"
                              aria-expanded={expanded}
                              aria-label={`${expanded ? 'Collapse' : 'Expand'} ${item.label} sub-menu`}
                              onClick={() => toggle(item.id)}
                              style={{
                                width: 38,
                                paddingLeft: 0,
                                paddingRight: 0,
                                justifyContent: 'center',
                              }}
                            >
                              <ChevronDown
                                aria-hidden="true"
                                style={{
                                  transform: expanded
                                    ? 'rotate(0deg)'
                                    : 'rotate(-90deg)',
                                  transition: 'transform 0.15s',
                                }}
                              />
                            </button>
                          )}
                        </div>
                        {expanded && (
                          <ul>
                            {item.children
                              .filter((c) => c.permissions.view === true)
                              .map((child) => {
                              const ChildIcon =
                                MENU_ICONS[child.icon] ?? MENU_ICONS.dashboard;
                              return (
                                <li key={child.id}>
                                  <NavLink
                                    to={child.path}
                                    end
                                    className={({ isActive }) =>
                                      `d-nav${isActive || active === child.id ? ' active' : ''}`
                                    }
                                    aria-current={
                                      active === child.id ? 'page' : undefined
                                    }
                                    onClick={() => {
                                      onSelect(child.id);
                                      onClose();
                                    }}
                                    style={{ paddingLeft: 38, fontSize: 13.5 }}
                                  >
                                    <ChildIcon aria-hidden="true" />
                                    <span>{child.label}</span>
                                  </NavLink>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
          <div>
            {groups.length > 0 && (
              <p
                style={{
                  padding: '14px 10px 6px',
                  fontSize: 11,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: 'rgba(255,255,255,0.55)',
                  fontWeight: 600,
                }}
              >
                Account
              </p>
            )}
            <ul>
              <li>
                <NavLink
                  to="/settings/trusted-devices"
                  end
                  className={({ isActive }) => `d-nav${isActive ? ' active' : ''}`}
                  onClick={() => {
                    onSelect('trusted-devices');
                    onClose();
                  }}
                >
                  <Laptop aria-hidden="true" />
                  <span>Trusted Devices</span>
                </NavLink>
              </li>
            </ul>
          </div>
        </div>
      </nav>
    </>
  );
}
