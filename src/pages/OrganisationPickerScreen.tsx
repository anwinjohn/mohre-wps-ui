import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Building,
  Check,
  Loader2,
  LogOut,
  Search,
  AlertCircle,
  Lock,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { useSession } from '../context/useSession';
import BrandMark from '../components/auth/BrandMark';

const SEARCH_THRESHOLD = 5;

/**
 * Where a basic-user onboarding session lands. Kept in sync with the
 * dashboard's onboarding banner route; adjust here if routing changes.
 */
const ONBOARDING_ROUTE = '/dashboard';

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

const STATUS_COPY: Record<string, string> = {
  PENDING: 'Awaiting approval — selection unlocks once approved',
  SUSPENDED: 'Suspended — contact your administrator',
};

/**
 * Post-login gate: the user picks the organisation to work in before the
 * dashboard loads. Only status === 'ACTIVE' organisations are selectable;
 * non-ACTIVE memberships are shown with their status and stay disabled.
 *
 * Two exclusive paths lead out of this screen:
 * - org card + Continue → POST /v1/user/access { basicUser: false, org } and
 *   the organisation's RBAC menu.
 * - "Onboard New Company" (only rendered when canOnboardCompany) → POST
 *   /v1/user/access { basicUser: true } and the onboarding dashboard flow.
 */
