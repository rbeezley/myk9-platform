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
  everShared: boolean;
  controller: AbortController;
}

export function keyOf(input: RequestInfo | URL, init?: RequestInit): string | null {
  if (typeof input !== 'string' && !(input instanceof URL)) return null;
  // Only PostgREST reads are shared; auth, storage and functions requests never are.
  if (!new URL(String(input), 'http://localhost').pathname.startsWith('/rest/v1/')) return null;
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
      const created: Shared = {
        response,
        waiters: 0,
        everShared: false,
        controller,
      };
      shared = created;
      inFlight.set(key, created);
      const forget = () => {
        if (inFlight.get(key) === created) inFlight.delete(key);
      };
      response.then(forget, forget);
    }
    const entry = shared;
    // A request that was ever joined hands every caller a clone, even if others have since left:
    // counting waiters at settle time races with an abort in the same microtask turn.
    if (entry.waiters > 0) entry.everShared = true;
    entry.waiters++;
    // Leaving is idempotent and synchronous, so a refetch started in the same turn as an abort
    // can never join the request this caller just cancelled.
    let left = false;
    const onAbort = (): void => {
      leave();
      reject(callerSignal?.reason);
    };
    let reject: (reason: unknown) => void = () => undefined;
    const leave = (): void => {
      if (left) return;
      left = true;
      callerSignal?.removeEventListener('abort', onAbort);
      if (--entry.waiters === 0) {
        // The last caller to leave cancels the request. Callers stay waiters until their body is
        // done, so nobody is still reading it; aborting a finished one is harmless.
        if (inFlight.get(key) === entry) inFlight.delete(key);
        entry.controller.abort();
      }
    };
    const cancelled = new Promise<never>((_, rejectCancelled) => {
      reject = rejectCancelled;
      callerSignal?.addEventListener('abort', onAbort, { once: true });
    });
    let res: Response;
    try {
      res = await Promise.race([entry.response, cancelled]);
    } catch (error) {
      leave();
      throw error;
    }
    // A request that was ever joined hands every caller a clone, even if others have since left.
    const mine = entry.everShared ? res.clone() : res;
    if (!mine.body) {
      leave();
      return mine;
    }
    // The caller stays a waiter until its body is read, cancelled or aborted, so an abort while
    // the body streams still reaches the deadline fetch below (the last waiter aborts it).
    const reader = mine.body.getReader();
    const tail = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) {
            leave();
            controller.close();
          } else {
            controller.enqueue(value);
          }
        } catch (error) {
          leave();
          controller.error(error);
        }
      },
      cancel(reason) {
        leave();
        return reader.cancel(reason);
      },
    });
    return new Response(tail, {
      status: mine.status,
      statusText: mine.statusText,
      headers: mine.headers,
    });
  };
}
