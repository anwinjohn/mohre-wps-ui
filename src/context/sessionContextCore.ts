import { createContext, type Context } from 'react';
import type { OrganizationSummary } from '../types/login';
import type { OrganizationAccess } from '../types/access';
import type { UserSession } from '../services/userSessionStore';

export type SessionStatus = 'loading' | 'authenticated' | 'anonymous';

export interface SessionContextValue {
  status: SessionStatus;
  user: UserSession['user'] | null;
  organizations: OrganizationSummary[] | null;
  selectedOrganization: OrganizationSummary | null;
  access: OrganizationAccess | null;
  accessLoading: boolean;
  accessError: string | null;
  postLoginResolved: boolean;
  completeLogin: (session: UserSession) => Promise<'/dashboard' | '/organisation-picker'>;
  selectOrganization: (org: OrganizationSummary) => Promise<void>;
  switchOrganization: (org: OrganizationSummary) => Promise<string>;
  retryAccess: () => Promise<void>;
  /** Loads the basic-user (organisation-free) menu for onboarding. */
  loadBasicUserAccess: () => Promise<OrganizationAccess | null>;
  staySignedIn: () => void;
  signOut: () => Promise<void>;
}

type SessionContextHotData = {
  sessionContext?: Context<SessionContextValue | null>;
};
const hotData = import.meta.hot?.data as SessionContextHotData | undefined;
export const SessionContext =
  hotData?.sessionContext ?? createContext<SessionContextValue | null>(null);

if (import.meta.hot) {
  import.meta.hot.dispose((data) => {
    (data as SessionContextHotData).sessionContext = SessionContext;
  });
}
