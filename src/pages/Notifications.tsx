import { Bell } from 'lucide-react';

const ITEMS = [
  {
    title: 'Payroll file accepted',
    body: 'November 2026 salary file was accepted by the central system.',
    time: 'Today, 09:42',
  },
  {
    title: '3 employees verified',
    body: 'New employee records were verified via MOHRE.',
    time: 'Today, 08:15',
  },
  {
    title: 'Salary file rejected',
    body: 'One payment line was rejected — unsupported IBAN format.',
    time: 'Yesterday, 16:20',
  },
];

export default function Notifications() {
  return (
    <div>
      <ul className="space-y-3">
        {ITEMS.map((n) => (
          <li
            key={n.title}
            className="flex gap-4 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-teal-600/10">
              <Bell className="h-5 w-5 text-teal-700" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-[14px] font-semibold text-slate-900">
                {n.title}
              </h2>
              <p className="mt-0.5 text-[13px] leading-relaxed text-slate-500">
                {n.body}
              </p>
              <time className="mt-1 block text-[12px] text-slate-400">
                {n.time}
              </time>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
