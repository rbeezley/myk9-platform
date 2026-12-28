/**
 * Device-local persistence for the RBAC permissions response (MYK9-200).
 *
 * "Offline-first" must cover permissions, not just domain data: on a cold
 * boot with no connectivity the session survives (Supabase keeps it in
 * localStorage) but roles cannot be fetched, so every gated route denied a
 * fully-authenticated user. This cache lets the cold-boot path hydrate the
 * last known roles instead of settling at zero.
 *
 * The cache is advisory — it only decides what UI to render. RLS still
 * enforces every read and write server-side, so a stale cached role cannot
 * grant data access the user does not actually have.
 */
import type { UserPermissionsResponse } from '@/types/rbac-types';
import { OFFLINE_SESSION_CACHE_TTL_MS } from './offlineSessionCacheTtl';

/** Entries older than this are ignored — a show weekend plus travel margin. */
export const RBAC_CACHE_TTL_MS = OFFLINE_SESSION_CACHE_TTL_MS;

/** Clock skew tolerated before a future-dated entry is treated as corrupt. */
const FUTURE_SKEW_MS = 5 * 60 * 1000;

const KEY_PREFIX = 'myk9show:rbac-cache:';

export interface RbacCacheEntry {
  cachedAt: string;
  data: UserPermissionsResponse;
}

function cacheKey(userId: string): string {
  return `${KEY_PREFIX}${userId}`;
}

/** Returns the saved entry's `cachedAt`, or null when the write failed. */
export function saveRbacPermissionsCache(
  userId: string,
  data: UserPermissionsResponse
): string | null {
  try {
    const entry: RbacCacheEntry = { cachedAt: new Date().toISOString(), data };
    window.localStorage.setItem(cacheKey(userId), JSON.stringify(entry));
    return entry.cachedAt;
  } catch {
    // Quota or privacy-mode failure — the cache is best-effort; never let
    // persistence break the live permissions path.
    return null;
  }
}

export function loadRbacPermissionsCache(userId: string): RbacCacheEntry | null {
  try {
    const raw = window.localStorage.getItem(cacheKey(userId));
    if (!raw) return null;

    const entry = JSON.parse(raw) as Partial<RbacCacheEntry>;
    const cachedAtMs = Date.parse(entry.cachedAt ?? '');
    const data = entry.data;
    // Element-level checks matter: `roles: [null]` parses fine but throws in
    // mapRbacRoles' destructuring during hydration, which would send a cold
    // boot to the error boundary instead of just discarding the cache.
    const isObjectArray = (value: unknown): boolean =>
      Array.isArray(value) && value.every(item => typeof item === 'object' && item !== null);
    if (
      Number.isNaN(cachedAtMs) ||
      cachedAtMs > Date.now() + FUTURE_SKEW_MS ||
      !data ||
      !isObjectArray(data.roles) ||
      !isObjectArray(data.permissions) ||
      !Array.isArray(data.effectivePermissions) ||
      !isObjectArray(data.effectivePermissionScopes)
    ) {
      clearRbacPermissionsCache(userId);
      return null;
    }

    if (Date.now() - cachedAtMs > RBAC_CACHE_TTL_MS) {
      clearRbacPermissionsCache(userId);
      return null;
    }

    return { cachedAt: entry.cachedAt as string, data };
  } catch {
    clearRbacPermissionsCache(userId);
    return null;
  }
}

/**
 * Whether this account's saved roles are still in date, without discarding anything when they are
 * not (`loadRbacPermissionsCache` does). Both ends are read from the device clock.
 */
export function hasUnexpiredRbacCache(userId: string): boolean {
  try {
    const raw = window.localStorage.getItem(cacheKey(userId));
    if (!raw) return false;
    const ageMs =
      Date.now() - Date.parse((JSON.parse(raw) as Partial<RbacCacheEntry>).cachedAt ?? '');
    return ageMs >= -FUTURE_SKEW_MS && ageMs <= RBAC_CACHE_TTL_MS;
  } catch {
    return false;
  }
}

export function clearRbacPermissionsCache(userId: string): void {
  try {
    window.localStorage.removeItem(cacheKey(userId));
  } catch {
    // Ignore — nothing to clear in environments without storage.
  }
}
