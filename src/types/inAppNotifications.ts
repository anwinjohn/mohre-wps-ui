export type InAppNotificationCategory =
  | 'response'
  | 'alert'
  | 'event'
  | 'team'
  | 'system';

export interface InAppNotification {
  id: string;
  organisationId: string;
  userId: string;
  category: InAppNotificationCategory;
  priority: 'normal' | 'high' | 'critical';
  title: string;
  body: string;
  createdAt: string;
  readAt: string | null;
  actionPage?: string;
  actionParams?: Record<string, string>;
  seq: number;
}

export interface UnreadCountSnapshot {
  unread: number;
  serverTime: string;
}

export interface InAppNotificationEvent {
  type: 'notification.created';
  notification: InAppNotification;
}
