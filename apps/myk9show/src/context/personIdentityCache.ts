/**
 * Device-local persistence for the authenticated user's people.id pairing.
 *
 * The pairing is deliberately smaller than a profile cache: it unlocks
 * account-scoped replicated reads during an offline cold boot without making
 * stale profile or suspension data authoritative.
 */

import { OFFLINE_SESSION_CACHE_TTL_MS } from './offlineSessionCacheTtl';

/**
 * Exactly as long as the cached roles it pairs with (LESSONS
 * offline-identity-pairing): a shorter pairing left a cold offline boot at a
 * show with roles but no personId, so every account entries read stayed
 * disabled. An authoritative lookup still overwrites or clears it.
 */
export const PERSON_IDENTITY_CACHE_TTL_MS = OFFLINE_SESSION_CACHE_TTL_MS;

const KEY_PREFIX = 'myk9show:person-identity-cache:';

export interface PersonIdentityCacheEntry {
  userId: string;
  personId: string;
  /** Kept so the account menu shows the same initial on an offline cold boot (MYK9-3561). */
  firstName?: string;
  cachedAt: string;
}

function cacheKey(userId: string): string {
  return `${KEY_PREFIX}${userId}`;
}

export function savePersonIdentityCache(
  userId: string,
  personId: string,
  firstName?: string | null
): void {
  if (!userId || !personId) return;

  try {
    const entry: PersonIdentityCacheEntry = {
      userId,
      personId,
      ...(firstName?.trim() ? { firstName: firstName.trim() } : {}),
      cachedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(cacheKey(userId), JSON.stringify(entry));
  } catch {
    // Storage is best effort and must never block the live auth/profile path.
  }
}

export function loadPersonIdentityCache(userId: string): PersonIdentityCacheEntry | null {
  if (!userId) return null;

  try {
    const raw = window.localStorage.getItem(cacheKey(userId));
    if (!raw) return null;

    const entry = JSON.parse(raw) as Partial<PersonIdentityCacheEntry>;
    const cachedAtMs = Date.parse(entry.cachedAt ?? '');
    const ageMs = Date.now() - cachedAtMs;
    const isValid =
      entry.userId === userId &&
      typeof entry.personId === 'string' &&
      entry.personId.length > 0 &&
      !Number.isNaN(cachedAtMs) &&
      ageMs >= 0 &&
      ageMs <= PERSON_IDENTITY_CACHE_TTL_MS;

    if (!isValid) {
      clearPersonIdentityCache(userId);
      return null;
    }

    return {
      userId,
      personId: entry.personId as string,
      ...(typeof entry.firstName === 'string' ? { firstName: entry.firstName } : {}),
      cachedAt: entry.cachedAt as string,
    };
  } catch {
    clearPersonIdentityCache(userId);
    return null;
  }
}

export function clearPersonIdentityCache(userId: string): void {
  if (!userId) return;

  try {
    window.localStorage.removeItem(cacheKey(userId));
  } catch {
    // Ignore storage/privacy-mode failures during account cleanup.
  }
}
