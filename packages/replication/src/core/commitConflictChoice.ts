import { unwrap, type IDBPDatabase } from 'idb';
import {
  isMutationEmpty,
  rebaseQueuedMutation,
  stripQueuedFields,
} from '../mutation-queue-rewrite';
import type {
  PendingMutation,
  ReplicatedRow,
  ReplicationConflictResolution,
  ReplicationConflictSnapshot,
} from '../types';
import { REPLICATION_STORES } from './DatabaseManager';
import { buildRemoteReplacementRow, clearConflictSnapshot } from './ReplicatedTableConflict';

/**
 * What a conflict prompt showed (MYK9-2357): the local revision its "my change" side is, and
 * which conflict its "other change" side is. A choice is honoured only while the row still
 * matches all three; a local edit bumps `localVersion`, and a replacement conflict from a sync
 * changes `detectedAt` and `remoteServerVersion` even when the row version stays.
 */
export type ConflictPromptToken = Pick<
  ReplicationConflictSnapshot,
  'localVersion' | 'detectedAt' | 'remoteServerVersion'
>;

/**
 * The prompt for a row in conflict: the stored conflict with the row as it is NOW on the local
 * side. A judge who edits the row while the notice is open sees, and chooses about, the edit.
 */
export function conflictPromptFor<T>(
  row: ReplicatedRow<T> | null | undefined
): ReplicationConflictSnapshot<T> | null {
  if (!row || row.syncStatus !== 'conflict' || !row.conflict) return null;
  return { ...row.conflict, localData: row.data, localVersion: row.version };
}

export function promptTokenOf(prompt: ConflictPromptToken): ConflictPromptToken {
  return {
    localVersion: prompt.localVersion,
    detectedAt: prompt.detectedAt,
    remoteServerVersion: prompt.remoteServerVersion,
  };
}

function stillAnswers<T>(row: ReplicatedRow<T> | undefined, expected: ConflictPromptToken) {
  const prompt = conflictPromptFor(row);
  return (
    prompt !== null &&
    prompt.localVersion === expected.localVersion &&
    prompt.detectedAt === expected.detectedAt &&
    prompt.remoteServerVersion === expected.remoteServerVersion
  );
}

export interface CommitConflictChoiceParams<T extends { id: string }> {
  db: IDBPDatabase;
  tableName: string;
  rowId: string;
  choice: ReplicationConflictResolution;
  expected: ConflictPromptToken;
  /** The queue owner, settled BEFORE the transaction opens; null when the table has no queue. */
  queueOwner: string | null;
  /** The table's reader visibility (account-owned rows); a row it hides is not ours to resolve. */
  canSee: (row: ReplicatedRow<T>) => boolean;
  /** "Keep my change": the kept row data, from the row the transaction read. */
  mergeKept: (row: ReplicatedRow<T>, conflict: ReplicationConflictSnapshot<T>) => T;
  /** Full-row UPDATE payload rebuilt from the kept data (undefined for RPC-only tables). */
  rebuildUpdatePayload: (kept: T) => Record<string, unknown> | undefined;
  legacyOmittedKeysServerWins: readonly string[];
}

interface Writes<T> {
  row: ReplicatedRow<T>;
  put: PendingMutation[];
  remove: string[];
}

/** "Keep the other change": the server copy, and none of this owner's queued writes. */
function planTakeRemote<T extends { id: string }>(
  params: CommitConflictChoiceParams<T>,
  row: ReplicatedRow<T>,
  conflict: ReplicationConflictSnapshot<T>,
  mine: PendingMutation[]
): Writes<T> {
  return {
    row: buildRemoteReplacementRow({
      tableName: params.tableName,
      id: params.rowId,
      remoteData: conflict.remoteData,
      existingRow: row,
      remoteServerVersion: conflict.remoteServerVersion,
    }),
    put: [],
    remove: mine.map(mutation => mutation.id),
  };
}

/**
 * "Keep my change": the row keeps the local side merged with what the server settled, and each
 * queued UPDATE stops carrying the fields the server won (MYK9-2010), then rebases onto the
 * conflict's server version with a payload rebuilt from the kept data. A write left with
 * nothing to send is removed.
 */
