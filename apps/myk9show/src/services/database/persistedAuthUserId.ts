/**
 * The signed-in account's id, read from supabase-js's persisted session
 * (MYK9-1133), for replica account stamps and the local queue owner (MYK9-3602).
 *
 * `supabase.auth.getSession()` errors when the access token has expired and the
 * network is gone (jwt_expiry is 3600), which is most of a show day for a
 * device that went offline after sign-in. The stamp check asks WHO is signed
 * in, not whether they may do anything, so it falls back to the id in the
 * stored session. Never use this for authorization, uploads or RLS: the token
 * in that session may be long expired.
 *
 * supabase-js stores the whole session as JSON under its storageKey, the
 * default of which is `sb-<first hostname label of the project URL>-auth-token`:
 * `{ access_token, refresh_token, expires_at, token_type, user: { id, ... } }`
 * (older builds wrapped it as `{ currentSession: { ... } }`). Sign-out removes
 * the key and the next sign-in overwrites it, so a previous account's id is
 * not reused.
 */

import { ringsideClaimKey } from './ringsideClaimKey';

type ReadableStorage = Pick<Storage, 'getItem'>;

/** The key supabase-js uses when `auth.storageKey` is not set (as in supabaseClient.ts). */
export function deriveDefaultAuthStorageKey(supabaseUrl: string): string {
  return `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
}

function userIdOf(stored: unknown): string | null {
  if (typeof stored !== 'object' || stored === null) return null;
  const record = stored as { user?: { id?: unknown }; currentSession?: unknown };
  const id = record.user?.id ?? userIdOf(record.currentSession);
  return typeof id === 'string' && id.trim().length > 0 ? id : null;
}

// Call inside a `try`: a browser that blocks storage throws on the property itself (MYK9-3109).
function browserStorage(): ReadableStorage | undefined {
  return typeof window === 'undefined' ? undefined : window.localStorage;
}

/** The persisted session's user id, or null when there is none to read. */
export function readPersistedAuthUserId(
  storage?: ReadableStorage,
  storageKey?: string
): string | null {
  try {
    const key = storageKey ?? deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || '');
    const raw = (storage ?? browserStorage())?.getItem(key);
    return raw ? userIdOf(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/**
 * The persisted session's access token, however long expired. For telling WHICH sign-in is
 * stored when auth-js cannot say (MYK9-3836), never for a request or for authorization.
 */
export function readPersistedAccessToken(
  storage?: ReadableStorage,
  storageKey?: string
): string | undefined {
  try {
    const key = storageKey ?? deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || '');
    const raw = (storage ?? browserStorage())?.getItem(key);
    const token = raw ? (JSON.parse(raw) as { access_token?: unknown }).access_token : undefined;
    return typeof token === 'string' ? token : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether the persisted session is for `authUserId` AND that user is anonymous
 * (a passcode session), for the queue's anonymous-owner stamp (MYK9-1205). False
 * on any doubt: an unreadable store, another account's session, a missing flag.
 */
export function readPersistedAuthIsAnonymous(
  authUserId: string,
  storage?: ReadableStorage,
  storageKey?: string
): boolean {
  try {
    const key = storageKey ?? deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || '');
    const raw = (storage ?? browserStorage())?.getItem(key);
    if (!raw) return false;
    const parsed: unknown = JSON.parse(raw);
    const user =
      (parsed as { user?: unknown; currentSession?: { user?: unknown } } | null)?.user ??
      (parsed as { currentSession?: { user?: unknown } } | null)?.currentSession?.user;
    const { id, is_anonymous: isAnonymous } = (user ?? {}) as {
      id?: unknown;
      is_anonymous?: unknown;
    };
    return id === authUserId && isAnonymous === true;
  } catch {
    return false;
  }
}

/** The passcode claim of the persisted session for `authUserId`, or undefined on any doubt. */
export function readPersistedAuthRingsideClaim(
  authUserId: string,
  storage?: ReadableStorage,
  storageKey?: string
): string | undefined {
  try {
    const key = storageKey ?? deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || '');
    const raw = (storage ?? browserStorage())?.getItem(key);
    if (!raw) return undefined;
    const parsed: unknown = JSON.parse(raw);
    const user =
      (parsed as { user?: unknown; currentSession?: { user?: unknown } } | null)?.user ??
      (parsed as { currentSession?: { user?: unknown } } | null)?.currentSession?.user;
    const { id, app_metadata: appMetadata } = (user ?? {}) as {
      id?: unknown;
      app_metadata?: unknown;
    };
    return id === authUserId ? ringsideClaimKey(appMetadata) : undefined;
  } catch {
    return undefined;
  }
}
