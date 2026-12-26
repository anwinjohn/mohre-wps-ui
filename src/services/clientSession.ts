export type ClientSessionFlow = 'onboarding' | 'login';

const STORAGE_PREFIX = 'pc.client-session.';
const memorySessions = new Map<ClientSessionFlow, string>();
let activeFlow: ClientSessionFlow = 'onboarding';

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function getOrCreateClientSessionId(flow: ClientSessionFlow): string {
  const memoryValue = memorySessions.get(flow);
  if (memoryValue) return memoryValue;
  const key = `${STORAGE_PREFIX}${flow}`;
  try {
    const existing = sessionStorage.getItem(key);
    if (existing) {
      memorySessions.set(flow, existing);
      return existing;
    }
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const id = encodeBase64Url(bytes);
    sessionStorage.setItem(key, id);
    memorySessions.set(flow, id);
    return id;
  } catch {
    // If sessionStorage is restricted, still bind calls made during this JS
    // flow with a cryptographically random in-memory identifier.
    const id = encodeBase64Url(crypto.getRandomValues(new Uint8Array(16)));
    memorySessions.set(flow, id);
    return id;
  }
}

export function beginClientSession(flow: ClientSessionFlow): string {
  const key = `${STORAGE_PREFIX}${flow}`;
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Continue with a new in-memory ID when storage access is restricted.
  }
  memorySessions.delete(flow);
  activeFlow = flow;
  return getOrCreateClientSessionId(flow);
}

export function getCurrentClientSessionId(): string {
  return getOrCreateClientSessionId(activeFlow);
}
