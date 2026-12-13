import { useState } from 'react';
import LoginPage from './pages/Login';
import Dashboard from './pages/Dashboard';
import { mockSignIn } from './data/data';
import type { Session } from './types/session';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);

  if (session) {
    return <Dashboard session={session} onSignOut={() => setSession(null)} />;
  }

  return (
    <LoginPage onLogin={async (email) => setSession(await mockSignIn(email))} />
  );
}
