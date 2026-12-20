import {
  forwardRef,
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  Building2,
  Check,
  Loader2,
  Lock,
  LogOut,
  Repeat,
  Search,
  X,
} from 'lucide-react';
import type { AppNotification } from '../../types/notifications';
import type { OrganizationSummary } from '../../types/login';
import { useDismissable } from '../../hooks/useDismissable';
import { getUserOrganizations } from '../../services/accessApi';
import { useSession } from '../../context/SessionContext';
import { loader } from '../../services/loader/loaderService';
import { NotificationPanel } from './NotificationPanel';
import '../../styles/headerActions.css';

const NOTIF_PANEL_ID = 'd-notif-panel';
const SEARCH_THRESHOLD = 5;
/** Hover intent: ignore a cursor just passing over, bridge the gap to the panel. */
const HOVER_OPEN_DELAY = 110;
const HOVER_CLOSE_DELAY = 250;

const initials = (name: string) =>
  name
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

const statusLabel = (s: string) =>
  s.charAt(0).toUpperCase() + s.slice(1).toLowerCase().replace(/_/g, ' ');

/* ---------------- expandable action (icon -> labelled control) ---------------- */

interface ActionProps {
  label: string;
  ariaLabel?: string;
  icon: ReactNode;
  badge?: number;
  danger?: boolean;
  /** Expanded (hover-previewed or pinned open). */
  open?: boolean;
  /** Opened by click: stays open until dismissed. */
  pinned?: boolean;
  popup?: boolean;
  controls?: string;
  onClick: () => void;
}

/**
 * Icon at rest; on hover or keyboard focus the label slides out. The label is
 * aria-hidden because the button already carries an aria-label.
 */
const Action = forwardRef<HTMLButtonElement, ActionProps>(function Action(
  {
    label,
    ariaLabel,
    icon,
    badge = 0,
    danger,
    open,
    pinned,
    popup,
    controls,
    onClick,
  },
  ref
) {
  return (
    <button
      ref={ref}
      type="button"
      className={`ha-act${danger ? ' ha-act--danger' : ''}${open ? ' is-open' : ''}${pinned ? ' is-pinned' : ''}`}
      aria-label={ariaLabel ?? label}
      aria-haspopup={popup ? 'dialog' : undefined}
      aria-expanded={popup ? Boolean(open) : undefined}
      aria-controls={popup && open ? controls : undefined}
      onClick={onClick}
    >
      <span className="ha-act-icon" aria-hidden="true">
        {icon}
        {badge > 0 ? (
          <span className="ha-badge">{badge > 9 ? '9+' : badge}</span>
        ) : null}
      </span>
      <span className="ha-act-label" aria-hidden="true">
        <span>{label}</span>
      </span>
    </button>
  );
});

/* ---------------- modal a11y: focus trap, Escape, scroll lock ---------------- */

function useModalA11y(
  ref: RefObject<HTMLElement | null>,
  onClose: () => void,
  locked: boolean
) {
  const lockedRef = useRef(locked);
  const closeRef = useRef(onClose);
  lockedRef.current = locked;
  closeRef.current = onClose;

  useEffect(() => {
    const root = ref.current;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    root?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!lockedRef.current) closeRef.current();
        return;
      }
      if (e.key !== 'Tab' || !root) return;
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])'
        )
      );
      if (focusable.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === root)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      previouslyFocused?.focus?.();
    };
  }, [ref]);
}

/* ---------------- organisation switcher modal ---------------- */

interface SwitchModalProps {
  onClose: () => void;
  onConfirm: (org: OrganizationSummary) => Promise<void>;
}

interface OrgRowProps {
  org: OrganizationSummary;
  checked: boolean;
  disabled: boolean;
  onPick: (id: string) => void;
}

/** One selectable organisation. A native radio keeps arrow-key navigation free. */
function OrgRow({ org, checked, disabled, onPick }: OrgRowProps) {
  const active = org.status === 'ACTIVE';
  return (
    <label
      className={`os-row${checked ? ' is-checked' : ''}${disabled ? ' is-disabled' : ''}`}
    >
      <input
        type="radio"
        name="os-org"
        className="os-radio"
        checked={checked}
        disabled={disabled}
        onChange={() => onPick(org.id)}
      />
      <span className="os-avatar" aria-hidden="true">
        {initials(org.name)}
      </span>
      <span className="os-row-text">
        <span className="os-row-name">{org.name}</span>
        <span className="os-row-code">{org.code}</span>
      </span>
      <span className={`os-pill${active ? ' os-pill--active' : ''}`}>
        {statusLabel(org.status)}
      </span>
      <span className="os-mark" aria-hidden="true">
        {checked ? <Check /> : disabled ? <Lock /> : null}
      </span>
    </label>
  );
}

