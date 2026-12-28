import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Menu } from 'lucide-react';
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
   * Decorative banner. Pass it ONLY from the Dashboard; when omitted no banner
   * is rendered under the top bar.
   */
  heroImage?: string;
  /** Rendered inside the banner under the top bar (e.g. the greeting). */
  heroContent?: ReactNode;
  /** Forwarded to <main aria-busy>. */
  busy?: boolean;
  children: ReactNode;
}

/** True when `path` equals `activeNav` or `activeNav` descends from it. */
function keyPrefix(path: string, activeNav: string): boolean {
  return activeNav === path || activeNav.startsWith(`${path}/`);
}

export function AppLayout({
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
  // The flattened route table already includes every child from the access
  // tree, so a nested sub-route matches its own menu entry; longer paths win
  // so a parent and its child on the same pathname prefix resolve correctly.
  const matches = routes.filter((r) => keyPrefix(r.path, activeNav));
  const best = matches.sort((a, b) => b.path.length - a.path.length)[0] ?? null;
  const pageTitle = best?.label;
  const pageSubTitle = best?.subtitle;
  const TitleTag = hasHero ? 'p' : 'h1';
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
        <header className="d-topbar">
          <button
            type="button"
            className="d-burger"
            onClick={() => setNavOpen(true)}
            aria-label="Open navigation"
            aria-expanded={navOpen}
            aria-controls="d-sidebar"
          >
            <Menu />
          </button>
          <div className="d-page-title">
            {/* The dashboard greeting owns the h1 when a hero is shown. */}
            {pageTitle ? (
              <TitleTag className="d-page-heading">{pageTitle}</TitleTag>
            ) : null}
            {pageSubTitle ? (
              <span className="d-page-sub">{pageSubTitle}</span>
            ) : null}
          </div>
          <HeaderActions
            onSwitchOrganization={async (org) => {
              await onSwitchOrganization(org);
            }}
            onSignOut={onSignOut}
            notifications={notifications}
            unreadCount={unreadCount}
            onMarkRead={markRead}
            onMarkAllRead={markAllRead}
          />
        </header>

        {hasHero ? (
          <div
            className="d-hero"
            style={{ backgroundImage: `url(${heroImage})` }}
          >
            {heroContent}
          </div>
        ) : null}

        <main className="d-canvas" aria-busy={busy}>
          {children}
        </main>

        <footer className="d-footer">
          <span>
            © Copyright 2026 Al Rostamani International Exchange | Licensed by
            the Central Bank of the UAE.
          </span>
        </footer>
      </div>
    </div>
  );
}
