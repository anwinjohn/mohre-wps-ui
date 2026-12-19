import { Link, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { staticRouteLabel } from '../routing/routes';
import { useSession } from '../context/SessionContext';

export default function AccessDenied() {
  const location = useLocation();
  const state = location.state as { from?: string } | null;
  const route = state?.from ? { label: staticRouteLabel(state.from) } : undefined;
  const { user, selectedOrganization } = useSession();

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl shadow-slate-900/5">
        <span className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50">
          <ShieldAlert className="h-7 w-7 text-amber-600" aria-hidden="true" />
        </span>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">
          Access restricted
        </h1>
        <p className="mt-2 text-[14px] leading-relaxed text-slate-500">
          {route ? (
            <>
              The <strong className="text-slate-700">{route.label}</strong> area
              requires a higher role than your current{' '}
              <strong className="capitalize text-slate-700">
                {user?.role ?? 'unknown'}
              </strong>{' '}
              role in {selectedOrganization?.name ?? 'this organisation'}.
            </>
          ) : (
            'You do not have permission to open this page.'
          )}
        </p>
        <p className="mt-1 text-[12px] text-slate-400">
          This attempt has been recorded for compliance.
        </p>
        <Link
          to="/dashboard"
          className="mt-6 inline-block rounded-xl bg-teal-700 px-5 py-2.5 text-[14px] font-semibold text-white transition hover:bg-teal-800"
        >
          Back to dashboard
        </Link>
      </div>
    </div>
  );
}
