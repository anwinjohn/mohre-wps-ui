export const dateTime = (iso: string, timeZone?: string) =>
  new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone,
  }).format(new Date(iso));

export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} day${d > 1 ? 's' : ''} ago`;
}

/** "Chrome 158 · macOS" from a user-agent string (best effort). */
export function parseBrowser(ua: string): string {
  const b = /Edg\/(\d+)/.exec(ua)
    ? ['Edge', /Edg\/(\d+)/.exec(ua)![1]]
    : /Firefox\/(\d+)/.exec(ua)
      ? ['Firefox', /Firefox\/(\d+)/.exec(ua)![1]]
      : /(?:Chrome|CriOS)\/(\d+)/.exec(ua)
        ? ['Chrome', /(?:Chrome|CriOS)\/(\d+)/.exec(ua)![1]]
        : /Version\/(\d+).*Safari/.exec(ua)
          ? ['Safari', /Version\/(\d+)/.exec(ua)![1]]
          : ['Unknown browser', ''];
  const os = /Windows NT/.test(ua)
    ? 'Windows'
    : /iPhone|iPad/.test(ua)
      ? 'iOS'
      : /Android/.test(ua)
        ? 'Android'
        : /Mac OS X/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'Unknown OS';
  return `${b[0]}${b[1] ? ` ${b[1]}` : ''} · ${os}`;
}

export const assetSrc = (a: {
  url?: string;
  base64?: string;
  mimeType: string;
}) => a.url ?? `data:${a.mimeType};base64,${a.base64 ?? ''}`;
export const assetBytes = (a: { base64?: string }) =>
  Math.round(((a.base64?.length ?? 0) * 3) / 4);
export const fmtBytes = (n: number) =>
  n < 1024
    ? `${n} B`
    : n < 1048576
      ? `${Math.round(n / 1024)} KB`
      : `${(n / 1048576).toFixed(1)} MB`;

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
export function download(
  name: string,
  text: string,
  type = 'application/json'
) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), {
    href: url,
    download: name,
  });
  a.click();
  URL.revokeObjectURL(url);
}
