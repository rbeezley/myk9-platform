import { rbacTrustedUntil } from '@/services/rbac/roleAssignment';
import type { RbacCacheEntry } from './rbacPermissionsCache';
import type {
  EffectivePermissionScope,
  PermissionWithRole,
  UserPermissionsResponse,
  UserRoleWithDetails,
} from '@/types/rbac-types';

export interface RbacState {
  userId: string | null;
  userRoles: UserRoleWithDetails[];
  effectivePermissions: string[];
  effectivePermissionScopes: EffectivePermissionScope[];
  scopedPermissions: PermissionWithRole[];
  isLoading: boolean;
  loaded: boolean;
  error: string | null;
  lastRefreshed: string | null;
  /** Set when roles were hydrated from the device-local cache (offline cold boot). */
  fromCacheAt: string | null;
  /** Painted from a <=24h saved copy while the server answers (MYK9-1349). */
  warmSeeded: boolean;
  /** Earliest `expires_at` of an active grant in this answer (epoch ms), or null (MYK9-2667). */
  trustedUntil: number | null;
  /**
   * ISO time the saved staff access ended (MYK9-2667). While set, the state is the
   * empty exhibitor state; only a successful load clears it.
   */
  accessExpiredAt: string | null;
}

export const EMPTY_STATE: RbacState = {
  userId: null,
  userRoles: [],
  effectivePermissions: [],
  effectivePermissionScopes: [],
  scopedPermissions: [],
  isLoading: false,
  loaded: false,
  error: null,
  lastRefreshed: null,
  fromCacheAt: null,
  warmSeeded: false,
  trustedUntil: null,
  accessExpiredAt: null,
};

function mapRbacRoles(roles: UserRoleWithDetails[]): UserRoleWithDetails[] {
  return roles.map(role => {
    const { scope_type, ...rest } = role;
    return {
      ...rest,
      ...(scope_type && { scope_type }),
    };
  });
}

export function toLoadedState(userId: string, data: UserPermissionsResponse): RbacState {
  // An answer whose earliest grant expired in transit (a slow venue connection) is
  // never trusted: it lands expired, with no timer and so no retry loop (MYK9-2667).
  const trustedUntil = rbacTrustedUntil(data);
  if (trustedUntil !== null && trustedUntil <= Date.now()) {
    return {
      ...toExpiredState({ ...EMPTY_STATE, userId }, new Date(trustedUntil).toISOString()),
      lastRefreshed: new Date().toISOString(),
    };
  }
  return {
    userId,
    userRoles: mapRbacRoles(data.roles),
    effectivePermissions: data.effectivePermissions,
    effectivePermissionScopes: data.effectivePermissionScopes,
    scopedPermissions: data.permissions,
    isLoading: false,
    loaded: true,
    error: null,
    lastRefreshed: new Date().toISOString(),
    fromCacheAt: null,
    warmSeeded: false,
    trustedUntil,
    accessExpiredAt: null,
  };
}

/** True when a saved answer's trust deadline has already passed. */
export function isTrustExpired(data: UserPermissionsResponse, now: number = Date.now()): boolean {
  const trustedUntil = rbacTrustedUntil(data);
  return trustedUntil !== null && trustedUntil <= now;
}

/**
 * The saved staff access ended (MYK9-2667): no roles or permissions, so AuthContext
 * lands on its default exhibitor branch. Cleared only by a successful load.
 */
export function toExpiredState(previous: RbacState, at: string): RbacState {
  return {
    ...previous,
    userRoles: [],
    effectivePermissions: [],
    effectivePermissionScopes: [],
    scopedPermissions: [],
    isLoading: false,
    loaded: true,
    error: null,
    fromCacheAt: null,
    warmSeeded: false,
    trustedUntil: null,
    accessExpiredAt: at,
  };
}

/** Warm seed: renders at once, but the device is online so no offline notice. */
export function toWarmSeededState(userId: string, entry: RbacCacheEntry): RbacState {
  return {
    ...toLoadedState(userId, entry.data),
    lastRefreshed: entry.cachedAt,
    warmSeeded: true,
  };
}

export function toCacheHydratedState(userId: string, entry: RbacCacheEntry): RbacState {
  const trustedUntil = rbacTrustedUntil(entry.data);
  if (trustedUntil !== null && trustedUntil <= Date.now()) {
    return {
      ...toExpiredState({ ...EMPTY_STATE, userId }, new Date(trustedUntil).toISOString()),
      lastRefreshed: entry.cachedAt,
    };
  }
  return {
    ...toLoadedState(userId, entry.data),
    // Honest timestamps: this data is as old as the cache entry, not "now".
    lastRefreshed: entry.cachedAt,
    fromCacheAt: entry.cachedAt,
  };
}

/**
 * State after a failed load or refresh. Previous roles are always kept.
 * `isOffline` (abort / browser fetch failure) keeps the "working offline"
 * marker, and a warm seed that could not revalidate is cache-served from then
 * on. A non-network failure reached the backend: no offline claim, and a warm
 * seed stays unverified so the lifecycle can retry (MYK9-1349).
 */
export function toFailedState(
  previous: RbacState,
  errorMessage: string,
  isOffline: boolean
): RbacState {
  // Exhibitor access after an expiry survives every failed refresh (MYK9-2667).
  if (previous.accessExpiredAt) return previous;
  // A warm seed that cannot revalidate offline becomes exactly the cold-cache
  // hydrated state: no error (an error would drop the default exhibitor role on
  // an empty role list) and the offline notice on.
  if (isOffline && previous.warmSeeded) {
    return {
      ...previous,
      isLoading: false,
      loaded: true,
      error: null,
      fromCacheAt: previous.lastRefreshed,
      warmSeeded: false,
    };
  }
  return {
    ...previous,
    isLoading: false,
    loaded: true,
    error: errorMessage,
    fromCacheAt: isOffline ? previous.fromCacheAt : null,
    // A non-network failure leaves a warm seed unverified so the lifecycle retries.
    warmSeeded: previous.warmSeeded && !isOffline,
  };
}
