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
    <div className="a-page">
      <div className="a-page-head">
        <div>
          <h1 className="a-title">Notifications</h1>
          <p className="a-sub">Recent activity across your organisation.</p>
        </div>
      </div>
      <ul className="a-notif-list">
        {ITEMS.map((n) => (
          <li key={n.title} className="d-card a-notif-item">
            <span className="d-mini" aria-hidden="true">
              <Bell />
            </span>
            <div className="a-notif-body">
              <h2>{n.title}</h2>
              <p>{n.body}</p>
              <time dateTime={n.time}>{n.time}</time>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
