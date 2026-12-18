import { NavLink } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Building2,
  Check,
  ChevronDown,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { ROUTES, routeAllows } from './layout/Sidebar';
import { useAuth } from '../context/AuthContext';

const GROUP_LABELS = {
  services: 'Services',
  insights: 'Insights',
  account: 'Account',
} as const;

function initials(name: string) {
  return name
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { activeTenant } = useAuth();
  const groups = ['services', 'insights', 'account'] as const;

  return (
    <>
      <div
        className={`fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-sm transition-opacity lg:hidden ${
          open ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        onClick={onClose}
        aria-hidden="true"
      />
      <nav
        id="app-sidebar"
        aria-label="Main navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-slate-200/70 bg-white/90 backdrop-blur-xl transition-transform duration-300 lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-6 pb-2 pt-6">
          <div className="flex items-center gap-2.5">
            <Logo />
            <span className="text-[15px] font-semibold tracking-tight text-slate-900">
              Payroll Connect
            </span>
          </div>
          <button
            type="button"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 lg:hidden"
            onClick={onClose}
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-3 pb-6 pt-2">
          {groups.map((group) => {
            const items = ROUTES.filter(
              (r) => r.group === group && routeAllows(r, activeTenant?.role)
            );
            if (!items.length) return null;
            return (
              <div key={group} className="mb-5">
                <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-widest text-slate-400">
                  {GROUP_LABELS[group]}
                </p>
                <ul className="space-y-0.5">
                  {items.map(({ key, path, label, icon: Icon, badge }) => (
                    <li key={key}>
                      <NavLink
                        to={path}
                        end
                        onClick={onClose}
                        className={({ isActive }) =>
                          `flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] font-medium transition-colors ${
                            isActive
                              ? 'bg-teal-600/10 text-teal-800'
                              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                          }`
                        }
                      >
                        {({ isActive }) => (
                          <>
                            <Icon
                              className={`h-[18px] w-[18px] ${
                                isActive ? 'text-teal-700' : 'text-slate-400'
                              }`}
                              aria-hidden="true"
                            />
                            <span className="flex-1">{label}</span>
                            {badge ? (
                              <b
                                className="rounded-full bg-teal-600 px-1.5 py-0.5 text-[10px] font-semibold text-white"
                                aria-label={`${badge} unread`}
                              >
                                {badge}
                              </b>
                            ) : null}
                          </>
                        )}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
        <div className="border-t border-slate-200/70 px-6 py-4 text-[11px] leading-relaxed text-slate-400">
          Secure &amp; compliant with UAE regulations.
        </div>
      </nav>
    </>
  );
}

function Logo() {
  return (
    <svg className="h-8 w-8" viewBox="0 0 76 76" aria-hidden="true">
      <path
        d="M9 28 34 3q5-5 10 0l9 9-34 34q-5 5-10 0l-9-9q-5-5 0-9Z"
        fill="#81D8D0"
      />
      <path
        d="M34 38 48 24q5-5 10 0l9 9-24 24q-5 5-10 0l-9-9Z"
        fill="#18A7B5"
      />
      <path
        d="m40 60 8-8q5-5 10 0l9 9-8 8q-5 5-10 0Z"
        fill="#fff"
        fillOpacity=".85"
      />
    </svg>
  );
}

function TenantMenu() {
  const { user, tenants, activeTenant, switchTenant, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!(e.target instanceof Node) || !ref.current?.contains(e.target))
        setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className="flex items-center gap-3 rounded-full border border-white/30 bg-white/70 py-1.5 pl-1.5 pr-3 shadow-sm backdrop-blur transition hover:bg-white"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span
          className="flex h-8 w-8 items-center justify-center rounded-full bg-teal-600 text-xs font-semibold text-white"
          aria-hidden="true"
        >
          {initials(user?.name ?? '?')}
        </span>
        <span className="hidden text-left sm:block">
          <strong className="block text-[13px] font-semibold leading-tight text-slate-900">
            {activeTenant?.name ?? 'No organisation'}
          </strong>
          <small className="block text-[11px] capitalize leading-tight text-slate-500">
            {activeTenant?.role ?? '—'} · Corporate Portal
          </small>
        </span>
        <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
      </button>
      {open && (
        <div
          className="absolute right-0 z-50 mt-2 w-72 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10"
          role="menu"
          aria-label="Switch organisation"
        >
          <p className="px-4 pb-1 pt-3.5 text-[11px] font-semibold uppercase tracking-widest text-slate-400">
            Organisations
          </p>
          {tenants.map((t) => (
            <button
              key={t.tenantId}
              type="button"
              role="menuitemradio"
              aria-checked={t.tenantId === activeTenant?.tenantId}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] text-slate-700 hover:bg-slate-50"
              onClick={() => {
                switchTenant(t.tenantId);
                setOpen(false);
              }}
            >
              <Building2
                className="h-4 w-4 text-slate-400"
                aria-hidden="true"
              />
              <span className="flex-1">
                {t.name}
                <small className="block text-[11px] capitalize text-slate-400">
                  {t.role}
                </small>
              </span>
              {t.tenantId === activeTenant?.tenantId && (
                <Check className="h-4 w-4 text-teal-600" aria-hidden="true" />
              )}
            </button>
          ))}
          <hr className="border-slate-100" />
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-3 px-4 py-3 text-left text-[14px] text-slate-700 hover:bg-slate-50"
            onClick={() => {
              setOpen(false);
              void signOut();
            }}
          >
            <LogOut className="h-4 w-4 text-slate-400" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      )}
    </div>
  );
}

function Header({ onMenu }: { onMenu: () => void }) {
  const { user } = useAuth();
  return (
    <header className="sticky top-0 z-30 bg-gradient-to-r from-teal-900 via-teal-800 to-teal-700">
      <div className="flex items-center justify-between gap-3 px-5 py-3.5 lg:px-8">
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="rounded-xl p-2 text-white/90 hover:bg-white/10 lg:hidden"
            onClick={onMenu}
            aria-label="Open navigation"
            aria-controls="app-sidebar"
          >
            <Menu className="h-5 w-5" />
          </button>
          <p className="text-[13px] text-white/70">Welcome back,</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="relative rounded-xl p-2 text-white/90 hover:bg-white/10"
            aria-label="Notifications, 3 unread"
          >
            <Bell className="h-5 w-5" />
            <i
              className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-400"
              aria-hidden="true"
            />
          </button>
          <TenantMenu />
        </div>
      </div>
      <div className="px-5 pb-6 pt-1 lg:px-8">
        <h1 className="text-[22px] font-semibold tracking-tight text-white">
          Hello, <span className="font-bold">{user?.name}</span>
        </h1>
        <div className="mt-3 h-px w-16 bg-white/30" aria-hidden="true" />
      </div>
    </header>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const [navOpen, setNavOpen] = useState(false);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setNavOpen(false);
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, []);

  return (
    <div className="min-h-screen bg-slate-50">
      <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />
      <div className="lg:pl-72">
        <Header onMenu={() => setNavOpen(true)} />
        <main className="mx-auto w-full max-w-6xl px-5 py-8 lg:px-8">
          {children}
        </main>
        <footer className="px-5 pb-8 text-center text-[12px] text-slate-400 lg:px-8">
          © Copyright 2026 Al Rostamani International Exchange | Licensed by the
          Central Bank of the UAE.
        </footer>
      </div>
    </div>
  );
}
