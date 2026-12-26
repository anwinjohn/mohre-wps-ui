import { useContext } from 'react';
import { SessionContext } from './sessionContextCore';
import type { SessionContextValue } from './sessionContextCore';

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);
  if (!context) throw new Error('useSession must be used within SessionProvider');
  return context;
}