/**
 * Pick the organisation to work in. Confirm hands the choice to the session's
 * switch flow, which persists it, re-fetches role/menus and lands on the new
 * organisation's dashboard.
 */
function OrganizationSwitchModal({ onClose, onConfirm }: SwitchModalProps) {
  const { user, selectedOrganization } = useSession();
  const [orgs, setOrgs] = useState<OrganizationSummary[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  const [confirmError, setConfirmError] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useModalA11y(dialogRef, onClose, switching);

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

  const currentId = selectedOrganization?.id;
  const current = filtered.find((o) => o.id === currentId) ?? null;
  const others = filtered.filter((o) => o.id !== currentId);
  const available = others.filter((o) => o.status === 'ACTIVE');
  const unavailable = others.filter((o) => o.status !== 'ACTIVE');

  const canConfirm =
    pending !== null &&
    pending.status === 'ACTIVE' &&
    pending.id !== currentId &&
    !switching;

  const pick = (id: string) => {
    setConfirmError(false);
    setPendingId(id);
  };

  const confirm = async () => {
    if (!pending) return;
    setSwitching(true);
    setConfirmError(false);
    try {
      await onConfirm(pending);
      onClose();
    } catch {
      setSwitching(false);
      setConfirmError(true);
    }
  };

  const loading = orgs === null && !loadError;

  return (
    <div
      className="os-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !switching) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="os-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="os-title"
        aria-describedby="os-desc"
        aria-busy={switching}
        tabIndex={-1}
      >
        <header className="os-head">
          {/* <span className="os-head-icon" aria-hidden="true">
            <Building2 />
          </span> */}
          <div className="os-head-text">
            <h2 id="os-title">Switch organization</h2>
            <p id="os-desc">
              You'll land on the dashboard of the organization you choose.
            </p>
          </div>
          <button
            type="button"
            className="os-close"
            onClick={onClose}
            disabled={switching}
            aria-label="Close dialog"
          >
            <X aria-hidden="true" />
          </button>
        </header>

        <div className="os-body">
          {loading ? (
            <div
              className="os-skeleton"
              role="status"
              aria-label="Loading your organizations"
            >
              <span />
              <span />
              <span />
            </div>
          ) : loadError ? (
            <div className="os-state">
              <p role="alert">
                We couldn't load your organizations. Check your connection and
                try again.
              </p>
              <button
                type="button"
                className="os-btn os-btn--ghost"
                onClick={() => setAttempt((n) => n + 1)}
              >
                Try again
              </button>
            </div>
          ) : (
            <>
              {orgs !== null && orgs.length > SEARCH_THRESHOLD && (
                <label className="os-search">
                  <Search aria-hidden="true" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={`Search ${orgs.length} organizations by name or code`}
                    aria-label="Search organizations"
                  />
                </label>
              )}

              {orgs !== null && orgs.length === 0 ? (
                <p className="os-state">
                  No organizations are linked to your account yet.
                </p>
              ) : filtered.length === 0 ? (
                <p className="os-state">No organizations match your search.</p>
              ) : (
                <div
                  role="radiogroup"
                  aria-label="Organizations you can switch to"
                  className="os-groups"
                >
                  {current ? (
                    <section className="os-group">
                      <h3>Current</h3>
                      <div className="os-row os-row--current">
                        <span className="os-avatar" aria-hidden="true">
                          {initials(current.name)}
                        </span>
                        <span className="os-row-text">
                          <span className="os-row-name">{current.name}</span>
                          <span className="os-row-code">{current.code}</span>
                        </span>
                        <span className="os-pill os-pill--current">
                          You're here
                        </span>
                      </div>
                    </section>
                  ) : null}

                  {available.length > 0 ? (
                    <section className="os-group">
                      <h3>Available</h3>
                      {available.map((org) => (
                        <OrgRow
                          key={org.id}
                          org={org}
                          checked={pendingId === org.id}
                          disabled={switching}
                          onPick={pick}
                        />
                      ))}
                    </section>
                  ) : null}

                  {unavailable.length > 0 ? (
                    <section className="os-group">
                      <h3>Unavailable</h3>
                      {unavailable.map((org) => (
                        <OrgRow
                          key={org.id}
                          org={org}
                          checked={false}
                          disabled
                          onPick={pick}
                        />
                      ))}
                    </section>
                  ) : null}
                </div>
              )}
            </>
          )}
        </div>

        <footer className="os-foot">
          <p className="os-summary" aria-live="polite">
            {confirmError ? (
              <span className="os-summary-error" role="alert">
                Couldn't switch organization. Try again.
              </span>
            ) : pending ? (
              <>
                Selected: <strong>{pending.name}</strong>
              </>
            ) : (
              'Select an organization to continue.'
            )}
          </p>
          <div className="os-actions">
            <button
              type="button"
              className="os-btn os-btn--ghost"
              onClick={onClose}
              disabled={switching}
            >
              Cancel
            </button>
            <button
              type="button"
              className="os-btn os-btn--primary"
              onClick={() => void confirm()}
              disabled={!canConfirm}
            >
              {switching ? (
                <>
                  <Loader2 className="os-spin" aria-hidden="true" /> Switching…
                </>
              ) : (
                'Switch organization'
              )}
            </button>
          </div>
        </footer>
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

/* ---------------- notification action: hover previews, click pins ---------------- */

interface NotificationMenuProps {
  notifications: AppNotification[];
  unreadCount: number;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
}

/**
 * Mouse: hovering the bell expands it and shows the list (with a short intent
 * delay so passing over it doesn't flash the panel). Moving into the panel
 * keeps it open; leaving closes it. A click pins it open so it can be used
 * without holding the cursor still. Keyboard and touch: Enter / tap opens it
 * pinned. Escape or an outside press always closes.
 */
function NotificationMenu({
  notifications,
  unreadCount,
  onMarkRead,
  onMarkAllRead,
}: NotificationMenuProps) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const timer = useRef<number | undefined>(undefined);

  const clearTimer = () => window.clearTimeout(timer.current);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const close = useCallback(() => {
    window.clearTimeout(timer.current);
    setOpen(false);
    setPinned(false);
  }, []);

  useDismissable(open, ref, (refocus) => {
    close();
    if (refocus) btn.current?.focus();
  });

  const onEnter = (e: ReactPointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    clearTimer();
    timer.current = window.setTimeout(() => setOpen(true), HOVER_OPEN_DELAY);
  };

  const onLeave = (e: ReactPointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    clearTimer();
    if (pinned) return;
    timer.current = window.setTimeout(() => setOpen(false), HOVER_CLOSE_DELAY);
  };

  const onClick = () => {
    clearTimer();
    if (open && pinned) {
      close();
    } else {
      setOpen(true);
      setPinned(true);
    }
  };

  return (
    <div
      className={`d-notif${open ? ' is-open' : ''}`}
      ref={ref}
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
    >
      <Action
        ref={btn}
        label="Notifications"
        ariaLabel={
          unreadCount > 0
            ? `Notifications, ${unreadCount} unread`
            : 'Notifications'
        }
        icon={<Bell />}
        badge={unreadCount}
        popup
        open={open}
        pinned={pinned}
        controls={NOTIF_PANEL_ID}
        onClick={onClick}
      />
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
  onSwitchOrganization: (org: OrganizationSummary) => Promise<void>;
  onSignOut: () => void;
  notifications: AppNotification[];
  unreadCount: number;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
}

export function HeaderActions({
  onSwitchOrganization,
  onSignOut,
  notifications,
  unreadCount,
  onMarkRead,
  onMarkAllRead,
}: HeaderActionsProps) {
  const { selectedOrganization } = useSession();
  const [switchOpen, setSwitchOpen] = useState(false);

  const orgName = selectedOrganization?.name ?? 'Select organization';
  const orgLabel = selectedOrganization
    ? `${selectedOrganization.code} — ${selectedOrganization.name}`
    : 'No organization selected';

  return (
    <div className="ha">
      <div className="ha-dock" role="toolbar" aria-label="Account actions">
        {/* The working organisation is the user's context, so it stays visible. */}
        <button
          type="button"
          className="ha-org"
          title={orgLabel}
          aria-label={`Organization: ${orgLabel}. Switch organization`}
          aria-haspopup="dialog"
          onClick={() => setSwitchOpen(true)}
        >
          <span className="ha-avatar" aria-hidden="true">
            {selectedOrganization ? initials(selectedOrganization.name) : '?'}
          </span>
          <span className="ha-org-name" aria-hidden="true">
            {/* {orgName} */}
            Switch
          </span>
          <Repeat className="ha-org-swap" aria-hidden="true" />
        </button>

        <span className="ha-sep" aria-hidden="true" />

        <NotificationMenu
          notifications={notifications}
          unreadCount={unreadCount}
          onMarkRead={onMarkRead}
          onMarkAllRead={onMarkAllRead}
        />

        <span className="ha-sep" aria-hidden="true" />

        <Action label="Sign out" icon={<LogOut />} danger onClick={onSignOut} />
      </div>

      {/* Portalled: the capsule's backdrop-filter would otherwise trap the
          modal's position:fixed backdrop inside the capsule's box. */}
      {switchOpen
        ? createPortal(
            <OrganizationSwitchModal
              onClose={() => setSwitchOpen(false)}
              onConfirm={onSwitchOrganization}
            />,
            document.body
          )
        : null}
    </div>
  );
}
