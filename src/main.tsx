import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './App.css';
import { NotificationHost, BugReportHost, LoaderHost } from './services';
import { PermissionGuardHost } from './components/permission/PermissionGuardHost';
import { SessionTimeoutWarning } from './components/session/SessionTimeoutWarning';
import { BugReportLauncher } from './components/bug-report/BugReportLauncher.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <BugReportHost hotkey="mod+shift+b" />
    <BugReportLauncher bottom={76} />
    <NotificationHost />
    <SessionTimeoutWarning />
    <PermissionGuardHost />
    <LoaderHost />
  </StrictMode>
);
