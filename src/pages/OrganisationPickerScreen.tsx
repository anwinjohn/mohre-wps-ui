import { useMemo, useState, type KeyboardEvent } from 'react';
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

const SEARCH_THRESHOLD = 5;

/* Deterministic, accessible avatar tints so each org is recognisable at a glance. */
const AVATAR_TINTS = [
  'from-sky-500 to-blue-600',
  'from-teal-500 to-emerald-600',
  'from-violet-500 to-indigo-600',
  'from-amber-500 to-orange-600',
  'from-rose-500 to-pink-600',
  'from-cyan-500 to-sky-600',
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

/* Post-login gate: the user picks the organisation to work in before the
   app loads. The chosen org is bound into the session's org-scoped token
   (token exchange), so every API call carries it. Single-membership users
   are routed here only if the auto-selected org is somehow missing. */
export function OrganisationPickerScreen() {
  const {
    user,
    memberOrganisations,
    activeOrganisationId,
    switchOrganisation,
    signOut,
  } = useSession();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const showSearch = memberOrganisations.length > SEARCH_THRESHOLD;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return memberOrganisations;
    return memberOrganisations.filter((o) => o.name.toLowerCase().includes(q));
  }, [memberOrganisations, query]);

  async function choose(orgId: string) {
    if (busyId) return;
    setBusyId(orgId);
    setError(null);
    try {
      await switchOrganisation(orgId);
    } catch {
      setError('Could not enter that organisation. Please try again.');
      setBusyId(null);
    }
  }

  function onSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && filtered.length > 0) {
      e.preventDefault();
      void choose(filtered[0].id);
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
      <header className="relative z-10 flex items-center justify-between px-5 sm:px-8 h-16">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-500 to-teal-500 flex items-center justify-center shadow-md shadow-sky-500/20">
            <NotebookPen className="w-4 h-4 text-white" />
          </div>
          <span className="font-display font-bold text-slate-900">
            Surveyforge
          </span>
        </div>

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
              Your permissions, Payroll & MoHRE services, data are scoped to the
              organisation you pick. You can switch any time.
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

            {showSearch && (
              <div className="relative mb-3">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={onSearchKey}
                  placeholder={`Search ${memberOrganisations.length} organisations…`}
                  aria-label="Search organisations"
                  autoFocus
                  className="w-full h-11 rounded-xl border border-slate-200 bg-slate-50 pl-11 pr-4 text-sm text-slate-900 placeholder:text-slate-400
                             outline-none transition focus:bg-white focus:border-sky-500 focus:ring-4 focus:ring-sky-500/15"
                />
              </div>
            )}

            {memberOrganisations.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-10 text-center">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-white border border-slate-200 flex items-center justify-center">
                  <Building className="w-6 h-6 text-slate-300" />
                </div>
                <p className="mt-3 text-sm font-semibold text-slate-800">
                  No organisation membership
                </p>
                <p className="text-sm text-slate-500 mt-1">
                  Ask an administrator to add you to an organisation.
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
                className={`space-y-1.5 ${showSearch ? 'max-h-[360px] overflow-y-auto pr-1' : ''}`}
              >
                {filtered.map((org) => {
                  const isActive = activeOrganisationId === org.id;
                  const isBusy = busyId === org.id;
                  return (
                    <li key={org.id}>
                      <button
                        onClick={() => void choose(org.id)}
                        disabled={busyId !== null}
                        aria-current={isActive ? 'true' : undefined}
                        className={`group w-full flex items-center gap-4 rounded-2xl border px-4 py-3.5 text-left transition
                          focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-500/20
                          disabled:cursor-not-allowed ${busyId !== null && !isBusy ? 'opacity-50' : ''}
                          ${
                            isActive
                              ? 'border-sky-400 bg-sky-50/70'
                              : 'border-transparent hover:border-slate-200 hover:bg-slate-50'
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
                            {org.name}
                          </span>
                          <span className="block text-xs text-slate-500 mt-0.5">
                            {isBusy
                              ? 'Entering workspace…'
                              : isActive
                                ? 'Currently selected'
                                : 'Open workspace'}
                          </span>
                        </span>
                        {isBusy ? (
                          <Loader2 className="w-5 h-5 animate-spin text-sky-500 flex-shrink-0" />
                        ) : isActive ? (
                          <span className="w-6 h-6 rounded-full bg-sky-500 flex items-center justify-center flex-shrink-0">
                            <Check className="w-3.5 h-3.5 text-white" />
                          </span>
                        ) : (
                          <ChevronRight className="w-5 h-5 text-slate-300 flex-shrink-0 transition group-hover:text-sky-500 group-hover:translate-x-0.5" />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <p className="mt-5 flex items-center justify-center gap-1.5 text-xs text-slate-400">
            <Lock className="w-3 h-3" /> Access is enforced per organisation on
            every request.
          </p>
        </div>
      </main>
    </div>
  );
}
