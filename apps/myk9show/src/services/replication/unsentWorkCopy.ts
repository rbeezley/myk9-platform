/**
 * A copy of the work on this laptop that has not reached the server (MYK9-3136).
 *
 * The queue lives only in the browser's storage. A secretary who stays without internet all
 * day can lose it if the laptop dies or its browser data is cleared, so she can save the queue
 * to a file she keeps (a folder, a USB stick). The file is plain JSON: support can read every
 * check-in and score in it and re-enter or replay them. Loading it back into the app is a
 * separate piece of work (MYK9-3169): it must go through each table's own write path, because
 * writing the queue alone leaves the cached rows, conflicts and score recovery out of step.
 *
 * Only the signed-in account's own changes are saved, waiting and refused. The file holds
 * nothing the account could not already send, so it carries no password or token.
 */
import { databaseManager, REPLICATION_STORES, type PendingMutation } from '@myk9/replication';

export const UNSENT_COPY_FORMAT = 'myk9-unsent-work';
export const UNSENT_COPY_VERSION = 1;

export interface UnsentWorkCopy {
  format: typeof UNSENT_COPY_FORMAT;
  version: typeof UNSENT_COPY_VERSION;
  savedAt: string;
  /** The account the changes were made under. */
  accountId: string;
  changes: PendingMutation[];
}

function compareOrder(a: PendingMutation, b: PendingMutation): number {
  const sa = a.sequenceNumber ?? Number.MAX_SAFE_INTEGER;
  const sb = b.sequenceNumber ?? Number.MAX_SAFE_INTEGER;
  if (sa !== sb) return sa - sb;
  if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
  return a.id.localeCompare(b.id);
}

/** Every unsent change this account has on this laptop: waiting plus refused, in queue order. */
export async function readUnsentChanges(accountId: string): Promise<PendingMutation[]> {
  const db = await databaseManager.getDatabase('MutationManager');
  // One transaction over both stores, so a change moving from waiting to refused is seen once.
  const tx = db.transaction(
    [REPLICATION_STORES.PENDING_MUTATIONS, REPLICATION_STORES.FAILED_MUTATIONS],
    'readonly'
  );
  const [pending, failed] = await Promise.all([
    tx.objectStore(REPLICATION_STORES.PENDING_MUTATIONS).getAll() as Promise<PendingMutation[]>,
    tx.objectStore(REPLICATION_STORES.FAILED_MUTATIONS).getAll() as Promise<PendingMutation[]>,
    tx.done,
  ]);
  const seen = new Set<string>();
  return [...pending, ...failed]
    .filter(m => m.authUserId === accountId && !seen.has(m.id) && seen.add(m.id))
    .sort(compareOrder);
}

export async function buildUnsentWorkCopy(accountId: string): Promise<UnsentWorkCopy> {
  return {
    format: UNSENT_COPY_FORMAT,
    version: UNSENT_COPY_VERSION,
    savedAt: new Date().toISOString(),
    accountId,
    changes: await readUnsentChanges(accountId),
  };
}

export function unsentCopyFileName(savedAt: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = `${savedAt.getFullYear()}-${pad(savedAt.getMonth() + 1)}-${pad(savedAt.getDate())}`;
  const time = `${pad(savedAt.getHours())}${pad(savedAt.getMinutes())}`;
  return `myk9-unsent-work-${day}-${time}.json`;
}
