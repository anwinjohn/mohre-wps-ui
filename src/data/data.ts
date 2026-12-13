import type { DashboardData, Session, Tenant } from '../types/session';

// Mock API layer. Replace with real calls; send the tenant id on every request
// (e.g. `X-Tenant-Id` header) and enforce tenant access on the server.

const TENANTS: Record<string, Tenant> = {
  abc: { id: 'abc', name: 'ABC Trading LLC', role: 'Corporate Admin' },
  gulf: { id: 'gulf', name: 'Gulf Logistics FZE', role: 'Payroll Manager' },
};

const DATES = [
  'Aug 10',
  'Aug 14',
  'Aug 17',
  'Aug 21',
  'Aug 24',
  'Aug 28',
  'Aug 31',
  'Sep 05',
  'Sep 09',
];

const DATA: Record<string, DashboardData> = {
  abc: {
    employees: {
      total: 245,
      delta: 2,
      trend: [221, 226, 229, 231, 236, 238, 241, 243, 245],
    },
    wps: { state: 'compliant', checked: '09 Sep 2026, 14:30' },
    payroll: { period: 'Sep 2026', state: 'Processed successfully' },
    services: ['operational', 'operational', 'operational', 'operational'],
    trends: {
      dates: DATES,
      compliance: [66, 72, 70, 78, 84, 82, 86, 92, 96],
      payrolls: [51, 57, 54, 62, 68, 66, 72, 80, 84],
    },
    activity: [
      {
        at: 'Sep 09, 2026 14:30',
        text: 'WPS Status Check completed –',
        tag: 'Compliant',
        tone: 'solid',
      },
      {
        at: 'Sep 09, 2026 13:15',
        text: 'Payroll Processed – Sep 2026',
        tag: 'Success',
        tone: 'ok',
      },
      {
        at: 'Sep 08, 2026 17:22',
        text: 'New Employee Added – 12 records',
        tag: '12 records added',
        tone: 'icon',
      },
      {
        at: 'Sep 08, 2026 11:10',
        text: 'MOHRE Service Request Submitted',
        tag: 'Submitted',
        tone: 'info',
      },
    ],
    pending: [
      { title: 'Renew 4 expiring work permits', due: 'Due in 6 days' },
      { title: 'Approve October wage file', due: 'Due Oct 01' },
      { title: 'Upload missing Emirates ID (2)', due: 'Due in 12 days' },
    ],
  },
  gulf: {
    employees: {
      total: 112,
      delta: -1,
      trend: [118, 117, 116, 117, 115, 114, 114, 113, 112],
    },
    wps: { state: 'attention', checked: '09 Sep 2026, 09:05' },
    payroll: { period: 'Aug 2026', state: 'Processed successfully' },
    services: ['operational', 'operational', 'operational', 'degraded'],
    trends: {
      dates: DATES,
      compliance: [92, 94, 91, 90, 88, 86, 84, 83, 81],
      payrolls: [88, 90, 89, 85, 84, 80, 79, 76, 74],
    },
    activity: [
      {
        at: 'Sep 09, 2026 09:05',
        text: 'WPS Status Check found 2 issues –',
        tag: 'Review',
        tone: 'warn',
      },
      {
        at: 'Sep 05, 2026 16:40',
        text: 'Payroll Processed – Aug 2026',
        tag: 'Success',
        tone: 'ok',
      },
      {
        at: 'Sep 03, 2026 10:12',
        text: 'Employee Record Removed',
        tag: '1 record removed',
        tone: 'icon',
      },
    ],
    pending: [
      { title: 'Resolve 2 WPS rejections', due: 'Due today' },
      { title: 'Confirm September headcount', due: 'Due in 3 days' },
    ],
  },
};

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function mockSignIn(email: string): Promise<Session> {
  await delay(150);
  const local = (email || 'john.doe').split('@')[0].split(/[._-]/);
  const name = local
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join(' ');
  return {
    user: { name: name || 'John Doe', email },
    tenants: Object.values(TENANTS),
  };
}

export async function fetchDashboard(tenantId: string): Promise<DashboardData> {
  await delay(450);
  if (!DATA[tenantId]) throw new Error('Unknown tenant');
  return DATA[tenantId];
}