function planKeepLocal<T extends { id: string }>(
  params: CommitConflictChoiceParams<T>,
  row: ReplicatedRow<T>,
  conflict: ReplicationConflictSnapshot<T>,
  mine: PendingMutation[]
): Writes<T> {
  const kept = { ...params.mergeKept(row, conflict), id: params.rowId } as T;
  const released = clearConflictSnapshot(row, conflict.remoteServerVersion)!;
  const nextRow: ReplicatedRow<T> = {
    ...released,
    data: kept,
    baseData: conflict.remoteData,
    baseServerVersion: conflict.remoteServerVersion,
  };
  const serverWon = conflict.serverWonFields ?? [];
  const rebuilt = params.rebuildUpdatePayload(kept);
  const put: PendingMutation[] = [];
  const remove: string[] = [];
  for (const queued of mine) {
    if (queued.operation !== 'UPDATE') continue;
    const stripped = serverWon.length > 0 ? stripQueuedFields(queued, serverWon) : undefined;
    if (stripped && isMutationEmpty(stripped)) {
      remove.push(queued.id);
      continue;
    }
    const current = stripped ?? queued;
    const rebased = rebaseQueuedMutation(
      current,
      conflict.remoteServerVersion,
      rebuilt,
      params.legacyOmittedKeysServerWins
    );
    if (rebased) put.push(rebased);
    else if (stripped) put.push(stripped);
  }
  return { row: nextRow, put, remove };
}

/**
 * Answer a conflict prompt in ONE readwrite transaction over the row store and the queue
 * (MYK9-2357): check the row still matches the prompt, rewrite the queue, release the row; or
 * refuse and write nothing. Nothing outside IndexedDB is awaited inside it (the queue owner is
 * settled by the caller), and every write is issued from a read's own success callback, the one
 * place the transaction is guaranteed active (see `rewriteQueuedMutations`). A ringside edit, a
 * replacement conflict or an upload is ordered wholly before or after the choice.
 *
 * @returns true when the choice was committed; false when the row no longer matches the prompt
 *   (or is no longer in conflict), with both stores untouched.
 */
export async function commitConflictChoice<T extends { id: string }>(
  params: CommitConflictChoiceParams<T>
): Promise<boolean> {
  const { db, tableName, rowId, expected, queueOwner } = params;
  const tx = (unwrap(db) as IDBDatabase).transaction(
    [REPLICATION_STORES.REPLICATED_TABLES, REPLICATION_STORES.PENDING_MUTATIONS],
    'readwrite'
  );
  const rows = tx.objectStore(REPLICATION_STORES.REPLICATED_TABLES);
  const queue = tx.objectStore(REPLICATION_STORES.PENDING_MUTATIONS);
  let committed = false;
  let failure: unknown;

  const apply = (row: ReplicatedRow<T>, mine: PendingMutation[]) => {
    try {
      const conflict = row.conflict!;
      const writes =
        params.choice === 'take-remote'
          ? planTakeRemote(params, row, conflict, mine)
          : planKeepLocal(params, row, conflict, mine);
      for (const id of writes.remove) queue.delete(id);
      for (const mutation of writes.put) queue.put(mutation);
      rows.put(writes.row);
      committed = true;
    } catch (error) {
      failure = error;
      committed = false;
      tx.abort();
    }
  };

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(failure ?? tx.error);
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('Conflict choice aborted'));
    const read = rows.get([tableName, rowId]);
    read.onsuccess = () => {
      const row = read.result as ReplicatedRow<T> | undefined;
      if (!row || !stillAnswers(row, expected) || !params.canSee(row)) return;
      if (queueOwner === null) {
        apply(row, []);
        return;
      }
      const queued = queue.getAll();
      queued.onsuccess = () => {
        const mine = (queued.result as PendingMutation[]).filter(
          mutation =>
            mutation.tableName === tableName &&
            String(mutation.rowId) === rowId &&
            mutation.authUserId === queueOwner
        );
        apply(row, mine);
      };
    };
  });
  return committed;
}
