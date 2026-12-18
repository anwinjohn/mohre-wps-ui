export type Tenant = {
  id: string;
  name: string;
  role: string;
};

export type Session = {
  user: { name: string; email: string };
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

export interface TenantMembership {
  tenantId: string;
  name: string;
  role: Role;
}

export interface AppUser {
  id: string;
  email: string;
  name: string;
}

export type AuthStatus = 'loading' | 'authed' | 'anon';

export interface AuthContextValue {
  status: AuthStatus;
  user: AppUser | null;
  tenants: TenantMembership[];
  tenantId: string | null;
  activeTenant: TenantMembership | null;
  switchTenant: (tenantId: string) => void;
  signOut: () => Promise<void>;
  refreshTenants: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (name: string, email: string, password: string) => Promise<void>;
}
