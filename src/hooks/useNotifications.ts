import { useCallback, useMemo, useState } from 'react';
import type { AppNotification } from '../types/notifications';

export interface UseNotifications {
  notifications: AppNotification[];
  unreadCount: number;
  markRead: (id: string) => void;
  markAllRead: () => void;
}

export function useNotifications(initial: AppNotification[]): UseNotifications {
  const [notifications, setNotifications] =
    useState<AppNotification[]>(initial);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const markRead = useCallback((id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id && !n.read ? { ...n, read: true } : n))
    );
  }, []);

  const markAllRead = useCallback(() => {
    setNotifications((prev) =>
      prev.every((n) => n.read) ? prev : prev.map((n) => ({ ...n, read: true }))
    );
  }, []);

  return { notifications, unreadCount, markRead, markAllRead };
}
