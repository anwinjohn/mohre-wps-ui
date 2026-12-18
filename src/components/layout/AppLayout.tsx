import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Menu } from 'lucide-react';
import type { Session, Tenant } from '../../types/session';
import { ROUTES } from '../../routing/routes';
import { MOCK_NOTIFICATIONS } from '../../data/notifications';
import { useNotifications } from '../../hooks/useNotifications';
import { Sidebar } from './Sidebar';
import { HeaderActions } from './HeaderActions';
import '../../styles/app.css';
import '../../styles/dashboard.css';
import '../../styles/shell.css'; // must load after dashboard.css

export interface AppLayoutProps {
  session: Session;
  /** Null in the onboarding state (no selected organisation yet). */
  tenant: Tenant | null;
  onSwitchTenant: (id: string) => void;
  onSignOut: () => void;
  activeNav: string;
  onNavigate: (id: string) => void;
  /**
   * Decorative banner. Pass it ONLY from the Dashboard; when omitted the
   * header renders as a plain top bar (no image, normal flow).
   */
  heroImage?: string;
  /** Rendered under the action bar, inside the banner (e.g. the greeting). */
  heroContent?: ReactNode;
  /** Forwarded to <main aria-busy>. */
  busy?: boolean;
  children: ReactNode;
}

export function AppLayout({
  session,
  tenant,
  onSwitchTenant,
  onSignOut,
  activeNav,
  onNavigate,
  heroImage,
  heroContent,
  busy,
  children,
}: AppLayoutProps) {
  const [navOpen, setNavOpen] = useState(false);
  const { notifications, unreadCount, markRead, markAllRead } =
    useNotifications(MOCK_NOTIFICATIONS);

  const closeNav = useCallback(() => setNavOpen(false), []);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setNavOpen(false);
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, []);

  const hasHero = Boolean(heroImage);
  const route = ROUTES.find((r) => r.key === activeNav);
  const pageTitle = route?.title;
  const pageSubtitle = route?.subtitle;

  return (
    <div className="dash">
      <Sidebar
        open={navOpen}
        onClose={closeNav}
        active={activeNav}
        onSelect={onNavigate}
        unreadCount={unreadCount}
      />
      <div className="d-main">
        <header
          className={`d-header${hasHero ? '' : ' d-header--plain'}`}
          style={hasHero ? { backgroundImage: `url(${heroImage})` } : undefined}
        >
          <div className="d-header-bar">
            <button
              type="button"
              className="d-glass d-icon d-burger"
              onClick={() => setNavOpen(true)}
              aria-label="Open navigation"
              aria-expanded={navOpen}
              aria-controls="d-sidebar"
            >
              <Menu />
            </button>
            {!hasHero && pageTitle ? (
              <div className="d-page-title">
                <h1 className="a-title">{pageTitle}</h1>
                {pageSubtitle ? <p className="a-sub">{pageSubtitle}</p> : null}
              </div>
            ) : null}
            <HeaderActions
              session={session}
              tenant={tenant}
              onSwitchTenant={onSwitchTenant}
              onSignOut={onSignOut}
              notifications={notifications}
              unreadCount={unreadCount}
              onMarkRead={markRead}
              onMarkAllRead={markAllRead}
            />
          </div>
          {hasHero ? heroContent : null}
        </header>

        <main className="d-canvas" aria-busy={busy}>
          {children}
        </main>
      </div>

      <footer className="d-footer">
        <span>
          © Copyright 2026 Al Rostamani International Exchange | Licensed by the
          Central Bank of the UAE.
        </span>
      </footer>
    </div>
  );
}
