import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Menu } from 'lucide-react';
import type { Session } from '../../types/session';
import type { NavRoute } from '../../routing/routes';
import type { HeaderActionsProps } from './HeaderActions';
import { MOCK_NOTIFICATIONS } from '../../data/notifications';
import { useNotifications } from '../../hooks/useNotifications';
import { Sidebar } from './Sidebar';
import { HeaderActions } from './HeaderActions';
import '../../styles/app.css';
import '../../styles/dashboard.css';
import '../../styles/roleMenu.css'; // modal/badge styles for the org switcher
import '../../styles/shell.css'; // must load after dashboard.css

export interface AppLayoutProps {
  session: Session;
  /** Null in the onboarding state (no selected organisation yet). */
  tenant: { id: string; code: string; name: string } | null;
  /** Runs the full switch flow (persist, role/menu re-fetch, loader). */
  onSwitchOrganization: (
    org: Parameters<HeaderActionsProps['onSwitchOrganization']>[0]
  ) => Promise<void>;
  onSignOut: () => void;
  /** Route table resolved from the user's role/menu listing. */
  routes: NavRoute[];
  /** Active route path (not key) so dynamic menus match by path. */
  activeNav: string;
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
  routes,
  onSwitchOrganization,
  onSignOut,
  activeNav,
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
  const route = routes.find((r) => r.path === activeNav);
  const pageTitle = route?.label;

  return (
    <div className="dash">
      <Sidebar
        open={navOpen}
        onClose={closeNav}
        active={activeNav}
        onSelect={() => {
          /* Active state is driven by the router's NavLink matching. */
        }}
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
              </div>
            ) : null}
            <HeaderActions
              session={session}
              tenant={tenant}
              onSwitchOrganization={async (org) => {
                await onSwitchOrganization(org);
              }}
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
