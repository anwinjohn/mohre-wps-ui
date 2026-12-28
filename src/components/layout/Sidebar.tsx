import { useEffect, useId, useState, type ReactNode } from 'react';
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
  return GROUP_LABELS[group] ?? group.charAt(0).toUpperCase() + group.slice(1);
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

/** True when `node` or anything below it is the active route. */
function containsActive(node: AccessMenuNode, active: string): boolean {
  return (
    node.path === active ||
    node.id === active ||
    node.children.some((c) => containsActive(c, active))
  );
}

/**
 * A leaf shows when the role can view it. A parent shows only while at least
 * one of its children shows, because it exists purely to list them.
 */
function isShown(node: AccessMenuNode): boolean {
  if (node.permissions.view !== true) return false;
  return node.children.length === 0 || node.children.some(isShown);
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
  const isParent = item.children.length > 0;
  const visibleChildren = item.children.filter(isShown);
  const childActive = visibleChildren.some((c) => containsActive(c, active));
  const [open, setOpen] = useState(childActive);
  const panelId = useId();

  // Auto-open when navigation (e.g. a deep link) lands on a child. The user
  // can still collapse it afterwards.
  useEffect(() => {
    if (childActive) setOpen(true);
  }, [childActive]);

  const badge =
    item.id === 'notifications' && unreadCount > 0 ? unreadCount : null;

  const rowClass = `d-nav${nested ? ' d-nav--nested' : ''}`;
  const content = (
    <>
      {!nested && <Icon aria-hidden="true" />}
      <span className="d-nav-label">{item.label}</span>
      {badge !== null && (
        <b className="d-badge" aria-label={`${badge} unread`}>
          {badge}
        </b>
      )}
    </>
  );

  // Parents never navigate: the whole row expands or collapses the list.
  if (isParent) {
    return (
      <li>
        <button
          type="button"
          className={`${rowClass} d-nav--parent${childActive ? ' has-active' : ''}${open ? ' is-open' : ''}`}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
        >
          {content}
          <ChevronDown className="d-nav-chev" aria-hidden="true" />
        </button>
        <ul id={panelId} className="d-subnav" hidden={!open}>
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
      </li>
    );
  }

  return (
    <li>
      <NavLink
        to={item.path}
        end
        className={({ isActive }) =>
          `${rowClass}${isActive || active === item.id ? ' active' : ''}`
        }
        aria-current={active === item.id ? 'page' : undefined}
        onClick={() => {
          onSelect(item.id);
          onClose();
        }}
      >
        {content}
      </NavLink>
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

/** Frame shared by every state, so the mobile drawer always opens and closes. */
function SidebarFrame({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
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
          {children}
        </div>
      </nav>
    </>
  );
}

/**
 * Sidebar bound to the role's dynamic menu tree from the access API.
 * Sections are ordered canonically by group. Parents only expand and collapse;
 * leaves navigate. Only nodes the role can view are rendered, at every depth.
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
  const groups = buildGroups(menus.filter(isShown));

  if (accessLoading) {
    return (
      <SidebarFrame open={open} onClose={onClose}>
        <div className="d-side-scroll" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="d-nav-skel" />
          ))}
        </div>
      </SidebarFrame>
    );
  }

  if (accessError) {
    return (
      <SidebarFrame open={open} onClose={onClose}>
        <div className="d-side-scroll">
          <div role="alert" className="d-side-note">
            <p>We couldn't load your menus.</p>
            <button type="button" onClick={() => void retryAccess()}>
              Try again
            </button>
          </div>
        </div>
      </SidebarFrame>
    );
  }

  return (
    <SidebarFrame open={open} onClose={onClose}>
      <div className="d-side-scroll">
        {groups.length === 0 ? (
          <p className="d-side-note">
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
      </div>
      {groups.length > 0 && (
        <section className="d-side-foot" aria-label="Account">
          {/* <p className="d-group-label">Account</p> */}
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
                <span className="d-nav-label">Trusted Devices</span>
              </NavLink>
            </li>
          </ul>
        </section>
      )}
    </SidebarFrame>
  );
}
