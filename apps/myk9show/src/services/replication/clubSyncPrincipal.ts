/**
 * MYK9-2158 / MYK9-2168: which account filled the clubs replica.
 *
 * The replica is device-wide and the clubs sync pulls incrementally
 * (`updated_at > since`), so one account's rows and watermark must never serve the
 * next account: a club the new account can see but that has not changed since would
 * never arrive, and a club only the old account could see would stay listed. The
 * answer is to empty the replica when the account changes (see
 * `ReplicatedClubsTable.resetForAccount`). This marker is how a reload still knows
 * whose rows it holds. It is the account id only, never a row. "Never recorded" counts
 * as a change, which heals devices that predate the marker.
 */
const STORAGE_KEY = 'myk9:clubs:syncPrincipal';

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

/** The account that filled the replica; undefined when none was recorded. */
export function readClubSyncPrincipal(): string | undefined {
  try {
    return storage()?.getItem(STORAGE_KEY) || undefined;
  } catch {
    return undefined;
  }
}

export function writeClubSyncPrincipal(accountId: string): void {
  try {
    storage()?.setItem(STORAGE_KEY, accountId);
  } catch {
    // Blocked or full: the next sync sees "never recorded" and empties the replica, the safe side.
  }
}

export function clearClubSyncPrincipal(): void {
  try {
    storage()?.removeItem(STORAGE_KEY);
  } catch {
    // Same safe side as above: an unremoved marker only names the last filler.
  }
}
