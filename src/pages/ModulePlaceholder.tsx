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
    <section className="a-page">
      <div className="a-page-head">
        <div>
          <h1 className="a-title">{title}</h1>
          <p className="a-sub">This section is not available yet.</p>
        </div>
      </div>
      <div className="d-card a-empty-module">
        <p>
          This module is on the roadmap. In the meantime, head back to the{' '}
          dashboard for an overview of your workforce services.
        </p>
      </div>
    </section>
  );
}
