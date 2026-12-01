import { unwrap, type IDBPDatabase } from 'idb';
import { REPLICATION_STORES } from './core/DatabaseManager';
import type { PendingMutation } from './types';

/**
 * Rewrite queued mutations by id, each from its CURRENT record, in one
 * readwrite transaction (MYK9-791).
 *
 * Callers pick their candidates from an earlier read, and must await work that
 * is not IndexedDB (an owner check) before writing. A mutation that uploaded
 * and was acknowledged in that gap is gone; putting the earlier copy back would
 * upload it a second time. So each id is re-read here and a missing one is
 * skipped, and the rewrite starts from what is stored now, not from the read.
 *
 * Raw IndexedDB, with each put issued from its read's own success callback:
 * that is the one place the transaction is guaranteed active. Resuming after an
 * awaited promise is not (under fake timers the transaction had already
 * committed); `putStampingCurrentServerVersion` does the same for this reason.
 *
 * @param rewrite returns the record to store, or undefined to leave it as is.
 *   A throw aborts the transaction, so nothing is written.
 * @returns the number of mutations written.
 */
export async function rewriteQueuedMutations(
  db: IDBPDatabase,
  ids: readonly string[],
  rewrite: (current: PendingMutation) => PendingMutation | undefined
): Promise<number> {
  if (ids.length === 0) return 0;
  const tx = (unwrap(db) as IDBDatabase).transaction(
    REPLICATION_STORES.PENDING_MUTATIONS,
    'readwrite'
  );
  const store = tx.objectStore(REPLICATION_STORES.PENDING_MUTATIONS);
  let written = 0;
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Queue transaction aborted'));
    for (const id of ids) {
      const read = store.get(id);
      read.onsuccess = () => {
        const current = read.result as PendingMutation | undefined;
        const next = current ? rewrite(current) : undefined;
        if (!next) return;
        store.put(next);
        written++;
      };
    }
  });
  return written;
}

const KEYS_WITHOUT_INTENT: ReadonlySet<string> = new Set(['id', 'updated_at']);

/** `mutation` without `fields` in its payload and RPC delta; undefined when it carried none. */
export function stripQueuedFields(
  mutation: PendingMutation,
  fields: readonly string[]
): PendingMutation | undefined {
  const drop = new Set(fields);
  const carries = (record: Record<string, unknown> | undefined) =>
    record !== undefined && Object.keys(record).some(key => drop.has(key));
  if (!carries(mutation.data) && !carries(mutation.rpc?.fields)) return undefined;
  const without = <V extends Record<string, unknown>>(record: V): V =>
    Object.fromEntries(Object.entries(record).filter(([key]) => !drop.has(key))) as V;
  return {
    ...mutation,
    data: without(mutation.data),
    ...(mutation.explicitDataKeys && {
      explicitDataKeys: mutation.explicitDataKeys.filter(key => !drop.has(key)),
    }),
    ...(mutation.rpc?.fields && { rpc: { ...mutation.rpc, fields: without(mutation.rpc.fields) } }),
  };
}

/** True when nothing but bookkeeping keys is left to send. */
export function isMutationEmpty(mutation: PendingMutation): boolean {
  const left = mutation.rpc?.fields ?? mutation.data;
  return Object.keys(left).every(key => KEYS_WITHOUT_INTENT.has(key));
}

/**
 * Rebase one queued UPDATE onto a newer server token. The token only moves
 * forward. A full-row UPDATE is advanced only with a rebuilt payload (otherwise
 * advancing the token would trade a 40001 for a silent clobber), and keeps every
 * explicitly queued key the rebuilt payload omits.
 *
 * @returns the rebased mutation, or undefined when it cannot be advanced.
 */
export function rebaseQueuedMutation(
  mutation: PendingMutation,
  newServerVersion: number,
  rebuiltData: Record<string, unknown> | undefined,
  legacyOmittedKeysServerWins: readonly string[]
): PendingMutation | undefined {
  const isRpc = mutation.rpc !== undefined;
  if (!isRpc && rebuiltData === undefined) return undefined;

  const serverVersion =
    mutation.serverVersion === undefined || newServerVersion > mutation.serverVersion
      ? newServerVersion
      : mutation.serverVersion;
  const explicitDataKeys =
    mutation.explicitDataKeys ??
    Object.keys(mutation.data).filter(key => !legacyOmittedKeysServerWins.includes(key));
  if (isRpc || rebuiltData === undefined) {
    return { ...mutation, serverVersion, explicitDataKeys };
  }

  // Only the columns this mutation queued are rebuilt (MYK9-1442): a rebuild is
  // a whole-row projection, and a narrow payload that grew columns the caller
  // never touched would write the device's stale copy of whatever a trigger or
  // another device moved since.
  const data: Record<string, unknown> = {};
  for (const key of explicitDataKeys) {
    if (key in rebuiltData) data[key] = rebuiltData[key];
    else if (Object.prototype.hasOwnProperty.call(mutation.data, key)) {
      data[key] = mutation.data[key];
    }
  }
  return { ...mutation, serverVersion, explicitDataKeys, data };
}

/** MYK9-2357: a write that gave the row a later revision than a choice's read is newer than
 *  that choice, so the choice never drops or rewrites it. No limit, or no stamp: in scope. */
export function isWithinRowRevision(
  mutation: PendingMutation,
  throughRowRevision: number | undefined
): boolean {
  return (
    throughRowRevision === undefined ||
    mutation.rowRevision === undefined ||
    mutation.rowRevision <= throughRowRevision
  );
}
