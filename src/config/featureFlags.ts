/**
 * Reads feature flags from the app config that your sync API stores in
 * localStorage on initial load.
 *
 * ADJUST THESE TWO to match your real config:
 *  - CONFIG_STORAGE_KEY: the localStorage key the sync API writes to.
 *  - FLAGS[...].path: where each flag lives inside that JSON (dot path).
 *
 * Example stored config this reader understands:
 *   { "features": { "emiratesIdChecksum": true } }
 * Values may be real booleans or the strings "true"/"false"/"1"/"0"/"on"/"off".
 */

const CONFIG_STORAGE_KEY = 'appConfig';

interface FlagDef {
  path: string;
  /** Used when the config is missing, unreadable, or the key is absent. */
  fallback: boolean;
}

export const FLAGS = {
  /**
   * Enforce the Emirates ID check digit (Luhn). Defaults to ON so a failed or
   * missing config sync can never silently weaken production validation.
   * Set to false in UAT config when testing with dummy numbers.
   */
  emiratesIdChecksum: { path: 'features.emiratesIdChecksum', fallback: true },
} as const satisfies Record<string, FlagDef>;

export type FlagName = keyof typeof FLAGS;

function toBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'on', 'enabled'].includes(v)) return true;
    if (['false', '0', 'no', 'off', 'disabled'].includes(v)) return false;
  }
  return null;
}

function readConfig(): unknown {
  try {
    const raw = window.localStorage.getItem(CONFIG_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    // Storage blocked or JSON corrupted: fall back to defaults.
    return null;
  }
}

/** Read at call time (not import time) so a config sync is always respected. */
export function isFlagEnabled(name: FlagName): boolean {
  const { path, fallback } = FLAGS[name];
  let node: unknown = readConfig();
  for (const key of path.split('.')) {
    if (
      node &&
      typeof node === 'object' &&
      key in (node as Record<string, unknown>)
    ) {
      node = (node as Record<string, unknown>)[key];
    } else {
      return fallback;
    }
  }
  return toBoolean(node) ?? fallback;
}
