/**
 * Client-side masking applied BEFORE anything is stored or sent.
 * This is a first line of defence: the server must redact again.
 */
export const redaction = {
  keys: /(pass(word)?|pwd|token|secret|authorization|auth|cookie|api[-_]?key|private[-_]?key|credential|signature|nonce|captcha|csrf|session|jwt|bearer|otp|one[-_]?time[-_]?code|e-?mail|pin|cvv|cvc|card|iban|account.?(no|number)|emirates.?id|passport|ssn|server_ecdh_public_key|algorithm)/i,
  maxString: 2000,
  maxItems: 50,
  maxBytes: 20000,
};
export const MASK = '***REDACTED***';

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[max depth]';
  if (Array.isArray(value)) {
    const head = value
      .slice(0, redaction.maxItems)
      .map((v) => redact(v, depth + 1));
    return value.length > redaction.maxItems
      ? [...head, `[+${value.length - redaction.maxItems} more items]`]
      : head;
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        redaction.keys.test(k) ? MASK : redact(v, depth + 1),
      ])
    );
  }
  if (typeof value === 'string' && value.length > redaction.maxString)
    return `${value.slice(0, redaction.maxString)}…[+${value.length - redaction.maxString} chars]`;
  return value;
}

export function redactHeaders(
  headers: Record<string, string>
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [
      k,
      redaction.keys.test(k) ? MASK : v,
    ])
  );
}

/** Keeps stored bodies small. */
export function capBody(value: unknown): unknown {
  if (value === undefined) return undefined;
  const text = JSON.stringify(value);
  return text && text.length > redaction.maxBytes
    ? { '[truncated]': `${text.length} bytes`, preview: text.slice(0, 2000) }
    : value;
}

export function redactUrl(url: string): string {
  return url.replace(/([?&])([^=&#]+)=([^&#]*)/g, (part, separator, key) => {
    let decodedKey = key;
    try {
      decodedKey = decodeURIComponent(key.replace(/\+/g, ' '));
    } catch {
      // Use the original key if it contains invalid percent encoding.
    }
    return decodedKey.toLowerCase() === 'key' || redaction.keys.test(decodedKey)
      ? `${separator}${key}=${encodeURIComponent(MASK)}`
      : part;
  });
}
