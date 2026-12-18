import { useLocation } from 'react-router-dom';

const TITLES: Record<string, string> = {
  employees: 'Employees',
  wps: 'WPS Services',
  mohre: 'MOHRE Services',
  reports: 'Reports & Analytics',
  settings: 'Settings',
};

export default function ModulePlaceholder() {
  const { pathname } = useLocation();
  const title = TITLES[pathname.split('/')[1] ?? ''] ?? 'Application';

  return (
    <section className="mx-auto max-w-5xl p-6 lg:p-10">
      <h1 className="text-2xl font-semibold text-slate-900">{title}</h1>
      <p className="mt-3 text-sm text-slate-600">
        This section is not available yet.
      </p>
    </section>
  );
}
