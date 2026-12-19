import { useEffect } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import {
  permissionGuard,
  usePermissionGuard,
} from '../../services/permissionGuard';

/**
 * Root-mounted denial feedback for permissionGuard. Shows a standardized
 * access-denied banner whenever guard() blocks an action; no per-page
 * wrappers needed. Mounted once in main.tsx alongside the other hosts.
 */
export function PermissionGuardHost() {
  const { denial } = usePermissionGuard();

  useEffect(() => {
    if (!denial) return;
    const timer = window.setTimeout(
      () => permissionGuard.dismissDenial(),
      6000
    );
    return () => window.clearTimeout(timer);
  }, [denial]);

  if (!denial) return null;

  return (
    <div
      className="pg-host"
      role="alert"
      aria-live="assertive"
      data-testid="permission-denial"
    >
      <span className="pg-host-icon" aria-hidden="true">
        <ShieldAlert aria-hidden="true" />
      </span>
      <div className="pg-host-text">
        <strong>Access restricted</strong>
        <span>
          You don't have permission to {denial.action} in {denial.menu}.
        </span>
      </div>
      <button
        type="button"
        className="pg-host-close"
        aria-label="Dismiss access message"
        onClick={() => permissionGuard.dismissDenial()}
      >
        <X aria-hidden="true" />
      </button>
    </div>
  );
}
