/**
 * MYK9-3635: a device whose clock runs far ahead must not loop on sign-in refresh.
 *
 * Auth stamps a session's `expires_at` from the SERVER's clock, and auth-js compares it with
 * `Date.now()`. On a device set about a token lifetime ahead, every fresh token therefore looks
 * expired: each request refreshes again, roles reload each time, and pages never finish loading.
 *
 * Only such a session is restamped, as device `now + expires_in`. Every other device keeps
 * Auth's own value. A restamped session remembers when it was stamped, so a clock that is later
 * corrected goes back to Auth's value instead of trusting a time far in the future.
 *
 * Expiry here only decides WHEN to refresh; the server still judges every token.
 */

/** A newly issued token with less than this left on the device clock would refresh nonstop. */
const MIN_FRESH_LIFETIME_SECONDS = 10 * 60;

/** Below auth-js's 90s refresh margin, so ordinary clock syncing is ignored. */
const CLOCK_STEP_TOLERANCE_SECONDS = 60;

const AUTH_PATH = '/auth/v1/';

const nowSeconds = () => Math.round(Date.now() / 1000);

interface SessionExpiry {
  access_token: string;
  expires_in: number;
  expires_at: number;
  /** Set only on a restamped session. */
  server_expires_at?: unknown;
  device_issued_at?: unknown;
}

function hasSessionExpiry(value: unknown): value is SessionExpiry {
  if (typeof value !== 'object' || value === null) return false;
  const { access_token, expires_in, expires_at } = value as Record<string, unknown>;
  return (
    typeof access_token === 'string' &&
    typeof expires_in === 'number' &&
    typeof expires_at === 'number'
  );
}

/**
 * The expiry to believe for a stored session: its `expires_at`, unless it was restamped on a
 * clock that has since gone back, in which case Auth's own value is right again.
 */
export function deviceSessionExpiresAt(stored: {
  expires_at?: unknown;
  server_expires_at?: unknown;
  device_issued_at?: unknown;
}): number {
  const { expires_at, server_expires_at, device_issued_at } = stored;
  if (
    typeof server_expires_at === 'number' &&
    typeof device_issued_at === 'number' &&
    nowSeconds() < device_issued_at - CLOCK_STEP_TOLERANCE_SECONDS
  ) {
    return server_expires_at;
  }
  return typeof expires_at === 'number' ? expires_at : NaN;
}

const urlOf = (input: RequestInfo | URL): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

/** Restamps a session Auth issues that would already count as expired on this device. */
export function withDeviceClockExpiry(transport: typeof fetch): typeof fetch {
  return async (input, init) => {
    const response = await transport(input, init);
    if (!response.ok || !urlOf(input).includes(AUTH_PATH)) return response;

    let body: unknown;
    try {
      body = await response.clone().json();
    } catch {
      return response;
    }
    if (!hasSessionExpiry(body)) return response;
    const now = nowSeconds();
    if (body.expires_at - now >= MIN_FRESH_LIFETIME_SECONDS) return response;

    const restamped = {
      ...body,
      expires_at: now + body.expires_in,
      server_expires_at: body.expires_at,
      device_issued_at: now,
    };
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    return new Response(JSON.stringify(restamped), {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
}

function correctExpiry(raw: string): string {
  let stored: unknown;
  try {
    stored = JSON.parse(raw);
  } catch {
    return raw;
  }
  if (!hasSessionExpiry(stored)) return raw;
  const expiresAt = deviceSessionExpiresAt(stored);
  return expiresAt === stored.expires_at
    ? raw
    : JSON.stringify({ ...stored, expires_at: expiresAt });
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
      return raw === null ? null : correctExpiry(raw);
    },
    setItem: (key, value) => store.setItem(key, value),
    removeItem: key => store.removeItem(key),
  };
}
