import type { ApiCall } from './bugReportTypes';
import { capBody, redact, redactHeaders, redactUrl } from './redact';
import { markActive } from '../services/sessionActivityService';

const MAX_KEPT = 10;
const calls: ApiCall[] = [];
let seq = 0;
let ignore = /bug-reports/;
let installed = false;
let onFailure: ((call: ApiCall) => void) | undefined;

type NewCall = Omit<ApiCall, 'id' | 'at' | 'failed'> & {
  at?: string;
  failed?: boolean;
};

/** Record one API call (use from axios interceptors / API clients; fetch is recorded automatically). */
export function recordApiCall(c: NewCall): ApiCall {
  // API traffic counts as session activity: a background refresh or
  // polling request keeps the idle timer from logging an active user out.
  markActive();
  const recorded: ApiCall = {
    ...c,
    id: `call-${++seq}`,
    at: c.at ?? new Date().toISOString(),
    failed:
      c.failed ??
      (c.response.status < 200 || c.response.status >= 300),
    request: {
      ...c.request,
      url: redactUrl(c.request.url),
      headers: c.request.headers && redactHeaders(c.request.headers),
      body: capBody(redact(c.request.body)),
    },
    response: {
      ...c.response,
      headers: c.response.headers && redactHeaders(c.response.headers),
      body: capBody(redact(c.response.body)),
    },
  };
  calls.push(recorded);
  if (calls.length > MAX_KEPT) calls.shift();
  return recorded;
}

export const getApiTrace = (n = 5): ApiCall[] => calls.slice(-n);
export const clearApiTrace = (): void => {
  calls.length = 0;
};

const parse = (text: string | undefined): unknown => {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** Patches window.fetch once so JSON requests/responses are recorded automatically. */
export function installFetchRecorder(opts: {
  ignore?: RegExp;
  onFailure?: (call: ApiCall) => void;
} = {}): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  if (opts.ignore) ignore = opts.ignore;
  onFailure = opts.onFailure;
  const original = window.fetch.bind(window);

  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if ((init as (RequestInit & { __skipApiRecorder?: boolean }) | undefined)?.__skipApiRecorder)
      return original(input, init);
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    if (ignore.test(url)) return original(input, init);
    const method = (
      init?.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    const reqHeaders = Object.fromEntries(
      new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined)
      ).entries()
    );
    const reqBody =
      typeof init?.body === 'string'
        ? (parse(init.body) ?? init.body)
        : undefined;
    const started = performance.now();
    try {
      const res = await original(input, init);
      const clone = res.clone();
      const durationMs = Math.round(performance.now() - started);
      void (async () => {
        const isJson = (clone.headers.get('content-type') ?? '').includes(
          'json'
        );
        const small =
          Number(clone.headers.get('content-length') ?? 0) < 200_000;
        const body =
          isJson && small
            ? parse(await clone.text().catch(() => ''))
            : undefined;
        const recorded = recordApiCall({
          durationMs,
          correlationId:
            clone.headers.get('x-request-id') ??
            clone.headers.get('x-correlation-id') ??
            undefined,
          request: { method, url, headers: reqHeaders, body: reqBody },
          response: {
            status: clone.status,
            statusText: clone.statusText,
            headers: {
              'content-type': clone.headers.get('content-type') ?? '',
            },
            body,
          },
        });
        if (clone.status < 200 || clone.status >= 300) {
          try {
            onFailure?.(recorded);
          } catch {
            // Telemetry must not change the original fetch result.
          }
        }
      })();
      return res;
    } catch (err) {
      const recorded = recordApiCall({
        durationMs: Math.round(performance.now() - started),
        request: { method, url, headers: reqHeaders, body: reqBody },
        response: {
          status: 0,
          statusText: 'Network error',
          body: { message: err instanceof Error ? err.message : String(err) },
        },
      });
      try {
        onFailure?.(recorded);
      } catch {
        // Telemetry must not replace the original network error.
      }
      throw err;
    }
  }) as typeof window.fetch;
}
