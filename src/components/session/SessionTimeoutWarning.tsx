import { Clock, LogOut, ShieldCheck } from 'lucide-react';
import { useSessionActivity } from '../../services/sessionActivityService';
import { useSession } from '../../context/SessionContext';
import '../../styles/sessionTimeout.css';

/**
 * Root-mounted pre-logout warning. Shows at T-60s of inactivity with a live
 * countdown; "Stay signed in" resets the idle clock (and refreshes the token
 * through the session layer), "Log out now" signs out immediately.
 */
export function SessionTimeoutWarning() {
  const { warning, secondsLeft } = useSessionActivity();
  const { status, staySignedIn, signOut } = useSession();

  const open = warning && status === 'authenticated';

  if (!open) return null;

  return (
    <div
      className="st-scrim"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="st-title"
      aria-describedby="st-desc"
    >
      <div className="st-modal">
        <span className="st-icon" aria-hidden="true">
          <Clock />
        </span>
        <h2 id="st-title">Your session is about to expire</h2>
        <p id="st-desc">
          Your session will expire in{' '}
          <strong className="st-count" aria-live="polite">
            {Math.max(0, secondsLeft)}
          </strong>{' '}
          second{secondsLeft === 1 ? '' : 's'} due to inactivity. Stay signed in
          to keep working — your progress will not be lost.
        </p>
        <div className="st-actions">
          <button
            type="button"
            className="st-stay"
            onClick={() => staySignedIn()}
          >
            <ShieldCheck aria-hidden="true" />
            Stay Signed In
          </button>
          <button
            type="button"
            className="st-logout"
            onClick={() => void signOut()}
          >
            <LogOut aria-hidden="true" /> Log out now
          </button>
        </div>
      </div>
    </div>
  );
}
