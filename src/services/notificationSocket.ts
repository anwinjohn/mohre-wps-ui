import type { InAppNotificationEvent } from '../types/inAppNotifications';

type Listener = (event: InAppNotificationEvent) => void;

const listeners = new Set<Listener>();
let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (channel) return channel;
  try {
    channel = new BroadcastChannel('wps_connect_notifications');
  } catch {
    channel = null;
  }
  return channel;
}

export function onMockNotification(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emitMockNotification(event: InAppNotificationEvent): void {
  listeners.forEach((listener) => {
    try {
      listener(event);
    } catch {
      /* one bad listener must not break the rest */
    }
  });
}

/** Relays an event to the other browser tabs of the same origin. */
export function broadcastCrossTabEvent(event: InAppNotificationEvent): void {
  const ch = getChannel();
  if (!ch) return;
  try {
    ch.postMessage(event);
  } catch {
    /* ignore */
  }
}

const inbound = getChannel();
if (inbound) {
  inbound.onmessage = (message) => {
    const event = message.data as InAppNotificationEvent | null;
    if (event && event.type === 'notification.created') emitMockNotification(event);
  };
}
