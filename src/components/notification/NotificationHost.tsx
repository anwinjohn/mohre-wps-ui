import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bug, Check, X } from 'lucide-react';
import {
  notify,
  useToasts,
  type Toast,
} from '../../services/notificationService';
import '../../styles/notifications.css';

function ToastIcon({ variant }: { variant: Toast['variant'] }) {
  switch (variant) {
    case 'success':
      return (
        <span className="ns-disc ok">
          <Check strokeWidth={3} />
        </span>
      );
    case 'info':
      return (
        <span className="ns-disc info" aria-hidden="true">
          i
        </span>
      );
    case 'error':
      return (
        <span className="ns-disc err" aria-hidden="true">
          !
        </span>
      );
    case 'warning':
      return (
        <svg className="ns-tri" viewBox="0 0 40 40" aria-hidden="true">
          <path
            d="M17.2 6.5 3.8 30a3.2 3.2 0 0 0 2.8 4.8h26.8a3.2 3.2 0 0 0 2.8-4.8L22.8 6.5a3.2 3.2 0 0 0-5.6 0Z"
            fill="#f59a23"
          />
          <path
            d="M20 14v10"
            stroke="#fff"
            strokeWidth="3.4"
            strokeLinecap="round"
          />
          <circle cx="20" cy="29.5" r="2" fill="#fff" />
        </svg>
      );
    default:
      return <Bug className="ns-bug" aria-hidden="true" strokeWidth={1.8} />;
  }
}

function ToastItem({ toast }: { toast: Toast }) {
  const { id, variant, title, message, duration, actions } = toast;
  const [paused, setPaused] = useState(false);
  const remaining = useRef(duration);
  const startedAt = useRef(0);
  const timer = useRef<number | undefined>(undefined);

  const run = () => {
    if (duration <= 0) return;
    startedAt.current = Date.now();
    timer.current = window.setTimeout(
      () => notify.dismiss(id),
      Math.max(remaining.current, 0)
    );
  };
  const hold = () => {
    if (paused || duration <= 0) return;
    window.clearTimeout(timer.current);
    remaining.current -= Date.now() - startedAt.current;
    setPaused(true);
  };
  const release = () => {
    if (!paused) return;
    setPaused(false);
    run();
  };

  useEffect(() => {
    run();
    return () => window.clearTimeout(timer.current);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const urgent = variant === 'error' || variant === 'warning';
  const linkActions = actions.filter((a) => a.appearance !== 'button');
  const buttonActions = actions.filter((a) => a.appearance === 'button');
  const fire = (fn: () => void) => () => {
    fn();
    notify.dismiss(id);
  };

  return (
    <div
      className={`ns-toast ${variant}`}
      role={urgent ? 'alert' : 'status'}
      onMouseEnter={hold}
      onMouseLeave={release}
      onFocus={hold}
      onBlur={release}
    >
      <ToastIcon variant={variant} />
      <div className="ns-body">
        <p className="ns-title">{title}</p>
        <p className="ns-msg">{message}</p>
        {buttonActions.map((a) => (
          <button
            key={a.label}
            type="button"
            className="ns-pill"
            onClick={fire(a.onClick)}
          >
            {a.label}
          </button>
        ))}
        {linkActions.length > 0 && (
          <div className="ns-actions">
            {linkActions.map((a) => (
              <button
                key={a.label}
                type="button"
                className="ns-link"
                onClick={fire(a.onClick)}
              >
                {a.icon === 'bug' && <Bug aria-hidden="true" />}
                {a.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <button
        type="button"
        className="ns-x"
        aria-label={`Dismiss ${title} notification`}
        onClick={() => notify.dismiss(id)}
      >
        <X aria-hidden="true" />
      </button>
      {duration > 0 && (
        <span
          className="ns-bar"
          aria-hidden="true"
          style={{
            animationDuration: `${duration}ms`,
            animationPlayState: paused ? 'paused' : 'running',
          }}
        />
      )}
    </div>
  );
}

/** Mount once near the app root. */
export function NotificationHost() {
  const toasts = useToasts();
  if (typeof document === 'undefined') return null;
  return createPortal(
    <section className="ns-viewport ns-root" aria-label="Notifications">
      {toasts.map((t) => (
        <ToastItem key={`${t.id}-${t.createdAt}`} toast={t} />
      ))}
    </section>,
    document.body
  );
}
