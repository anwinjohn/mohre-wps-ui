import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X, type LucideIcon } from 'lucide-react';

/* ---------- Badge (reuses the existing `d-tag` shape) ---------- */
export type BadgeTone = 'ok' | 'muted' | 'super' | 'revoked' | 'system';
export function Badge({
  tone,
  children,
}: {
  tone: BadgeTone;
  children: ReactNode;
}) {
  return <span className={`d-tag a-tag a-tag--${tone}`}>{children}</span>;
}

/* ---------- Switch ---------- */
export interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  text?: string;
  label?: string; // accessible name when no visible text
  disabled?: boolean;
}
export function Switch({
  checked,
  onChange,
  text,
  label,
  disabled,
}: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={text ? undefined : label}
      disabled={disabled}
      className={`a-switch${checked ? ' on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <i aria-hidden="true" />
      {text && <span>{text}</span>}
    </button>
  );
}

/* ---------- Tri-state checkbox ---------- */
export interface TriCheckboxProps {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}
export function TriCheckbox({
  checked,
  indeterminate = false,
  onChange,
  label,
  disabled,
}: TriCheckboxProps) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate && !checked;
  }, [indeterminate, checked]);
  return (
    <input
      ref={ref}
      type="checkbox"
      className="a-check"
      checked={checked}
      disabled={disabled}
      aria-label={label}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

/* ---------- Modal ---------- */
const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md';
}
export function Modal({
  title,
  onClose,
  children,
  footer,
  size = 'md',
}: ModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const titleId = useId();

  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    const node = ref.current;
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const focusable = (): HTMLElement[] =>
      Array.from(node?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    (
      node?.querySelector<HTMLElement>('[data-autofocus]') ?? focusable()[0]
    )?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
      if (e.key === 'Tab') {
        const list = focusable();
        if (list.length === 0) return;
        const first = list[0];
        const last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);

  return createPortal(
    <div
      className="a-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className={`a-modal a-modal--${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="a-modal-head">
          <h2 id={titleId}>{title}</h2>
          <button
            type="button"
            className="a-icon-btn"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="a-modal-body">{children}</div>
        {footer && <div className="a-modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

/* ---------- Confirm dialog ---------- */
export interface ConfirmDialogProps {
  title: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'default';
  onConfirm: () => void;
  onCancel: () => void;
  children: ReactNode;
}
export function ConfirmDialog({
  title,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'danger',
  onConfirm,
  onCancel,
  children,
}: ConfirmDialogProps) {
  return (
    <Modal
      size="sm"
      title={title}
      onClose={onCancel}
      footer={
        <>
          <button
            type="button"
            className="a-btn a-btn--ghost"
            data-autofocus
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`a-btn ${tone === 'danger' ? 'a-btn--danger-solid' : 'a-btn--primary'}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className={`a-confirm a-confirm--${tone}`}>
        {tone === 'danger' && (
          <span className="a-confirm-icon">
            <AlertTriangle aria-hidden="true" />
          </span>
        )}
        <div>{children}</div>
      </div>
    </Modal>
  );
}

/* ---------- Empty + loading ---------- */
export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  text?: string;
  action?: ReactNode;
}
export function EmptyState({
  icon: Icon,
  title,
  text,
  action,
}: EmptyStateProps) {
  return (
    <div className="a-empty">
      <span className="d-mini" aria-hidden="true">
        <Icon />
      </span>
      <strong>{title}</strong>
      {text && <small>{text}</small>}
      {action}
    </div>
  );
}

export function RowsSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div className="a-skel-list" role="status" aria-live="polite">
      <span className="d-sr">Loading…</span>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="a-skel" />
      ))}
    </div>
  );
}
