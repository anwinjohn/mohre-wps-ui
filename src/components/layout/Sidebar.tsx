import { useEffect, useState } from 'react';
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

/** Canonical section order; unknown groups keep API order after these. */
const GROUP_ORDER: string[] = [
  'dashboard',
  'services',
  'payroll',
  'wps',
  'mohre',
  'treasury',
  'insights',
  'admin',
];

const GROUP_LABELS: Record<string, string> = {
  dashboard: 'Overview',
  services: 'Services',
  payroll: 'Payroll',
  wps: 'WPS',
  mohre: 'MoHRE Service',
  treasury: 'Treasury',
  insights: 'Insights',
  admin: 'Administration',
  account: 'Account',
};

function groupLabel(group: string): string {
  return (
    GROUP_LABELS[group] ?? group.charAt(0).toUpperCase() + group.slice(1)
  );
}

interface MenuGroup {
  group: string;
  items: AccessMenuNode[];
}

/**
 * Clusters the visible top-level menus by their group key. Sections render
 * in the canonical order above, then any custom groups in first-seen API
 * order; items keep their API order inside each section.
 */
function buildGroups(menus: AccessMenuNode[]): MenuGroup[] {
  const byGroup = new Map<string, AccessMenuNode[]>();
  for (const m of menus) {
    const list = byGroup.get(m.group) ?? [];
    list.push(m);
    byGroup.set(m.group, list);
  }
  const ordered: string[] = [
    ...GROUP_ORDER.filter((g) => byGroup.has(g)),
    ...[...byGroup.keys()].filter((g) => !GROUP_ORDER.includes(g)),
  ];
  return ordered.map((group) => ({ group, items: byGroup.get(group)! }));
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

interface NavRowProps {
  item: AccessMenuNode;
  active: string;
  onSelect: (id: string) => void;
  onClose: () => void;
  unreadCount: number;
  /** Rendered inside a parent's expandable panel. */
  nested?: boolean;
}

function NavRow({
  item,
  active,
  onSelect,
  onClose,
  unreadCount,
  nested = false,
}: NavRowProps) {
  const Icon = MENU_ICONS[item.icon] ?? MENU_ICONS.dashboard;
  // Strict visibility rule: a child the role cannot view is never rendered,
  // and a parent whose children are all denied renders as a plain leaf.
  const visibleChildren = item.children.filter(
    (c) => c.permissions.view === true
  );
  const hasKids = !nested && visibleChildren.length > 0;
  const childActive =
    hasKids && visibleChildren.some((c) => c.path === active || c.id === active);
  const [open, setOpen] = useState(false);
  const expanded = hasKids && (open || childActive);

  // Auto-open a parent when navigation (e.g. deep link) lands on one of
  // its children; never force-collapse what the user opened by hand.
  useEffect(() => {
    if (childActive) setOpen(true);
  }, [childActive]);

  const badge =
    item.id === 'notifications' && unreadCount > 0 ? unreadCount : null;

  const rowClass = ({ isActive }: { isActive: boolean }) =>
    `d-nav${nested ? ' d-nav--nested' : ''}${
      isActive || active === item.id ? ' active' : ''
    }`;
  const handleClick = () => {
    onSelect(item.id);
    onClose();
  };

  if (!hasKids) {
    return (
      <li>
        <NavLink
          to={item.path}
          end
          className={rowClass}
          aria-current={active === item.id ? 'page' : undefined}
          onClick={handleClick}
        >
          <Icon aria-hidden="true" />
          <span>{item.label}</span>
          {badge !== null && (
            <b className="d-badge" aria-label={`${badge} unread`}>
              {badge}
            </b>
          )}
        </NavLink>
      </li>
    );
  }

  return (
    <li className="d-nav-branch">
      <div className="d-nav-branch-row">
        <NavLink
          to={item.path}
          end
          className={rowClass}
          aria-current={active === item.id ? 'page' : undefined}
          onClick={handleClick}
        >
          <Icon aria-hidden="true" />
          <span>{item.label}</span>
        </NavLink>
        <button
          type="button"
          className={`d-nav d-nav-chev${expanded ? ' is-open' : ''}`}
          aria-expanded={expanded}
          aria-label={`${expanded ? 'Collapse' : 'Expand'} ${item.label} sub-menu`}
          onClick={() => setOpen((o) => !o)}
        >
          <ChevronDown aria-hidden="true" />
        </button>
      </div>
      <div className={`d-subnav${expanded ? ' open' : ''}`} aria-hidden={!expanded}>
        <ul>
          {visibleChildren.map((child) => (
            <NavRow
              key={child.id}
              item={child}
              active={active}
              onSelect={onSelect}
              onClose={onClose}
              unreadCount={unreadCount}
              nested
            />
          ))}
        </ul>
      </div>
    </li>
  );
}

interface GroupSectionProps extends MenuGroup {
  active: string;
  onSelect: (id: string) => void;
  onClose: () => void;
  unreadCount: number;
}

function GroupSection({
  group,
  items,
  active,
  onSelect,
  onClose,
  unreadCount,
}: GroupSectionProps) {
  return (
    <section className="d-nav-group" aria-label={groupLabel(group)}>
      <p className="d-group-label">{groupLabel(group)}</p>
      <ul>
        {items.map((item) => (
          <NavRow
            key={item.id}
            item={item}
            active={active}
            onSelect={onSelect}
            onClose={onClose}
            unreadCount={unreadCount}
          />
        ))}
      </ul>
    </section>
  );
}

/**
 * Sidebar bound to the role's dynamic menu tree from the access API —
 * works for both the org-scoped tree and the basic-user onboarding tree.
 * Sections are ordered canonically by group with uppercase micro-headers;
 * parents are collapsible with an indentation guide and auto-open when one
 * of their children is the active route. Permission-driven: only nodes the
 * role can view are rendered, at every depth.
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
  const visibleMenus = menus.filter((m) => m.permissions.view === true);
  const groups = buildGroups(visibleMenus);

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
              {selectedOrganization?.name ?? 'this workspace'}.
            </p>
          ) : (
            groups.map(({ group, items }) => (
              <GroupSection
                key={group}
                group={group}
                items={items}
                active={active}
                onSelect={onSelect}
                onClose={onClose}
                unreadCount={unreadCount}
              />
            ))
          )}
          {groups.length > 0 && (
            <section className="d-nav-group" aria-label="Account">
              <p className="d-group-label">Account</p>
              <ul>
                <li>
                  <NavLink
                    to="/settings/trusted-devices"
                    end
                    className={({ isActive }) =>
                      `d-nav${isActive ? ' active' : ''}`
                    }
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
            </section>
          )}
        </div>
      </nav>
    </>
  );
}
