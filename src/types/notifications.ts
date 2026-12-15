export type NotificationTone = 'info' | 'success' | 'warning';

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  /** ISO 8601 timestamp */
  createdAt: string;
  read: boolean;
  tone: NotificationTone;
}
