/**
 * MYK9-3635: sign-in expiry measured on the device's own clock.
 *
 * Auth stamps a session's `expires_at` from the SERVER's clock, and auth-js compares it with
 * `Date.now()`. On a device set more than a token lifetime ahead, every fresh token therefore
 * looks expired: each request refreshes again, roles reload each time, and pages never finish
 * loading. `expires_in` is a duration, so `now + expires_in` is right on any clock.
 *
 * Expiry here only decides WHEN to refresh; the server still judges every token.
 */

/** Below auth-js's 90s refresh margin, so a tolerated clock step cannot outlive the token. */
const CLOCK_STEP_TOLERANCE_SECONDS = 60;

const AUTH_PATH = '/auth/v1/';

const nowSeconds = () => Math.round(Date.now() / 1000);

interface SessionExpiry {
  access_token: string;
  expires_in: number;
  expires_at: number;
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

const urlOf = (input: RequestInfo | URL): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

/** Restamps every session Auth issues with an expiry on this device's clock. */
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

    const headers = new Headers(response.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    return new Response(JSON.stringify({ ...body, expires_at: nowSeconds() + body.expires_in }), {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
}

/**
 * A saved expiry further away than the token's whole lifetime means the device clock went back
 * since it was stamped (a fast clock corrected itself). Left alone, auth-js would not refresh
 * until the old clock time, long after the server stopped accepting the token.
 */
function expireIfClockWentBack(raw: string): string {
  let stored: unknown;
  try {
    stored = JSON.parse(raw);
  } catch {
    return raw;
  }
  if (!hasSessionExpiry(stored)) return raw;
  const now = nowSeconds();
  if (stored.expires_at - now <= stored.expires_in + CLOCK_STEP_TOLERANCE_SECONDS) return raw;
  return JSON.stringify({ ...stored, expires_at: now });
}

/** localStorage when the browser allows it; undefined leaves auth-js on its in-memory fallback. */
export function deviceClockAuthStorage() {
  let store: Storage;
  try {
    store = window.localStorage;
    const probe = 'myk9:auth-storage-probe';
    store.setItem(probe, probe);
    store.removeItem(probe);
  } catch {
    return undefined;
  }
  return {
    getItem: (key: string) => {
      const raw = store.getItem(key);
      return raw === null ? null : expireIfClockWentBack(raw);
    },
    setItem: (key: string, value: string) => store.setItem(key, value),
    removeItem: (key: string) => store.removeItem(key),
  };
}
