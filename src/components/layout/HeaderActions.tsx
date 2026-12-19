import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  Building2,
  Check,
  ChevronDown,
  Loader2,
  Lock,
  LogOut,
  Repeat,
  Search,
  X,
} from 'lucide-react';
import type { Session } from '../../types/session';
import type { AppNotification } from '../../types/notifications';
import type { OrganizationSummary } from '../../types/login';
import { useDismissable } from '../../hooks/useDismissable';
import { getUserOrganizations } from '../../services/accessApi';
import { useSession } from '../../context/SessionContext';
import { loader } from '../../services/loader/loaderService';
import { NotificationPanel } from './NotificationPanel';

const NOTIF_PANEL_ID = 'd-notif-panel';
const SEARCH_THRESHOLD = 5;

const initials = (name: string) =>
  name
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

/* ---------------- organisation switcher modal ---------------- */

interface SwitchModalProps {
  onClose: () => void;
  onConfirm: (org: OrganizationSummary) => Promise<void>;
}

/**
 * The selection list from the onboarding picker, embedded in a modal:
 * status badges, ACTIVE-only selection, current org highlighted. Confirm
 * hands the pick to the session's switch flow, which persists the choice,
 * re-fetches role/menus and lands on the new organisation's dashboard.
 */
function OrganizationSwitchModal({ onClose, onConfirm }: SwitchModalProps) {
  const { user, selectedOrganization } = useSession();
  const [orgs, setOrgs] = useState<OrganizationSummary[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setOrgs(null);
    setLoadError(false);
    const userId = user?.id ?? '';
    loader
      .track(getUserOrganizations(userId), {
        message: 'Loading your organisations',
        immediate: true,
      })
      .then((list) => {
        if (!cancelled) setOrgs(list);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, attempt]);

  const filtered = useFilteredOrganizations(orgs, query);
  const pending = orgs?.find((o) => o.id === pendingId) ?? null;

  const canConfirm =
    pending !== null &&
    pending.status === 'ACTIVE' &&
    pending.id !== selectedOrganization?.id &&
    !switching;

  const confirm = async () => {
    if (!pending) return;
    setSwitching(true);
    try {
      await onConfirm(pending);
      onClose();
    } catch {
      setSwitching(false);
    }
  };

  return (
    <div
      className="a-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !switching) onClose();
      }}
    >
      <div
        className="a-modal a-modal--sm d-orgswitch"
        role="dialog"
        aria-modal="true"
        aria-labelledby="d-orgswitch-title"
      >
        <div className="a-modal-head">
          <h2 id="d-orgswitch-title">Switch Organization</h2>
          <button
            type="button"
            className="a-icon-btn"
            onClick={onClose}
            disabled={switching}
            aria-label="Close dialog"
          >
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="a-modal-body d-orgswitch-body">
          {orgs === null && !loadError ? (
            <p className="d-orgswitch-note" role="status">
              Loading your organisations…
            </p>
          ) : loadError ? (
            <>
              <p className="d-orgswitch-note" role="alert">
                We couldn't load your organisations. Check your connection and
                try again.
              </p>
              <button
                type="button"
                className="a-btn a-btn--ghost"
                onClick={() => setAttempt((n) => n + 1)}
              >
                Try again
              </button>
            </>
          ) : (
            <>
              {orgs !== null && orgs.length > SEARCH_THRESHOLD && (
                <div className="d-orgswitch-search">
                  <Search aria-hidden="true" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={`Search ${orgs.length} organisations…`}
                    aria-label="Search organisations"
                  />
                </div>
              )}
              {orgs !== null && orgs.length === 0 ? (
                <p className="d-orgswitch-note">
                  No organisations are linked to your account yet.
                </p>
              ) : filtered.length === 0 ? (
                <p className="d-orgswitch-note">No organisations match your search.</p>
              ) : (
                <ul className="d-orgswitch-list">
                  {filtered.map((org) => {
                    const picked = pendingId === org.id;
                    const current = selectedOrganization?.id === org.id;
                    const selectable = org.status === 'ACTIVE';
                    return (
                      <li key={org.id}>
                        <button
                          type="button"
                          disabled={!selectable}
                          aria-pressed={picked}
                          onClick={() => selectable && setPendingId(org.id)}
                          className={`d-orgswitch-item${picked ? ' is-picked' : ''}${current ? ' is-current' : ''}`}
                        >
                          <span className="d-orgswitch-avatar" aria-hidden="true">
                            {initials(org.name)}
                          </span>
                          <span className="d-orgswitch-text">
                            <strong>
                              {org.code} — {org.name}
                            </strong>
                            <small>
                              {current ? 'Current organisation · ' : ''}
                              {org.status}
                            </small>
                          </span>
                          {current ? (
                            <Check
                              aria-hidden="true"
                              className="d-orgswitch-mark is-current"
                            />
                          ) : picked ? (
                            <Check aria-hidden="true" className="d-orgswitch-mark" />
                          ) : selectable ? (
                            <ChevronDown
                              aria-hidden="true"
                              className="d-orgswitch-mark is-idle"
                            />
                          ) : (
                            <Lock
                              aria-hidden="true"
                              className="d-orgswitch-mark is-idle"
                              aria-label={`${org.status} — unavailable`}
                            />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </div>
        <div className="a-modal-foot">
          <button
            type="button"
            className="a-btn a-btn--ghost"
            onClick={onClose}
            disabled={switching}
          >
            Close
          </button>
          <button
            type="button"
            className="a-btn a-btn--primary"
            onClick={() => void confirm()}
            disabled={!canConfirm}
          >
            {switching ? (
              <>
                <Loader2 className="a-spin" aria-hidden="true" /> Switching…
              </>
            ) : (
              'Switch organization'
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

function useFilteredOrganizations(
  orgs: OrganizationSummary[] | null,
  query: string
): OrganizationSummary[] {
  const list = orgs ?? [];
  const q = query.trim().toLowerCase();
  if (!q) return list;
  return list.filter(
    (o) => o.name.toLowerCase().includes(q) || o.code.toLowerCase().includes(q)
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
  /** Active organisation shown in the tenant chip; null while onboarding. */
  tenant: { id: string; code: string; name: string } | null;
  onSwitchOrganization: (org: OrganizationSummary) => Promise<void>;
  onSignOut: () => void;
  notifications: AppNotification[];
  unreadCount: number;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
}

export function HeaderActions({
  session,
  tenant,
  onSwitchOrganization,
  onSignOut,
  notifications,
  unreadCount,
  onMarkRead,
  onMarkAllRead,
}: HeaderActionsProps) {
  const [switchOpen, setSwitchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const closeNotif = useCallback(() => {
    setNotifOpen(false);
  }, []);

  return (
    <div className="d-header-actions">
      <NotificationMenu
        open={notifOpen}
        onToggle={() => setNotifOpen((v) => !v)}
        onClose={() => closeNotif()}
        notifications={notifications}
        unreadCount={unreadCount}
        onMarkRead={onMarkRead}
        onMarkAllRead={onMarkAllRead}
      />
      <div className="d-tenant">
        <span
          className="d-glass d-user"
          aria-label={
            tenant
              ? `Active organisation: ${tenant.code} — ${tenant.name}`
              : 'No organisation selected'
          }
        >
          <span className="d-avatar" aria-hidden="true">
            <Building2 aria-hidden="true" />
          </span>
          <span className="d-user-text">
            <strong>
              {tenant ? `${tenant.code} — ${tenant.name}` : 'No organisation'}
            </strong>
            <small>{session.user.name}</small>
          </span>
        </span>
        <button
          type="button"
          className="d-glass d-icon d-switch"
          aria-label="Switch organization"
          aria-haspopup="dialog"
          onClick={() => setSwitchOpen(true)}
        >
          <Repeat aria-hidden="true" />
        </button>
        {switchOpen && (
          <OrganizationSwitchModal
            onClose={() => setSwitchOpen(false)}
            onConfirm={onSwitchOrganization}
          />
        )}
      </div>
      <button
        type="button"
        className="d-glass d-icon"
        aria-label="Sign out"
        onClick={onSignOut}
      >
        <LogOut aria-hidden="true" />
      </button>
    </div>
  );
}