export function OrganisationPickerScreen() {
  const {
    user,
    organizations,
    selectedOrganization,
    selectOrganization,
    loadBasicUserAccess,
    signOut,
  } = useSession();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [onboarding, setOnboarding] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(
    selectedOrganization?.id ?? null
  );

  const orgs = organizations ?? [];
  const canOnboard = user?.canOnboardCompany === true;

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
      // Loads the org-scoped RBAC tree; the effect on the selected org id
      // re-fetches through the same dedupe key, so this is not duplicated.
      await selectOrganization(pending);
      navigate(ONBOARDING_ROUTE, { replace: true });
    } catch {
      setError('Could not save that organisation. Please try again.');
      setSaving(false);
    }
  }

  async function startOnboarding() {
    if (onboarding) return;
    setOnboarding(true);
    setError(null);
    try {
      const access = await loadBasicUserAccess();
      if (!access) {
        setError('Could not load the onboarding menu. Please try again.');
        setOnboarding(false);
        return;
      }
      navigate(ONBOARDING_ROUTE, { replace: true });
    } catch {
      setError('Could not start onboarding. Please try again.');
      setOnboarding(false);
    }
  }

  const userInitials = initials(
    (user?.email ?? '?').split('@')[0].replace(/[._-]+/g, ' ')
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <div className="header-spaced brand">
            <BrandMark />
            <div>
              <div className="brand-name">Payroll Connect</div>
              <div className="brand-tagline">
                Bridging Enterprises &amp; Payroll Services
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden md:flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold text-white">
                {userInitials}
              </span>
              <span className="max-w-[220px] truncate text-sm text-slate-600">
                {user?.email}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none transition hover:bg-slate-50 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="flex flex-1 items-start justify-center px-4 py-10 sm:items-center sm:py-14">
        <div className="w-full max-w-6xl animate-slide-up">
          {/* Step header with the onboarding CTA promoted out of the card list */}
          <div className="mb-8 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-sky-700">
                Step 2 of 2 · Workspace
              </p>
              <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">
                Choose your workspace
              </h1>
              <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-slate-600">
                Your permissions, payroll and MoHRE services, and data are scoped
                to the organisation you pick. You can switch any time.
              </p>
            </div>

            {canOnboard && (
              <button
                type="button"
                disabled={onboarding || saving}
                onClick={() => void startOnboarding()}
                className="group inline-flex h-11 flex-shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-sky-700 px-4 text-sm font-semibold text-white shadow-sm outline-none transition hover:bg-sky-800 focus-visible:ring-4 focus-visible:ring-sky-500/30 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {onboarding ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Preparing…
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4" /> Onboard New Company
                    <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                  </>
                )}
              </button>
            )}
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg shadow-slate-900/5">
            <div className="p-4 sm:p-6">
              <div aria-live="assertive" role="alert" className="empty:hidden">
                {error && (
                  <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                    <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                    <span>{error}</span>
                  </div>
                )}
              </div>

              {showSearch(orgs.length) && (
                <div className="relative mb-4">
                  <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={`Search ${orgs.length} organisations…`}
                    aria-label="Search organisations"
                    autoFocus
                    className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-11 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-sky-500 focus:ring-4 focus:ring-sky-500/15"
                  />
                </div>
              )}

              {orgs.length === 0 ? (
                <div className="px-6 py-8 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50">
                    <Building className="h-6 w-6 text-slate-400" />
                  </div>
                  <p className="mt-3 text-sm font-semibold">
                    No organisation linked yet
                  </p>
                  <p className="mt-1 text-sm text-slate-500">
                    {canOnboard
                      ? 'Use “Onboard New Company” above to get started.'
                      : 'Submit an organisation onboarding request to get started.'}
                  </p>
                </div>
              ) : filtered.length === 0 ? (
                <div className="px-6 py-8 text-center">
                  <p className="break-words text-sm font-semibold">
                    No matches for “{query}”
                  </p>
                  <p className="mt-1 text-sm text-slate-500">
                    Check the spelling or clear the search.
                  </p>
                </div>
              ) : (
                <ul
                  className={`grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 ${
                    showSearch(orgs.length)
                      ? '-m-1 max-h-[460px] overflow-y-auto p-1'
                      : ''
                  }`}
                >
                  {filtered.map((org) => {
                    const active = pending?.id === org.id;
                    const selectable = org.status === 'ACTIVE';
                    const note = STATUS_COPY[org.status];
                    return (
                      <li key={org.id}>
                        <button
                          type="button"
                          onClick={() => selectable && setPendingId(org.id)}
                          disabled={!selectable}
                          aria-pressed={active}
                          aria-describedby={note ? `org-note-${org.id}` : undefined}
                          className={`group flex h-full w-full flex-col rounded-xl border p-5 text-left outline-none transition focus-visible:ring-4 focus-visible:ring-sky-500/30 ${
                            active
                              ? 'border-sky-600 bg-sky-50/60 shadow-md ring-1 ring-sky-600'
                              : selectable
                                ? 'cursor-pointer border-slate-200 bg-white shadow-sm hover:-translate-y-0.5 hover:border-slate-400 hover:shadow-md'
                                : 'cursor-not-allowed border-slate-200 bg-slate-50'
                          }`}
                        >
                          <span className="flex w-full items-start justify-between gap-3">
                            <span
                              className={`flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${tintFor(org.id)} text-base font-bold text-white shadow-sm ${selectable ? '' : 'grayscale opacity-60'}`}
                            >
                              {initials(org.name)}
                            </span>
                            {active ? (
                              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-sky-600">
                                <Check className="h-3.5 w-3.5 text-white" />
                              </span>
                            ) : selectable ? (
                              <ArrowRight className="h-5 w-5 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-900" />
                            ) : (
                              <Lock
                                className="h-4 w-4 text-slate-400"
                                aria-label={`${org.status} — unavailable`}
                              />
                            )}
                          </span>

                          <span className="mt-5 line-clamp-2 break-words text-[15px] font-semibold leading-snug">
                            {org.name}
                          </span>
                          <span className="mt-1 break-all font-mono text-xs text-slate-500">
                            {org.code}
                          </span>

                          <span className="mt-auto flex flex-wrap items-center gap-2 pt-4">
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide ${statusTone(org.status)}`}
                            >
                              {org.status}
                            </span>
                            {org.isDefault && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-slate-600">
                                <ShieldCheck className="h-3 w-3" /> Default
                              </span>
                            )}
                          </span>

                          {note && (
                            <span
                              id={`org-note-${org.id}`}
                              className="mt-2 block text-[11.5px] leading-snug text-slate-500"
                            >
                              {note}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              {hasDefaultActive && (
                <p className="mt-3 text-xs text-slate-500">
                  Your default organisation is pre-selected. You can change it
                  before continuing.
                </p>
              )}
            </div>

            <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <p className="min-w-0 truncate text-sm text-slate-500">
                {pending ? (
                  <>
                    Selected:{' '}
                    <span className="font-semibold text-slate-900">
                      {pending.name}
                    </span>
                  </>
                ) : canOnboard ? (
                  'Select an organisation, or onboard a new company'
                ) : (
                  'Select an organisation to continue'
                )}
              </p>
              <button
                type="button"
                disabled={!canProceed || saving}
                onClick={() => void proceed()}
                className="flex h-11 flex-shrink-0 items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 text-sm font-semibold text-white outline-none transition hover:bg-slate-800 focus-visible:ring-4 focus-visible:ring-sky-500/30 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Saving…
                  </>
                ) : (
                  <>
                    Continue to Dashboard <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>
          </div>

          <p className="mt-5 flex items-center justify-center gap-1.5 text-xs text-slate-500">
            <Lock className="h-3 w-3" /> Access is enforced per organisation on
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
