import type { AppNotification } from '../types/notifications';

const ago = (minutes: number): string =>
  new Date(Date.now() - minutes * 60_000).toISOString();

export const MOCK_NOTIFICATIONS: AppNotification[] = [
  {
    id: 'n1',
    title: 'WPS compliance check completed',
    message: 'Your establishment passed the latest WPS verification.',
    createdAt: ago(12),
    read: false,
    tone: 'success',
  },
  {
    id: 'n2',
    title: 'Salary file awaiting approval',
    message: 'The December salary file needs review before submission.',
    createdAt: ago(95),
    read: false,
    tone: 'warning',
  },
  {
    id: 'n3',
    title: 'MOHRE service update',
    message: 'New guidelines were published for wage verification.',
    createdAt: ago(60 * 26),
    read: false,
    tone: 'info',
  },
  {
    id: 'n4',
    title: 'Payroll processed successfully',
    message: 'November payroll was processed for all employees.',
    createdAt: ago(60 * 24 * 12),
    read: true,
    tone: 'success',
  },
  {
    id: 'n5',
    title: 'New team member added',
    message: 'An administrator was added to your organisation.',
    createdAt: ago(60 * 24 * 20),
    read: true,
    tone: 'info',
  },
];
