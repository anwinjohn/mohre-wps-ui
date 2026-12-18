import { IN_APP_NOTIFICATION_ENDPOINTS } from './inAppNotificationEndpoints';
import { apiClient } from './apiClient';
import {
  broadcastCrossTabEvent,
  emitMockNotification,
} from './notificationSocket';
import type {
  InAppNotification,
  InAppNotificationCategory,
  InAppNotificationEvent,
  UnreadCountSnapshot,
} from '../types/inAppNotifications';

/* In-app notification centre. Tries the real REST endpoints first and
   falls back to a localStorage-backed store per (org, user) when the
   backend isn't running. New records are pushed through the socket
   service (mock channel in fallback mode), so the bell panel updates
   live either way. */

const STORE_KEY = 'wps_connect_in_app_notifications_v1';
const MAX_STORED = 300;

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const genId = (p: string) =>
  `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

function readAll(): InAppNotification[] {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? (parsed as InAppNotification[]) : [];
  } catch {
    return [];
  }
}

function writeAll(list: InAppNotification[]) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(0, MAX_STORED)));
  } catch {
    /* ignore */
  }
}

function nextSeq(list: InAppNotification[]): number {
  return list.reduce((max, n) => Math.max(max, n.seq), 0) + 1;
}

/* ---------- Seed: a realistic pending backlog on first run ---------- */

function minutesAgo(mins: number): string {
  return new Date(Date.now() - mins * 60_000).toISOString();
}

function seedNotifications(
  organisationId: string,
  userId: string
): InAppNotification[] {
  const mk = (
    seq: number,
    category: InAppNotificationCategory,
    priority: InAppNotification['priority'],
    title: string,
    body: string,
    mins: number,
    read: boolean,
    actionPage?: string,
    actionParams?: Record<string, string>
  ): InAppNotification => ({
    id: genId('ntf'),
    organisationId,
    userId,
    category,
    priority,
    title,
    body,
    createdAt: minutesAgo(mins),
    readAt: read ? minutesAgo(mins - 1) : null,
    actionPage,
    actionParams,
    seq,
  });

  return [
    mk(
      1,
      'response',
      'high',
      'Response threshold reached',
      'Post-Purchase Satisfaction crossed 500 responses — 78% completion rate.',
      4,
      false,
      'analytics',
      { id: 'srv_001' }
    ),
    mk(
      2,
      'alert',
      'critical',
      'Dispatch failures detected',
      '3 SMS reminders failed for Appointment Experience — invalid recipient numbers.',
      22,
      false,
      'notifications'
    ),
    mk(
      3,
      'event',
      'normal',
      'Event binding paused',
      'Ticket Resolved binding stopped after 3,421 events. Re-enable it from the Event Engine.',
      95,
      false,
      'events'
    ),
    mk(
      4,
      'team',
      'normal',
      'New team member joined',
      'Lisa Park accepted her invitation and joined the Marketing department.',
      260,
      false,
      'users-access'
    ),
    mk(
      5,
      'response',
      'normal',
      'Daily digest ready',
      'Yesterday: 412 responses across 6 active surveys. NPS moved up 2 points.',
      400,
      true,
      'analytics'
    ),
    mk(
      6,
      'system',
      'normal',
      'Scheduled maintenance',
      'Pulse maintenance completed. Survey links were unavailable for 4 minutes.',
      1_500,
      true
    ),
  ];
}

function ensureSeed(
  organisationId: string,
  userId: string
): InAppNotification[] {
  const all = readAll();
  const hasForUser = all.some(
    (n) => n.organisationId === organisationId && n.userId === userId
  );
  if (hasForUser) return all;
  const seeded = [...seedNotifications(organisationId, userId), ...all];
  writeAll(seeded);
  return seeded;
}

/* ---------- Live-first helper ---------- */

async function tryLive<T>(
  fn: () => Promise<T>,
  fallback: () => T | Promise<T>
): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback();
  }
}

/* ---------- Public service ---------- */

export const inAppNotificationApi = {
  /** Pending = unread first (newest first), then read, capped for the panel. */
  async listPending(
    organisationId: string,
    userId: string
  ): Promise<InAppNotification[]> {
    return tryLive(
      async () =>
        (
          await apiClient.get<InAppNotification[]>(
            IN_APP_NOTIFICATION_ENDPOINTS.pending,
            {
              query: { organisationId, userId },
            }
          )
        ).data,
      async () => {
        await delay(200);
        const all = ensureSeed(organisationId, userId);
        return all
          .filter(
            (n) => n.organisationId === organisationId && n.userId === userId
          )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 50);
      }
    );
  },

  async getUnreadCount(
    organisationId: string,
    userId: string
  ): Promise<UnreadCountSnapshot> {
    return tryLive(
      async () =>
        (
          await apiClient.get<UnreadCountSnapshot>(
            IN_APP_NOTIFICATION_ENDPOINTS.unreadCount,
            {
              query: { organisationId, userId },
            }
          )
        ).data,
      async () => {
        const all = ensureSeed(organisationId, userId);
        return {
          unread: all.filter(
            (n) =>
              n.organisationId === organisationId &&
              n.userId === userId &&
              n.readAt === null
          ).length,
          serverTime: new Date().toISOString(),
        };
      }
    );
  },

  async markRead(
    organisationId: string,
    userId: string,
    ids: string[]
  ): Promise<void> {
    if (ids.length === 0) return;
    return tryLive(
      async () => {
        await apiClient.post(IN_APP_NOTIFICATION_ENDPOINTS.markRead, {
          organisationId,
          userId,
          ids,
        });
      },
      async () => {
        const now = new Date().toISOString();
        writeAll(
          readAll().map((n) =>
            ids.includes(n.id) &&
            n.organisationId === organisationId &&
            n.userId === userId
              ? { ...n, readAt: n.readAt || now }
              : n
          )
        );
      }
    );
  },

  async markAllRead(organisationId: string, userId: string): Promise<void> {
    return tryLive(
      async () => {
        await apiClient.post(IN_APP_NOTIFICATION_ENDPOINTS.markAllRead, {
          organisationId,
          userId,
        });
      },
      async () => {
        const now = new Date().toISOString();
        writeAll(
          readAll().map((n) =>
            n.organisationId === organisationId &&
            n.userId === userId &&
            n.readAt === null
              ? { ...n, readAt: now }
              : n
          )
        );
      }
    );
  },

  /**
   * Creates a notification and pushes it through the socket channel.
   * Used by the dispatch service when it sends to internal recipients,
   * and by admin actions that notify the team. In mock mode the event
   * also reaches other browser tabs.
   */
  async push(input: {
    organisationId: string;
    userId: string;
    category: InAppNotificationCategory;
    priority?: InAppNotification['priority'];
    title: string;
    body: string;
    actionPage?: string;
    actionParams?: Record<string, string>;
  }): Promise<InAppNotification> {
    return tryLive(
      async () =>
        (
          await apiClient.post<InAppNotification>(
            IN_APP_NOTIFICATION_ENDPOINTS.feed,
            input
          )
        ).data,
      async () => {
        await delay(150);
        const all = readAll();
        const notification: InAppNotification = {
          id: genId('ntf'),
          organisationId: input.organisationId,
          userId: input.userId,
          category: input.category,
          priority: input.priority || 'normal',
          title: input.title,
          body: input.body,
          createdAt: new Date().toISOString(),
          readAt: null,
          actionPage: input.actionPage,
          actionParams: input.actionParams,
          seq: nextSeq(all),
        };
        writeAll([notification, ...all]);
        this.emit(notification);
        return notification;
      }
    );
  },

  /** Emits the socket event for a freshly created notification. */
  emit(notification: InAppNotification): void {
    const event: InAppNotificationEvent = {
      type: 'notification.created',
      notification,
    };
    emitMockNotification(event);
    broadcastCrossTabEvent(event);
  },
};
