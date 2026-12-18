import { LifeBuoy, Mail, Phone } from 'lucide-react';

const CHANNELS = [
  {
    icon: LifeBuoy,
    title: 'Support Centre',
    body: 'Browse guides on WPS filings, MOHRE services and payroll schedules.',
  },
  {
    icon: Mail,
    title: 'Email Support',
    body: 'support@wpsconnect.ae — replies within one business day.',
  },
  {
    icon: Phone,
    title: 'Phone Support',
    body: 'Sun–Thu, 08:00–18:00 GST on 600 000 000.',
  },
];

export default function Help() {
  return (
    <div className="a-page">
      <div className="a-page-head">
        <div>
          <h1 className="a-title">Help &amp; Support</h1>
          <p className="a-sub">
            Guides and contact channels for the Payroll Connect portal.
          </p>
        </div>
      </div>
      <div className="a-help-grid">
        {CHANNELS.map(({ icon: Icon, title, body }) => (
          <article key={title} className="d-card a-help-card">
            <span className="d-mini" aria-hidden="true">
              <Icon />
            </span>
            <h2>{title}</h2>
            <p>{body}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
