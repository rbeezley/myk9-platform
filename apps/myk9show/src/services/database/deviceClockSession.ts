/**
 * MYK9-3635: a device whose clock runs far ahead must not loop on sign-in refresh.
 *
 * Auth stamps a session's `expires_at` from the SERVER's clock, and auth-js compares it with
 * `Date.now()`. On a device set about a token lifetime ahead, every fresh token therefore looks
 * expired: each request refreshes again, roles reload each time, and pages never finish loading.
 *
 * For a token this page watched arrive, how long it has left follows from how long ago that was,
 * whatever the clock says. So it is worked out on every read and NEVER stored: storage keeps
 * Auth's own `expires_at`, and a clock corrected later has nothing stale to undo. A token the
 * page did not see arrive (after a reload) is read as stored, which costs at most one refresh.
 *
 * Expiry here only decides WHEN to refresh; the server still judges every token.
 *
 * Out of scope, unchanged by this module: the offline identity fallback (`authSessionUser.ts`)
 * still reads Auth's stored expiry, so a clock days ahead loses it on an offline reopen
 * (MYK9-3639). Covering that means storing something about the clock, which this avoids.
 */

const AUTH_PATH = '/auth/v1/';
const CHANNEL = 'myk9:auth-token-arrivals';
const REMEMBERED_TOKENS = 5;

interface IssuedToken {
  access_token: string;
  expires_in: number;
  expires_at: number;
}

interface Arrival {
  expiresIn: number;
  serverExpiresAt: number;
  wallMs: number;
  monotonicMs: number;
}

const arrivals = new Map<string, Arrival>();

function isIssuedToken(value: unknown): value is IssuedToken {
  if (typeof value !== 'object' || value === null) return false;
  const { access_token, expires_in, expires_at } = value as Record<string, unknown>;
  return (
    typeof access_token === 'string' &&
    typeof expires_in === 'number' &&
    typeof expires_at === 'number'
  );
}

function remember(token: IssuedToken, arrivedAt: number): void {
  arrivals.set(token.access_token, {
    expiresIn: token.expires_in,
    serverExpiresAt: token.expires_at,
    wallMs: arrivedAt,
    monotonicMs: performance.now() - Math.max(0, Date.now() - arrivedAt),
  });
  const oldest = arrivals.keys().next().value;
  if (arrivals.size > REMEMBERED_TOKENS && oldest !== undefined) arrivals.delete(oldest);
}

/** Other open tabs share the stored session, so each must learn of a token one of them fetched. */
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL);
channel?.addEventListener('message', event => {
  // A suspended tab gets this late, so the token's age starts when the sender got it.
  const arrivedAt: unknown = event.data?.arrivedAt;
  if (isIssuedToken(event.data) && typeof arrivedAt === 'number') {
    remember(event.data, arrivedAt);
  }
});

const urlOf = (input: RequestInfo | URL): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

/** Notes when each session Auth issues reached this device. The response is left as it was. */
export function withTokenArrivalTracking(transport: typeof fetch): typeof fetch {
  return async (input, init) => {
    const response = await transport(input, init);
    if (!response.ok || !urlOf(input).includes(AUTH_PATH)) return response;
    try {
      const body: unknown = await response.clone().json();
      if (isIssuedToken(body)) {
        const { access_token, expires_in, expires_at } = body;
        const arrivedAt = Date.now();
        remember({ access_token, expires_in, expires_at }, arrivedAt);
        channel?.postMessage({ access_token, expires_in, expires_at, arrivedAt });
      }
    } catch {
      // Not JSON: nothing was issued.
    }
    return response;
  };
}

/** Rewrites `expires_at` in a stored session this page watched arrive; anything else passes. */
function withExpiresAt(raw: string, expiresAt: (arrival: Arrival) => number): string {
  let stored: unknown;
  try {
    stored = JSON.parse(raw);
  } catch {
    return raw;
  }
  if (!isIssuedToken(stored)) return raw;
  const arrival = arrivals.get(stored.access_token);
  return arrival ? JSON.stringify({ ...stored, expires_at: expiresAt(arrival) }) : raw;
}

/**
 * The longer of the two ages: the monotonic clock ignores a corrected device clock, but can
 * stand still while the device sleeps, which the device clock counts.
 */
function onDeviceClock({ expiresIn, wallMs, monotonicMs }: Arrival): number {
  const ageMs = Math.max(Date.now() - wallMs, performance.now() - monotonicMs);
  return Math.round((Date.now() + expiresIn * 1000 - ageMs) / 1000);
}

type AuthStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** localStorage when the browser allows it, otherwise memory (as auth-js itself falls back). */
function backingStore(): AuthStorage {
  try {
    const store = window.localStorage;
    const probe = 'myk9:auth-storage-probe';
    store.setItem(probe, probe);
    store.removeItem(probe);
    return store;
  } catch {
    const memory = new Map<string, string>();
    return {
      getItem: key => memory.get(key) ?? null,
      setItem: (key, value) => void memory.set(key, value),
      removeItem: key => void memory.delete(key),
    };
  }
}

export function deviceClockAuthStorage(): AuthStorage {
  const store = backingStore();
  return {
    getItem: key => {
      const raw = store.getItem(key);
      return raw === null ? null : withExpiresAt(raw, onDeviceClock);
    },
    setItem: (key, value) =>
      store.setItem(
        key,
        withExpiresAt(value, arrival => arrival.serverExpiresAt)
      ),
    removeItem: key => store.removeItem(key),
  };
}
