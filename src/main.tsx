import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './App.css';
import { NotificationHost, BugReportHost, LoaderHost } from './services';
import { PermissionGuardHost } from './components/permission/PermissionGuardHost';
import { BugReportLauncher } from './components/bug-report/BugReportLauncher.tsx';
import { lockDownConsole } from '../src/services/disableConsole.ts';

if (import.meta.env.PROD) {
  lockDownConsole();
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <BugReportHost hotkey="mod+shift+b" />
    <BugReportLauncher bottom={76} />
    <NotificationHost />
    <PermissionGuardHost />
    <LoaderHost />
  </StrictMode>
);
