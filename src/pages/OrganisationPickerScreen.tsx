import { useMemo, useState } from 'react';
import {
  Building,
  Check,
  ChevronRight,
  Loader2,
  LogOut,
  Search,
  NotebookPen,
  AlertCircle,
  Lock,
} from 'lucide-react';
import { useSession } from '../context/SessionContext';
import BrandMark from '../components/auth/BrandMark';

const SEARCH_THRESHOLD = 5;

/* Deterministic, accessible avatar tints so each org is recognisable at a glance. */
const AVATAR_TINTS = [
  'from-sky-500 to-blue-600',
  'from-teal-500 to-emerald-600',
  'from-cyan-500 to-sky-600',
  'from-amber-500 to-orange-600',
  'from-rose-500 to-pink-600',
];

function tintFor(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return AVATAR_TINTS[h % AVATAR_TINTS.length];
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/** Status badge colour treatment. ACTIVE = usable; everything else = blocked. */
function statusTone(status: string): string {
  switch (status) {
    case 'ACTIVE':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'PENDING':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'SUSPENDED':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

/**
 * Post-login gate: the user picks the organisation to work in before the
 * dashboard loads. Only status === 'ACTIVE' organisations are selectable;
 * non-ACTIVE memberships are shown with their status and stay disabled.
 */
export function OrganisationPickerScreen() {
  const {
    user,
    organizations,
    selectedOrganization,
    selectOrganization,
    signOut,
  } = useSession();
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(
    selectedOrganization?.id ?? null
  );

  const orgs = organizations ?? [];

  const pending = useMemo(
    () => orgs.find((o) => o.id === pendingId) ?? null,
    [orgs, pendingId]
  );

  const hasDefaultActive = useMemo(
    () => orgs.some((o) => o.isDefault && o.status === 'ACTIVE'),
    [orgs]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return orgs;
    return orgs.filter(
      (o) =>
        o.name.toLowerCase().includes(q) || o.code.toLowerCase().includes(q)
    );
  }, [orgs, query]);

  const canProceed = pending !== null && pending.status === 'ACTIVE';

  async function proceed() {
    if (!pending || saving) return;
    setSaving(true);
    setError(null);
    try {
      await selectOrganization(pending);
      // Routing to the dashboard is handled by the route guard once the
      // session carries a selected ACTIVE organisation.
    } catch {
      setError('Could not save that organisation. Please try again.');
      setSaving(false);
    }
  }

  const userInitials = initials(
    (user?.email ?? '?').split('@')[0].replace(/[._-]+/g, ' ')
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 relative overflow-hidden">
      {/* soft ambient background */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(700px 380px at 50% -5%, rgba(14,165,233,0.14), transparent 65%),' +
            'radial-gradient(500px 300px at 90% 100%, rgba(20,184,166,0.10), transparent 60%)',
        }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none opacity-[0.45]"
        style={{
          backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)',
          backgroundSize: '24px 24px',
          maskImage:
            'radial-gradient(ellipse at 50% 30%, black 20%, transparent 70%)',
          WebkitMaskImage:
            'radial-gradient(ellipse at 50% 30%, black 20%, transparent 70%)',
        }}
      />

      {/* ───────── Top bar: identity + escape hatch ───────── */}
      <header className="relative z-10 flex items-center justify-between px-5 sm:px-8 h-16 padding-top:25px">
        <div className="header-spaced brand">
          <BrandMark />
          <div>
            <div className="brand-name">Payroll Connect</div>
            <div className="brand-tagline">
              Bridging Enterprises &amp; Payroll Services
            </div>
          </div>
        </div>

        {/* <div className="flex items-center gap-2.5">
          <BrandMark />
          <span className="font-display font-bold text-slate-900">
            Payroll Connect
          </span>
        </div> */}

        <div className="flex items-center gap-2 sm:gap-3">
          <div className="hidden sm:flex items-center gap-2.5 rounded-full border border-slate-200 bg-white/80 backdrop-blur pl-1.5 pr-3.5 py-1.5">
            <span className="w-7 h-7 rounded-full bg-slate-900 text-white text-[11px] font-semibold flex items-center justify-center">
              {userInitials}
            </span>
            <span className="text-xs font-medium text-slate-600 max-w-[200px] truncate">
              {user?.email}
            </span>
          </div>
          <button
            onClick={() => void signOut()}
            className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium text-slate-500
                       hover:text-slate-900 hover:bg-white transition focus-visible:ring-2 focus-visible:ring-sky-500 outline-none"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign out
          </button>
        </div>
      </header>

      {/* ───────── Content ───────── */}
      <main className="relative z-10 flex-1 flex items-start sm:items-center justify-center px-4 pb-12 pt-6 sm:pt-0">
        <div className="w-full max-w-xl animate-slide-up">
          <div className="text-center mb-8">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 border border-sky-100 text-sky-700 text-[11px] font-semibold uppercase tracking-wider px-3 py-1">
              Step 2 of 2 · Workspace
            </span>
            <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-slate-900">
              Choose your workspace
            </h1>
            <p className="mt-2 text-[15px] text-slate-500 max-w-md mx-auto">
              Your permissions, payroll and MoHRE services, and data are scoped
              to the organisation you pick. You can switch any time.
            </p>
          </div>

          <div className="rounded-3xl bg-white border border-slate-200/80 shadow-xl shadow-slate-900/[0.04] p-3 sm:p-4">
            <div aria-live="assertive" role="alert" className="empty:hidden">
              {error && (
                <div className="mb-3 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </div>

            {showSearch(orgs.length) && (
              <div className="relative mb-3">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={`Search ${orgs.length} organisations…`}
                  aria-label="Search organisations"
                  autoFocus
                  className="w-full h-11 rounded-xl border border-slate-200 bg-slate-50 pl-11 pr-4 text-sm text-slate-900 placeholder:text-slate-400
                             outline-none transition focus:bg-white focus:border-sky-500 focus:ring-4 focus:ring-sky-500/15"
                />
              </div>
            )}

            {orgs.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-10 text-center">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-white border border-slate-200 flex items-center justify-center">
                  <Building className="w-6 h-6 text-slate-300" />
                </div>
                <p className="mt-3 text-sm font-semibold text-slate-800">
                  No organisation linked yet
                </p>
                <p className="text-sm text-slate-500 mt-1">
                  Submit an organisation onboarding request to get started.
                </p>
              </div>
            ) : filtered.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <p className="text-sm font-semibold text-slate-800">
                  No matches for “{query}”
                </p>
                <p className="text-sm text-slate-500 mt-1">
                  Check the spelling or clear the search.
                </p>
              </div>
            ) : (
              <ul
                className={`space-y-1.5 ${
                  showSearch(orgs.length)
                    ? 'max-h-[360px] overflow-y-auto pr-1'
                    : ''
                }`}
              >
                {filtered.map((org) => {
                  const active = pending?.id === org.id;
                  const selectable = org.status === 'ACTIVE';
                  return (
                    <li key={org.id}>
                      <button
                        type="button"
                        onClick={() => selectable && setPendingId(org.id)}
                        disabled={!selectable}
                        aria-pressed={active}
                        className={`group w-full flex items-center gap-4 rounded-2xl border px-4 py-3.5 text-left transition
                          focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-500/20
                          ${selectable ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}
                          ${
                            active
                              ? 'border-sky-400 bg-sky-50/70'
                              : selectable
                                ? 'border-transparent hover:border-slate-200 hover:bg-slate-50'
                                : 'border-transparent bg-slate-50/40'
                          }`}
                      >
                        <span
                          className={`w-11 h-11 rounded-xl bg-gradient-to-br ${tintFor(org.id)} text-white text-sm font-bold
                                      flex items-center justify-center flex-shrink-0 shadow-sm`}
                        >
                          {initials(org.name)}
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-[15px] font-semibold text-slate-900 truncate">
                            {org.code} — {org.name}
                          </span>
                          <span
                            className={`mt-1 inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide ${statusTone(org.status)}`}
                          >
                            {org.status}
                          </span>
                        </span>
                        {active ? (
                          <span className="w-6 h-6 rounded-full bg-sky-500 flex items-center justify-center flex-shrink-0">
                            <Check className="w-3.5 h-3.5 text-white" />
                          </span>
                        ) : selectable ? (
                          <ChevronRight className="w-5 h-5 text-slate-300 flex-shrink-0 transition group-hover:text-sky-500 group-hover:translate-x-0.5" />
                        ) : (
                          <Lock
                            className="w-4 h-4 text-slate-300 flex-shrink-0"
                            aria-label={`${org.status} — unavailable`}
                          />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            {hasDefaultActive && (
              <p className="mt-3 px-2 text-xs text-slate-400">
                Your default organisation is pre-selected. You can change it
                before continuing.
              </p>
            )}
          </div>

          <button
            type="button"
            disabled={!canProceed || saving}
            onClick={() => void proceed()}
            className="mt-5 w-full h-12 rounded-xl bg-slate-900 text-white text-sm font-semibold
                       hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition
                       flex items-center justify-center gap-2"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Saving…
              </>
            ) : (
              <>
                Continue to Dashboard <ChevronRight className="w-4 h-4" />
              </>
            )}
          </button>

          <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-slate-400">
            <Lock className="w-3 h-3" /> Access is enforced per organisation on
            every request.
          </p>
        </div>
      </main>
    </div>
  );
}

function showSearch(count: number): boolean {
  return count > SEARCH_THRESHOLD;
}
