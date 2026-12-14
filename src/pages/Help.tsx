import { LifeBuoy, Mail, Phone } from 'lucide-react';

export default function Help() {
  return (
    <div>
      <div className="grid gap-5 md:grid-cols-3">
        {[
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
        ].map(({ icon: Icon, title, body }) => (
          <article
            key={title}
            className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-teal-600/10">
              <Icon className="h-5 w-5 text-teal-700" aria-hidden="true" />
            </span>
            <h2 className="mt-3 text-[15px] font-semibold text-slate-900">
              {title}
            </h2>
            <p className="mt-1.5 text-[14px] leading-relaxed text-slate-500">
              {body}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}
