import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Building2, Check, ChevronDown, LogOut } from 'lucide-react';
import type { Session, Tenant } from '../../types/session';
import type { AppNotification } from '../../types/notifications';
import { useDismissable } from '../../hooks/useDismissable';
import { NotificationPanel } from './NotificationPanel';

type MenuId = 'tenant' | 'notifications';

const NOTIF_PANEL_ID = 'd-notif-panel';

const initials = (name: string) =>
  name
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

/* ---------------- organisation switcher ---------------- */
interface TenantMenuProps {
  session: Session;
  /** Null in the onboarding state (no selected organisation yet). */
  tenant: Tenant | null;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onSwitch: (id: string) => void;
  onSignOut: () => void;
}

function TenantMenu({
  session,
  tenant,
  open,
  onToggle,
  onClose,
  onSwitch,
  onSignOut,
}: TenantMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  const items = (): HTMLElement[] =>
    Array.from(
      ref.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') || []
    );

  const close = (refocus: boolean) => {
    onClose();
    if (refocus) btn.current?.focus();
  };

  useDismissable(open, ref, close);

  useEffect(() => {
    if (!open) return;
    const list = Array.from(
      ref.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') || []
    );
    (
      list.find((el) => el.getAttribute('aria-checked') === 'true') || list[0]
    )?.focus();
  }, [open]);

  const onMenuKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => {
      e.preventDefault();
      list[(n + list.length) % list.length]?.focus();
    };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(list.length - 1);
    else if (e.key === 'Tab') onClose();
  };

  return (
    <div className="d-tenant" ref={ref}>
      <button
        ref={btn}
        type="button"
        className="d-glass d-user"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="d-avatar" aria-hidden="true">
          {initials(session.user.name) || 'U'}
        </span>
        <span className="d-user-text">
          <strong>{tenant?.name ?? 'No organisation'}</strong>
          <small>Corporate Portal</small>
        </span>
        <ChevronDown aria-hidden="true" />
      </button>
      {open && (
        <div
          className="d-menu"
          role="menu"
          aria-label="Switch organisation"
          onKeyDown={onMenuKey}
        >
          <p className="d-menu-label">Organisations</p>
          {session.tenants.map((t) => (
            <button
              key={t.id}
              type="button"
              role="menuitemradio"
              aria-checked={t.id === tenant?.id}
              onClick={() => {
                onSwitch(t.id);
                close(true);
              }}
            >
              <Building2 aria-hidden="true" />
              <span className="m-text">
                {t.name}
                <small>{t.role}</small>
              </span>
              {t.id === tenant?.id && (
                <Check aria-hidden="true" className="d-check" />
              )}
            </button>
          ))}
          <hr />
          <button type="button" role="menuitem" onClick={onSignOut}>
            <LogOut aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------------- notification bell + panel ---------------- */
interface NotificationMenuProps {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  notifications: AppNotification[];
  unreadCount: number;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
}

function NotificationMenu({
  open,
  onToggle,
  onClose,
  notifications,
  unreadCount,
  onMarkRead,
  onMarkAllRead,
}: NotificationMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  useDismissable(open, ref, (refocus) => {
    onClose();
    if (refocus) btn.current?.focus();
  });

  return (
    <div className="d-notif" ref={ref}>
      <button
        ref={btn}
        type="button"
        className="d-glass d-icon d-bell"
        aria-label={
          unreadCount > 0
            ? `Notifications, ${unreadCount} unread`
            : 'Notifications'
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? NOTIF_PANEL_ID : undefined}
        onClick={onToggle}
      >
        <Bell />
        {unreadCount > 0 && <i aria-hidden="true" />}
      </button>
      {open && (
        <NotificationPanel
          id={NOTIF_PANEL_ID}
          notifications={notifications}
          unreadCount={unreadCount}
          onMarkRead={onMarkRead}
          onMarkAllRead={onMarkAllRead}
        />
      )}
    </div>
  );
}

/* ---------------- public component ---------------- */
export interface HeaderActionsProps {
  session: Session;
  /** Null in the onboarding state (no selected organisation yet). */
  tenant: Tenant | null;
  onSwitchTenant: (id: string) => void;
  onSignOut: () => void;
  notifications: AppNotification[];
  unreadCount: number;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
}

export function HeaderActions({
  session,
  tenant,
  onSwitchTenant,
  onSignOut,
  notifications,
  unreadCount,
  onMarkRead,
  onMarkAllRead,
}: HeaderActionsProps) {
  // One state for both popovers => opening one always closes the other.
  const [openMenu, setOpenMenu] = useState<MenuId | null>(null);

  const toggle = useCallback(
    (id: MenuId) => setOpenMenu((cur) => (cur === id ? null : id)),
    []
  );
  const close = useCallback(
    (id: MenuId) => setOpenMenu((cur) => (cur === id ? null : cur)),
    []
  );

  return (
    <div className="d-header-actions">
      <NotificationMenu
        open={openMenu === 'notifications'}
        onToggle={() => toggle('notifications')}
        onClose={() => close('notifications')}
        notifications={notifications}
        unreadCount={unreadCount}
        onMarkRead={onMarkRead}
        onMarkAllRead={onMarkAllRead}
      />
      <TenantMenu
        session={session}
        tenant={tenant}
        open={openMenu === 'tenant'}
        onToggle={() => toggle('tenant')}
        onClose={() => close('tenant')}
        onSwitch={onSwitchTenant}
        onSignOut={onSignOut}
      />
    </div>
  );
}
