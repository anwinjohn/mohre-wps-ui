import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  ShieldCheck,
  Landmark,
  BarChart3,
  Bell,
  ChevronDown,
  Menu,
  X,
  ArrowRight,
  Check,
  UsersRound,
  FileCheck2,
  HardHat,
  FileCog,
  CalendarDays,
  CheckCircle2,
  AlertTriangle,
  LogOut,
  Building2,
  History,
  Link2,
  TrendingUp,
  Info,
  LayoutGrid,
  BadgeCheck,
} from 'lucide-react';
import { fetchDashboard } from '../data/data';
import type { DashboardData, Session, Tenant } from '../types/session';
import { AppLayout } from '../components/layout/AppLayout';
import { useShellSession } from '../hooks/useShellSession';
import bannerImage from '../assets/header_banner.webp';
import '../styles/dashboard.css';
import { ROUTES } from '../components/layout/Sidebar';

const NAV = ROUTES.map(({ key, label, icon, badge }) => ({
  id: key,
  label,
  icon,
  badge,
}));

const SERVICES = [
  {
    icon: UsersRound,
    badge: true,
    name: 'Employee & Wage Verification',
    title: (
      <>
        Employee &amp;
        <br />
        Wage Verification
      </>
    ),
  },
  {
    icon: ShieldCheck,
    name: 'Employer WPS Status Checks',
    title: (
      <>
        Employer WPS
        <br />
        Status Checks
      </>
    ),
  },
  {
    icon: Landmark,
    name: 'Establishment & Workforce Data',
    title: (
      <>
        Establishment &amp;
        <br />
        Workforce Data
      </>
    ),
  },
  {
    icon: HardHat,
    name: 'Domestic Worker Wage & Payment Integrations',
    title: (
      <>
        Domestic Worker
        <br />
        Wage &amp; Payment
        <br />
        Integrations
      </>
    ),
  },
];

const QUICK_LINKS = [
  {
    icon: ShieldCheck,
    label: (
      <>
        WPS Status
        <br />
        Check
      </>
    ),
  },
  {
    icon: UsersRound,
    label: (
      <>
        Employee
        <br />
        Management
      </>
    ),
  },
  {
    icon: BarChart3,
    label: (
      <>
        Reports
        <br />
        &amp; Analytics
      </>
    ),
  },
  {
    icon: Landmark,
    label: (
      <>
        MOHRE
        <br />
        Services
      </>
    ),
  },
];

const initials = (name: string) =>
  name
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

function Logo() {
  return (
    // <svg className="d-logo" viewBox="0 0 76 76" aria-hidden="true">
    //   <path
    //     d="M9 28 34 3q5-5 10 0l9 9-34 34q-5 5-10 0l-9-9q-5-5 0-9Z"
    //     fill="#81D8D0"
    //   />
    //   <path
    //     d="M34 38 48 24q5-5 10 0l9 9-24 24q-5 5-10 0l-9-9Z"
    //     fill="#18A7B5"
    //   />
    //   <path
    //     d="m40 60 8-8q5-5 10 0l9 9-8 8q-5 5-10 0Z"
    //     fill="#fff"
    //     fillOpacity=".85"
    //   />
    // </svg>
    <svg className="d-logo" viewBox="0 0 76 76" aria-hidden="true">
      {/* Left sweeping ribbon */}
      <path
        d="M4 14h11c6 0 11 4 14 10l12 24c3 6 8 10 14 10H43c-6 0-11-4-14-10L17 24c-3-6-8-10-13-10Z"
        fill="#264B56"
      />
      {/* Middle sweeping ribbon */}
      <path
        d="M27 14h11c6 0 11 4 14 10l12 24c3 6 8 10 14 10H66c-6 0-11-4-14-10L40 24c-3-6-8-10-13-10Z"
        fill="#18A7B5"
      />
      {/* Top-right rounded triangle accent */}
      <path d="M52 14h20L63 31c-1.5 2.5-4.5 2.5-6 0L52 14Z" fill="#00CCCC" />
    </svg>
  );
}

