import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
      <span className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100">
        <Compass className="h-7 w-7 text-slate-400" aria-hidden="true" />
      </span>
      <h1 className="text-xl font-semibold tracking-tight text-slate-900">
        Page not found
      </h1>
      <p className="mt-2 text-[14px] text-slate-500">
        The page you were looking for doesn't exist.
      </p>
      <Link
        to="/dashboard"
        className="mt-6 inline-block rounded-xl bg-teal-700 px-5 py-2.5 text-[14px] font-semibold text-white transition hover:bg-teal-800"
      >
        Back to dashboard
      </Link>
    </div>
  );
}
