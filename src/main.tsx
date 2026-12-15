import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './App.css';
import { NotificationHost, BugReportHost } from './services';
import { BugReportLauncher } from './components/bug-report/BugReportLauncher.tsx';

const AdminApp = lazy(() => import('./admin/AdminApp'));
const isAdmin = window.location.pathname.startsWith('/admin');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <NotificationHost />
    <BugReportHost hotkey="mod+shift+b" />
    <BugReportLauncher bottom={76} />
  </StrictMode>
);
