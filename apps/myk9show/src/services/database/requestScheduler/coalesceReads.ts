/**
 * MYK9-3224: one network request for identical in-flight reads.
 *
 * Only GET and HEAD with a string URL are shared, keyed by URL, the headers that decide the
 * answer (Authorization, Accept-Profile, Range, Prefer, Accept) and the method; so two users or
 * two schemas never share. The shared request runs on its own AbortController: each caller
 * waits on its own signal, and the request is cancelled only when every caller has gone.
 * Every caller gets its own `response.clone()`, so a body is never read twice.
 */
type Fetch = typeof fetch;

// The priority tag is part of the key, so a screen read never joins a queued background copy.
const KEY_HEADERS = [
  'authorization',
  'accept-profile',
  'content-profile',
  'range',
  'prefer',
  'accept',
  'apikey',
  'x-myk9-priority',
];

interface Shared {
  response: Promise<Response>;
  waiters: number;
  settled: boolean;
  controller: AbortController;
}

export function keyOf(input: RequestInfo | URL, init?: RequestInit): string | null {
  if (typeof input !== 'string' && !(input instanceof URL)) return null;
  const method = (init?.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return null;
  const headers = new Headers(init?.headers);
  const parts = KEY_HEADERS.map(h => `${h}=${headers.get(h) ?? ''}`);
  return `${method} ${String(input)} ${parts.join('|')}`;
}

export function createCoalescingFetch(baseFetch: Fetch): Fetch {
  const inFlight = new Map<string, Shared>();
  return async (input, init) => {
    const key = keyOf(input, init);
    if (key === null) return baseFetch(input, init);
    const callerSignal = init?.signal ?? undefined;
    if (callerSignal?.aborted) return baseFetch(input, init);

    let shared = inFlight.get(key);
    if (!shared) {
      const controller = new AbortController();
      const response = baseFetch(input, { ...init, signal: controller.signal });
      const created: Shared = { response, waiters: 0, settled: false, controller };
      shared = created;
      inFlight.set(key, created);
      const forget = () => {
        created.settled = true;
        if (inFlight.get(key) === created) inFlight.delete(key);
      };
      response.then(forget, forget);
    }
    const entry = shared;
    entry.waiters++;
    let onAbort: (() => void) | undefined;
    const cancelled = new Promise<never>((_, reject) => {
      onAbort = () => reject(callerSignal?.reason);
      callerSignal?.addEventListener('abort', onAbort, { once: true });
    });
    try {
      const res = await Promise.race([entry.response, cancelled]);
      return res.clone();
    } finally {
      if (onAbort) callerSignal?.removeEventListener('abort', onAbort);
      // The last caller to leave an UNFINISHED request cancels it. A settled one is left alone:
      // aborting it would cut off the bodies the callers' clones are still reading.
      if (--entry.waiters === 0 && !entry.settled) {
        if (inFlight.get(key) === entry) inFlight.delete(key);
        entry.controller.abort();
      }
    }
  };
}
