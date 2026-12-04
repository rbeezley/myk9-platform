/**
 * MYK9-2158 / MYK9-2168: which account the clubs replica's watermark was earned by.
 *
 * The clubs sync pulls incrementally (`updated_at > since`), and the replica is
 * device-wide, so after a reload on a shared browser a narrower account's watermark
 * would be reused for the next account: a club the new account can see but that
 * has not changed since would never arrive. The marker is the user id only (never a
 * row), kept in localStorage so a reload still knows the principal changed.
 * "Never recorded" counts as a change, which heals devices that predate the marker.
 */
const STORAGE_KEY = 'myk9:clubs:syncPrincipal';

/** Stored form of "signed out / passcode session" (a legitimate principal). */
const ANON = '';

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

/** The principal of the last successful clubs sync; undefined when none was recorded. */
export function readClubSyncPrincipal(): string | null | undefined {
  try {
    const raw = storage()?.getItem(STORAGE_KEY);
    if (raw === null || raw === undefined) return undefined;
    return raw === ANON ? null : raw;
  } catch {
    return undefined;
  }
}

export function writeClubSyncPrincipal(principalId: string | null): void {
  try {
    storage()?.setItem(STORAGE_KEY, principalId ?? ANON);
  } catch {
    // Blocked or full: the next sync sees "never recorded" and syncs in full, the safe side.
  }
}