/* ---------------- sidebar ---------------- */
function Sidebar({
  open,
  onClose,
  active,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  active: string;
  onSelect: (id: string) => void;
}) {
  return (
    <>
      <div
        className={`d-scrim${open ? ' show' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <nav
        id="d-sidebar"
        className={`d-sidebar${open ? ' open' : ''}`}
        aria-label="Main navigation"
      >
        <div className="d-side-in">
          <div className="d-brand">
            <Logo />
            <span>Payroll Connect</span>
            <button
              className="d-close"
              type="button"
              onClick={onClose}
              aria-label="Close navigation"
            >
              <X />
            </button>
          </div>
          <ul>
            {NAV.map(({ id, label, icon: Icon, badge }) => (
              <li key={id}>
                <button
                  type="button"
                  className={`d-nav${active === id ? ' active' : ''}`}
                  aria-current={active === id ? 'page' : undefined}
                  onClick={() => {
                    onSelect(id);
                    onClose();
                  }}
                >
                  <Icon aria-hidden="true" />
                  <span>{label}</span>
                  {badge ? (
                    <b className="d-badge" aria-label={`${badge} unread`}>
                      {badge}
                    </b>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </nav>
    </>
  );
}

/* ---------------- header ---------------- */
function TenantMenu({
  session,
  tenant,
  onSwitch,
  onSignOut,
}: {
  session: Session;
  tenant: Tenant;
  onSwitch: (id: string) => void;
  onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const items = (): HTMLElement[] =>
    Array.from(
      ref.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') || []
    );
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) btn.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const list = items();
    (
      list.find((el) => el.getAttribute('aria-checked') === 'true') || list[0]
    )?.focus();
    const away = (e: MouseEvent) => {
      if (!(e.target instanceof Node) || !ref.current?.contains(e.target))
        setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(true);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const onMenuKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const list = items(),
      i = list.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => {
      e.preventDefault();
      list[(n + list.length) % list.length]?.focus();
    };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(list.length - 1);
    else if (e.key === 'Tab') setOpen(false);
  };

  return (
    <div className="d-tenant" ref={ref}>
      <button
        ref={btn}
        type="button"
        className="d-glass d-user"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="d-avatar" aria-hidden="true">
          {initials(session.user.name)}
        </span>
        <span className="d-user-text">
          <strong>{tenant.name}</strong>
          <small>Corporate Portal</small>
        </span>
        <ChevronDown aria-hidden="true" />
      </button>
      {open && (
        <div
          className="d-menu"
          role="menu"
          aria-label="Switch organisation"
          onKeyDown={onMenuKey}
        >
          <p className="d-menu-label">Organisations</p>
          {session.tenants.map((t) => (
            <button
              key={t.id}
              type="button"
              role="menuitemradio"
              aria-checked={t.id === tenant.id}
              onClick={() => {
                onSwitch(t.id);
                close(true);
              }}
            >
              <Building2 aria-hidden="true" />
              <span className="m-text">
                {t.name}
                <small>{t.role}</small>
              </span>
              {t.id === tenant.id && (
                <Check aria-hidden="true" className="d-check" />
              )}
            </button>
          ))}
          <hr />
          <button type="button" role="menuitem" onClick={onSignOut}>
            <LogOut aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      )}
    </div>
  );
}

function Header({
  session,
  tenant,
  onSwitch,
  onSignOut,
  onMenu,
  menuOpen,
}: {
  session: Session;
  tenant: Tenant;
  onSwitch: (id: string) => void;
  onSignOut: () => void;
  onMenu: () => void;
  menuOpen: boolean;
}) {
  return (
    <header className="d-header" style={{ backgroundImage: `url(${bannerImage})` }}>
      <div className="d-header-bar">
        <button type="button" className="d-glass d-icon d-burger" onClick={onMenu} aria-label="Open navigation" aria-expanded={menuOpen} aria-controls="d-sidebar">
          <Menu />
        </button>
        <div className="d-header-actions">
          <button type="button" className="d-glass d-icon d-bell" aria-label="Notifications, 3 unread"><Bell /><i aria-hidden="true" /></button>
          <TenantMenu session={session} tenant={tenant} onSwitch={onSwitch} onSignOut={onSignOut} />
        </div>
      </div>
      <div className="d-greeting"><h1>Welcome back, <span>{session.user.name}</span></h1></div>
    </header>
  );
}

// Previous header implementation retained below for reference.
// function Header({
//   session,
//   tenant,
//   onSwitch,
//   onSignOut,
//   onMenu,
//   menuOpen,
// }: {
//   session: Session;
//   tenant: Tenant;
//   onSwitch: (id: string) => void;
//   onSignOut: () => void;
//   onMenu: () => void;
//   menuOpen: boolean;
// }) {
//   return (
//     <header
//       className="d-header"
//       style={{ backgroundImage: `url(${bannerImage})` }}
//     >
//       <div className="d-header-bar">
//         <button
//           type="button"
//           className="d-glass d-icon d-burger"
//           onClick={onMenu}
//           aria-label="Open navigation"
//           aria-expanded={menuOpen}
//           aria-controls="d-sidebar"
//         >
//           <Menu />
//         </button>
//         <div className="d-header-actions">
//           <button
//             type="button"
//             className="d-glass d-icon d-bell"
//             aria-label="Notifications, 3 unread"
//           >
//             <Bell />
//             <i aria-hidden="true" />
//           </button>
//           <TenantMenu
//             session={session}
//             tenant={tenant}
//             onSwitch={onSwitch}
//             onSignOut={onSignOut}
//           />
//         </div>
//       </div>
//       <div className="d-greeting">
//         <h1>
//           Welcome back, <span>{session.user.name}</span>
//         </h1>
//         {/* <p>
//           Manage your workforce, track WPS status and access MoHRE services —
//           all in one place.
//         </p>
//         <div className="d-rule" aria-hidden="true" /> */}
//       </div>
//     </header>
//   );
// }

/* ---------------- cards ---------------- */
function Sparkline({ values }: { values: number[] }) {
  const w = 150,
    h = 46,
    min = Math.min(...values),
    max = Math.max(...values);
  const pts = values.map((v, i) => [
    (i / (values.length - 1)) * w,
    h - 4 - ((v - min) / (max - min || 1)) * (h - 10),
  ]);
  const line = pts
    .map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <defs>
        <linearGradient id="sp-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#18A7B5" stopOpacity=".28" />
          <stop offset="1" stopColor="#18A7B5" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${w} ${h} L0 ${h} Z`} fill="url(#sp-fill)" />
      <path
        d={line}
        fill="none"
        stroke="#18A7B5"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Kpi({
  tone,
  icon: Icon,
  children,
}: {
  tone: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <article className={`d-card d-kpi ${tone}`}>
      <span className="d-disc">
        <Icon aria-hidden="true" />
      </span>
      <div className="d-kpi-body">{children}</div>
    </article>
  );
}

function KpiRow({ data }: { data: DashboardData }) {
  const { employees: e, wps, payroll } = data;
  const ok = wps.state === 'compliant';
  const up = e.delta >= 0;
  return (
    <section className="d-kpis" aria-label="Key metrics">
      <Kpi tone="aqua" icon={UsersRound}>
        <div className="k-top">
          <p className="d-value">{e.total}</p>
          <span className={`d-delta ${up ? 'up' : 'down'}`}>
            {up ? '↑ +' : '↓ −'}
            {Math.abs(e.delta)}%
          </span>
        </div>
        <p className="k-label">Total Employees</p>
        <Sparkline values={e.trend} />
      </Kpi>
      <Kpi
        tone={ok ? 'green' : 'amber'}
        icon={ok ? ShieldCheck : AlertTriangle}
      >
        <p className="k-label">WPS Status</p>
        <p className={`d-value ${ok ? 'ok-text' : 'warn-text'}`}>
          {ok ? 'Compliant' : 'Needs Attention'}{' '}
          {ok ? (
            <BadgeCheck aria-hidden="true" />
          ) : (
            <AlertTriangle aria-hidden="true" />
          )}
        </p>
        <p className="k-sub">Last Checked: {wps.checked}</p>
      </Kpi>
      <Kpi tone="blue" icon={CalendarDays}>
        <p className="k-label">Last Payroll Processed</p>
        <p className="d-value">{payroll.period}</p>
        <p className="k-sub ok-text">
          <CheckCircle2 aria-hidden="true" />{' '}
          {payroll.state === 'Processed successfully'
            ? 'Processed Successfully'
            : payroll.state}
        </p>
      </Kpi>
      {/* <Kpi tone="peach" icon={FileCog}>
        <p className="k-label">Pending Actions</p>
        <p className="d-value">{pending.length}</p>
        <a href="#pending" className="d-link">
          View Details <ArrowRight aria-hidden="true" />
        </a>
      </Kpi> */}
    </section>
  );
}

function CardHead({
  icon: Icon,
  id,
  title,
  children,
}: {
  icon: LucideIcon;
  id: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="d-card-head">
      <span className="d-mini">
        <Icon aria-hidden="true" />
      </span>
      <h2 id={id}>{title}</h2>
      {children}
    </div>
  );
}

function ServicesCard({ states }: { states: DashboardData['services'] }) {
  return (
    <section className="d-card d-services" aria-labelledby="svc-h">
      <CardHead icon={LayoutGrid} id="svc-h" title="Core Services Overview">
        <a href="#services" className="d-link push">
          View All Services <ArrowRight aria-hidden="true" />
        </a>
      </CardHead>
      <ul>
        {SERVICES.map(({ icon: Icon, badge, name, title }, i) => {
          const ok = states[i] === 'operational';
          return (
            <li key={name} className="d-tile">
              <span className="svc-icon">
                <Icon aria-hidden="true" strokeWidth={1.6} />
                {badge && (
                  <CheckCircle2 className="svc-badge" aria-hidden="true" />
                )}
              </span>
              <h3>{title}</h3>
              <span className={`d-status ${ok ? 'ok' : 'warn'}`}>
                {ok ? (
                  <CheckCircle2 aria-hidden="true" />
                ) : (
                  <AlertTriangle aria-hidden="true" />
                )}
                {ok ? 'Operational' : 'Degraded'}
              </span>
              <a
                href="#access"
                className="d-access"
                aria-label={`Access ${name}`}
              >
                Access <ArrowRight aria-hidden="true" />
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function TrendChart({ trends }: { trends: DashboardData['trends'] }) {
  const [range, setRange] = useState('30');
  const n = range === '7' ? 3 : trends.dates.length;
  const dates = trends.dates.slice(-n),
    c = trends.compliance.slice(-n),
    p = trends.payrolls.slice(-n);
  const W = 480,
    H = 250,
    L = 44,
    R = 12,
    T = 12,
    B = 28;
  const x = (i: number) => L + (i / (dates.length - 1)) * (W - L - R);
  const y = (v: number) => T + (1 - v / 100) * (H - T - B);
  const path = (arr: number[]) =>
    arr
      .map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`)
      .join(' ');
  const area = `${path(c)} L${x(c.length - 1)} ${y(0)} L${x(0)} ${y(0)} Z`;
  const step = n > 5 ? 2 : 1;
  const summary = `Compliance rate went from ${c[0]}% to ${c.at(-1)}% and processed payrolls from ${p[0]}% to ${p.at(-1)}% between ${dates[0]} and ${dates.at(-1)}.`;
  return (
    <section className="d-card d-trends" aria-labelledby="tr-h">
      <CardHead icon={TrendingUp} id="tr-h" title="WPS Service Trends">
        <label className="d-select push">
          <span className="d-sr">Time range</span>
          <select value={range} onChange={(e) => setRange(e.target.value)}>
            <option value="30">Last 30 Days</option>
            <option value="7">Last 7 Days</option>
          </select>
          <ChevronDown aria-hidden="true" />
        </label>
      </CardHead>
      <ul className="d-legend">
        <li>
          <i className="a" />
          Compliance Rate
        </li>
        <li>
          <i className="b" />
          Processed Payrolls
        </li>
      </ul>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary}>
        <defs>
          <linearGradient id="tr-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#18A7B5" stopOpacity=".24" />
            <stop offset="1" stopColor="#18A7B5" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 25, 50, 75, 100].map((g) => (
          <g key={g}>
            <line
              x1={L}
              x2={W - R}
              y1={y(g)}
              y2={y(g)}
              stroke="#123f61"
              strokeOpacity=".08"
            />
            <text x={L - 8} y={y(g) + 4} textAnchor="end" className="axis">
              {g}%
            </text>
          </g>
        ))}
        {dates.map(
          (d, i) =>
            i % step === 0 && (
              <text
                key={d}
                x={x(i)}
                y={H - 6}
                textAnchor="middle"
                className="axis"
              >
                {d}
              </text>
            )
        )}
        <path d={area} fill="url(#tr-fill)" />
        <path
          d={path(p)}
          fill="none"
          stroke="#2c8ee6"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d={path(c)}
          fill="none"
          stroke="#18C2C4"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {c.map((v, i) => (
          <circle
            key={i}
            cx={x(i)}
            cy={y(v)}
            r="3.2"
            fill="#18C2C4"
            stroke="#fff"
            strokeWidth="1.5"
          />
        ))}
      </svg>
    </section>
  );
}

function ActivityCard({ items }: { items: DashboardData['activity'] }) {
  return (
    <section className="d-card d-activity" aria-labelledby="ac-h">
      <CardHead icon={History} id="ac-h" title="Recent Activity">
        <a href="#activity" className="d-link push">
          View All <ArrowRight aria-hidden="true" />
        </a>
      </CardHead>
      <ol>
        {items.map((a) => (
          <li key={a.at + a.text}>
            <time>{a.at}</time>
            <div className="a-main">
              <span>{a.text}</span>
              {a.tone === 'icon' ? (
                <Info className="a-info" aria-label={a.tag} role="img" />
              ) : (
                <span className={`d-tag ${a.tone}`}>{a.tag}</span>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function QuickLinks() {
  return (
    <section className="d-card d-quick" aria-labelledby="ql-h">
      <CardHead icon={Link2} id="ql-h" title="Quick Links" />
      <ul>
        {QUICK_LINKS.map(({ icon: Icon, label }, i) => (
          <li key={i}>
            <a href="#quick" className="d-qtile">
              <Icon aria-hidden="true" strokeWidth={1.7} />
              <span>{label}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function InfoCard() {
  return (
    <aside className="d-info" aria-labelledby="inf-h">
      <div className="d-info-copy">
        <h2 id="inf-h">
          <Info aria-hidden="true" /> Stay Compliant. Stay Informed.
        </h2>
        <p>
          Access the latest WPS updates, MOHRE guidelines and support resources.
        </p>
        <button type="button" className="d-learn">
          Learn More <ArrowRight aria-hidden="true" />
        </button>
      </div>
      <FileCheck2 className="d-info-art" aria-hidden="true" strokeWidth={1.2} />
    </aside>
  );
}

function PendingCard({ items }: { items: DashboardData['pending'] }) {
  return (
    <section className="d-card d-pending" id="pending" aria-labelledby="pd-h">
      <CardHead icon={FileCog} id="pd-h" title="Pending Actions">
        <span className="d-count" aria-label={`${items.length} pending`}>
          {items.length}
        </span>
      </CardHead>
      <ul>
        {items.map((p) => (
          <li key={p.title}>
            <div>
              <strong>{p.title}</strong>
              <small>{p.due}</small>
            </div>
            <button type="button" className="d-link">
              Review <ArrowRight aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Skeleton() {
  return (
    <div className="d-skeleton" role="status" aria-live="polite">
      <span className="d-sr">Loading dashboard data…</span>
      <div className="d-kpis">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="d-card sk" />
        ))}
      </div>
      <div className="d-row2">
        <div className="d-card sk tall" />
        <div className="d-card sk tall" />
      </div>
    </div>
  );
}

/* ---------------- page ---------------- */
export function DashboardView({
  session,
  onSignOut,
  onSwitchTenant,
}: {
  session: Session;
  onSignOut: () => void;
  onSwitchTenant: (id: string) => void;
}) {
  const [tenantId, setTenantId] = useState(session.tenants[0].id);
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [navOpen, setNavOpen] = useState(false);
  const [active, setActive] = useState('dashboard');
  const tenant = session.tenants.find((t) => t.id === tenantId) ??
    session.tenants[0] ?? { id: tenantId, name: 'Organisation', role: '' };

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError('');
    fetchDashboard(tenantId)
      .then((d) => !cancelled && setData(d))
      .catch(
        () =>
          !cancelled && setError("We couldn't load this organisation's data.")
      );
    return () => {
      cancelled = true;
    };
  }, [tenantId, retry]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setNavOpen(false);
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, []);

  const closeNav = useCallback(() => setNavOpen(false), []);

  return (
    <div className="dash">
      <Sidebar
        open={navOpen}
        onClose={closeNav}
        active={active}
        onSelect={setActive}
      />
      <div className="d-main">
        <Header
          session={session}
          tenant={tenant}
          onSwitch={(id) => {
            setTenantId(id);
            onSwitchTenant(id);
          }}
          onSignOut={onSignOut}
          onMenu={() => setNavOpen(true)}
          menuOpen={navOpen}
        />
        <main className="d-canvas" aria-busy={!data && !error}>
          {error && (
            <p className="d-error" role="alert">
              {error}{' '}
              <button
                type="button"
                className="d-link"
                onClick={() => setRetry((n) => n + 1)}
              >
                Try again
              </button>
            </p>
          )}
          {!data && !error && <Skeleton />}
          {data && (
            <>
              <KpiRow data={data} />
              <div className="d-row2">
                <ServicesCard states={data.services} />
                <TrendChart trends={data.trends} />
              </div>
              <div className="d-half">
                <ActivityCard items={data.activity} />
                <PendingCard items={data.pending} />
              </div>
              <div className="d-row2">
                <QuickLinks />
                <InfoCard />
              </div>
            </>
          )}
        </main>
      </div>

      <footer className="d-footer">
        {/* <span>
          <ShieldCheck aria-hidden="true" /> Secure &amp; Compliant with UAE
          Regulations <i className="d-vr" aria-hidden="true" /> Integrated with
          Government Systems
        </span> */}
        <span>
          © Copyright 2026 Al Rostamani International Exchange | Licensed by the
          Central Bank of the UAE.
        </span>
      </footer>
    </div>
  );
}

/* ---------------- page ---------------- */
export default function Dashboard() {
  const shell = useShellSession();
  const [active, setActive] = useState('dashboard');
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError('');
    fetchDashboard(shell.tenantId)
      .then((d) => !cancelled && setData(d))
      .catch(
        () =>
          !cancelled && setError("We couldn't load this organisation's data.")
      );
    return () => {
      cancelled = true;
    };
  }, [shell.tenantId, retry]);

  return (
    <AppLayout
      session={shell.session}
      tenant={shell.tenant}
      onSwitchTenant={shell.switchTenant}
      onSignOut={shell.signOut}
      activeNav={active}
      onNavigate={setActive}
      heroImage={bannerImage}
      heroContent={
        <div className="d-greeting">
          <h1>
            Welcome back, <span>{shell.session.user.name}</span>
          </h1>
        </div>
      }
      busy={!data && !error}
    >
      {error && (
        <p className="d-error" role="alert">
          {error}{' '}
          <button
            type="button"
            className="d-link"
            onClick={() => setRetry((n) => n + 1)}
          >
            Try again
          </button>
        </p>
      )}
      {!data && !error && <Skeleton />}
      {data && (
        <>
          <KpiRow data={data} />
          <div className="d-row2">
            <ServicesCard states={data.services} />
            <TrendChart trends={data.trends} />
          </div>
          <div className="d-half">
            <ActivityCard items={data.activity} />
            <PendingCard items={data.pending} />
          </div>
          <div className="d-row2">
            <QuickLinks />
            <InfoCard />
          </div>
        </>
      )}
    </AppLayout>
  );
}
