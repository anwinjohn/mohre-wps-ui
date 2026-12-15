import { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  BellOff,
  CheckCheck,
  CheckCircle2,
  Info,
  type LucideIcon,
} from 'lucide-react';
import type {
  AppNotification,
  NotificationTone,
} from '../../types/notifications';

const TONE_ICON: Record<NotificationTone, LucideIcon> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
};

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

export function formatRelativeTime(iso: string): string {
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return 'Just now';
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  return rtf.format(Math.round(diff / 86400), 'day');
}

export interface NotificationPanelProps {
  id: string;
  notifications: AppNotification[];
  unreadCount: number;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
}

export function NotificationPanel({
  id,
  notifications,
  unreadCount,
  onMarkRead,
  onMarkAllRead,
}: NotificationPanelProps) {
  const panel = useRef<HTMLDivElement>(null);

  // Move focus into the panel when it opens.
  useEffect(() => {
    panel.current?.focus();
  }, []);

  return (
    <div
      ref={panel}
      id={id}
      className="d-menu d-notif-panel"
      role="dialog"
      aria-label="Notifications"
      tabIndex={-1}
    >
      <div className="d-notif-head">
        <p className="d-menu-label">Notifications</p>
        <button
          type="button"
          className="d-notif-markall"
          onClick={onMarkAllRead}
          disabled={unreadCount === 0}
        >
          <CheckCheck aria-hidden="true" />
          Mark all as read
        </button>
      </div>

      {notifications.length === 0 ? (
        <div className="d-notif-empty">
          <BellOff aria-hidden="true" />
          <strong>You&apos;re all caught up</strong>
          <small>New notifications will appear here.</small>
        </div>
      ) : (
        <ul className="d-notif-list">
          {notifications.map((n) => {
            const Icon = TONE_ICON[n.tone];
            return (
              <li key={n.id}>
                <button
                  type="button"
                  className={`d-notif-item ${n.read ? 'read' : 'unread'}`}
                  onClick={() => onMarkRead(n.id)}
                >
                  <span className="d-mini" aria-hidden="true">
                    <Icon />
                  </span>
                  <span className="n-text">
                    <strong>
                      {!n.read && <span className="d-sr">Unread: </span>}
                      {n.title}
                    </strong>
                    <span className="n-msg">{n.message}</span>
                    <time dateTime={n.createdAt}>
                      {formatRelativeTime(n.createdAt)}
                    </time>
                  </span>
                  {!n.read && <i className="n-dot" aria-hidden="true" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
