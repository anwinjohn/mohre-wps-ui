export type Tenant = {
  id: string;
  /** Organisation code, shown in the header chip (e.g. `ARE-0124`). */
  code: string;
  name: string;
  role: string;
};

export type Session = {
  user: { name: string; email: string; displayName: string };
  tenants: Tenant[];
};

export type LoginMode = 'login' | 'onboarding';

export type DashboardData = {
  employees: { total: number; delta: number; trend: number[] };
  wps: { state: 'compliant' | 'attention'; checked: string };
  payroll: { period: string; state: string };
  services: ('operational' | 'degraded')[];
  trends: { dates: string[]; compliance: number[]; payrolls: number[] };
  activity: {
    at: string;
    text: string;
    tag: string;
    tone: 'solid' | 'ok' | 'icon' | 'info' | 'warn';
  }[];
  pending: { title: string; due: string }[];
};

export type Role = 'admin' | 'manager' | 'viewer';

export type AppUser = {
  id: string;
  email: string;
  name: string;
};
