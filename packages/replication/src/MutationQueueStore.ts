import { unwrap, type IDBPDatabase } from 'idb';
import { databaseManager, REPLICATION_STORES } from './core/DatabaseManager';
import type { Logger } from './dependencies';
import { removeOrphanedLocalOnlyRow } from './mutation-row-sync';
import { DiscardRevertRegistry } from './mutation-discard-revert';
import { requeueFailedMutation } from './mutation-requeue';
import {
  deleteIfStillFailed,
  requeueIfStillFailed,
  type DiscardResult,
} from './mutation-retry-commit';
import {
  isMutationEmpty,
  rebaseQueuedMutation,
  rewriteQueuedMutations,
  stripQueuedFields,
} from './mutation-queue-rewrite';
import { abortableWait } from './abortable';
import { evictCleanCacheRows, withQuotaEviction } from './quota-eviction';
import { type PendingMutation, type ReplicatedRow } from './types';

export class MutationQueueStore {
  // Monotonic sequence for deterministic upload ordering. Seeded once from the
  // persisted counter + the max sequence already in the stores (survives
  // reload), then incremented synchronously per queue so same-millisecond edits
  // to a row never reorder. See mutation-ordering.compareMutationOrder.
  private sequenceCounter: number | null = null;
  private sequenceSeedPromise: Promise<void> | null = null;

  /** Reserved SYNC_METADATA key (store is keyed by `tableName`) for the counter. */
  static readonly SEQUENCE_METADATA_KEY = '__mutation_sequence__';

  constructor(
    private readonly logger: Logger,
    /** Tables that put the row back on Discard (MYK9-1076). */
    private readonly discardReverters = new DiscardRevertRegistry()
  ) {}

  /**
   * Return the next monotonic sequence number, seeding the in-memory counter on
   * first use from the persisted value AND the max sequence already present in
   * the pending/failed stores (whichever is higher), so it survives a reload or
   * a metadata loss. The increment is synchronous once seeded, so concurrent
   * queueMutation calls in the same tab always get distinct, increasing values.
   */
  private async ensureSequenceSeeded(db: IDBPDatabase): Promise<void> {
    if (this.sequenceCounter === null) {
      if (!this.sequenceSeedPromise) {
        this.sequenceSeedPromise = (async () => {
          let seed = 0;
          try {
            const rec = (await db.get(
              REPLICATION_STORES.SYNC_METADATA,
              MutationQueueStore.SEQUENCE_METADATA_KEY
            )) as { value?: number } | undefined;
            if (rec && typeof rec.value === 'number') seed = rec.value;
          } catch {
            /* metadata missing — fall back to store scan */
          }
          try {
            const [pending, failed] = await Promise.all([
              db.getAll(REPLICATION_STORES.PENDING_MUTATIONS) as Promise<PendingMutation[]>,
              db.getAll(REPLICATION_STORES.FAILED_MUTATIONS) as Promise<PendingMutation[]>,
            ]);
            for (const m of [...pending, ...failed]) {
              if (typeof m.sequenceNumber === 'number' && m.sequenceNumber > seed) {
                seed = m.sequenceNumber;
              }
            }
          } catch {
            /* store scan best-effort */
          }
          this.sequenceCounter = seed;
        })();
      }
      await this.sequenceSeedPromise;
    }
  }

  /**
   * Take the next sequence number inside the transaction that commits the
   * mutation (MYK9-1471). `persisted` is the counter record read from
   * SYNC_METADATA in that same transaction; readwrite transactions over the same
   * store serialize, across tabs too, so sequence order is commit order. The
   * caller must write the returned value back to {@link SEQUENCE_METADATA_KEY}.
   */
  reserveSequence(persisted: number | undefined): number {
    const next = Math.max(persisted ?? 0, this.sequenceCounter ?? 0) + 1;
    this.sequenceCounter = next;
    return next;
  }

  private async nextSequenceNumber(db: IDBPDatabase): Promise<number> {
    await this.ensureSequenceSeeded(db);

    // Synchronous increment — no await between read and write of the counter.
    const next = (this.sequenceCounter as number) + 1;
    this.sequenceCounter = next;

    // Persist opportunistically so a reload re-seeds correctly; best-effort
    // because the in-store max is a sufficient fallback if this write is lost.
    try {
      await db.put(REPLICATION_STORES.SYNC_METADATA, {
        tableName: MutationQueueStore.SEQUENCE_METADATA_KEY,
        value: next,
      });
    } catch {
      /* non-fatal */
    }

    return next;
  }

  /**
   * Build a queue record: id (and, by default, sequence number) allocated here,
   * BEFORE any transaction, because they await non-IndexedDB work. Nothing is
   * written.
   * `serverVersion` and `rowRevision` come from the row, so a caller that
   * writes the row in the same transaction (MYK9-1471) stamps them there.
   */
  async buildMutation(
    tableName: string,
    operation: PendingMutation['operation'],
    rowId: string,
    data: Record<string, unknown>,
    authUserId: string,
    dependsOn?: string[],
    serverVersion?: number,
    rpc?: PendingMutation['rpc'],
    rowRevision?: number,
    adoption: Pick<PendingMutation, 'ownerIsAnonymous' | 'showId' | 'ringsideClaim'> = {},
    /** False: leave the sequence number to the transaction that commits the record. */
    allocateSequence = true
  ): Promise<PendingMutation> {
    const db = await databaseManager.getDatabase('MutationManager');
    let sequenceNumber: number | undefined;
    if (allocateSequence) sequenceNumber = await this.nextSequenceNumber(db);
    else await this.ensureSequenceSeeded(db);
    return {
      id: crypto.randomUUID(),
      authUserId,
      ...(adoption.ownerIsAnonymous === true && { ownerIsAnonymous: true }),
      ...(adoption.showId !== undefined && { showId: adoption.showId }),
      ...(adoption.ringsideClaim !== undefined && { ringsideClaim: adoption.ringsideClaim }),
      tableName,
      operation,
      rowId,
      data,
      explicitDataKeys: Object.keys(data),
      timestamp: Date.now(),
      ...(sequenceNumber !== undefined && { sequenceNumber }),
      retries: 0,
      status: 'pending',
      dependsOn,
      ...(serverVersion !== undefined && { serverVersion }),
      ...(rpc !== undefined && { rpc }),
      ...(rowRevision !== undefined && { rowRevision }),
    };
  }

  async queueMutation(...args: Parameters<MutationQueueStore['buildMutation']>): Promise<string> {
    const db = await databaseManager.getDatabase('MutationManager');
    const mutation = await this.buildMutation(...args);
    // Wrap the durable queue write so storage-quota pressure evicts CLEAN cache
    // rows and retries once, rather than throwing raw QuotaExceededError and
    // dropping the score (audit M2). Dirty/unsynced rows and other mutations are
    // never touched by the evictor.
    await withQuotaEviction(
      () => putStampingCurrentServerVersion(db, mutation),
      () => evictCleanCacheRows(db),
      this.logger
    );
    this.logger.log(
      `[MutationManager] Queued ${mutation.operation} for ${mutation.tableName}/${mutation.rowId}`
    );
    return mutation.id;
  }

  async getPendingCount(): Promise<number> {
    const db = await databaseManager.getDatabase('MutationManager');
    return db.count(REPLICATION_STORES.PENDING_MUTATIONS);
  }

  async getPendingMutationsForRow(
    tableName: string,
    rowId: string,
    authUserId: string
  ): Promise<PendingMutation[]> {
    const pending = await this.getPendingMutationsForTable(tableName, authUserId);
    return pending.filter(mutation => mutation.rowId === rowId);
  }

  async getPendingMutationsForTable(
    tableName: string,
    authUserId: string
  ): Promise<PendingMutation[]> {
    const db = await databaseManager.getDatabase('MutationManager');
    const all = (await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)) as PendingMutation[];

    return all
      .filter(mutation => mutation.tableName === tableName && mutation.authUserId === authUserId)
      .sort((a, b) => {
        const sequenceA = a.sequenceNumber ?? Number.MAX_SAFE_INTEGER;
        const sequenceB = b.sequenceNumber ?? Number.MAX_SAFE_INTEGER;
        if (sequenceA !== sequenceB) return sequenceA - sequenceB;
        if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
        return a.id.localeCompare(b.id);
      });
  }

  async getFailedMutations(authUserId: string): Promise<PendingMutation[]> {
    const db = await databaseManager.getDatabase('MutationManager');
    const failed = (await db.getAll(REPLICATION_STORES.FAILED_MUTATIONS)) as PendingMutation[];
    return failed.filter(mutation => mutation.authUserId === authUserId);
  }

  /** Every account's failed mutations on this device, as a bare count. */
  async getDeviceFailedCount(): Promise<number> {
    const db = await databaseManager.getDatabase('MutationManager');
    return db.count(REPLICATION_STORES.FAILED_MUTATIONS);
  }

  async retryFailedMutation(
    mutationId: string,
    authUserId: string,
    confirmOwner: () => Promise<void>,
    signal?: AbortSignal
  ): Promise<PendingMutation | undefined> {
    // MYK9-2609: a cancelled Try again stops waiting on a slow database open or read too; the
    // requeue transaction below rechecks the signal, so nothing is written after a cancel.
    const db = await abortableWait(databaseManager.getDatabase('MutationManager'), signal);
    const failed = (await abortableWait(
      db.get(REPLICATION_STORES.FAILED_MUTATIONS, mutationId),
      signal
    )) as PendingMutation | undefined;
    if (!failed || failed.authUserId !== authUserId) return undefined;

    const requeued = requeueFailedMutation(failed);

    await confirmOwner();
    if (!(await requeueIfStillFailed(db, mutationId, requeued, signal))) return undefined;
    this.logger.log(
      `[MutationManager] Re-queued failed mutation ${mutationId} (${failed.tableName}/${failed.rowId})`
    );
    return failed;
  }

  async discardFailedMutation(
    mutationId: string,
    authUserId: string,
    confirmOwner: () => Promise<void>
  ): Promise<DiscardResult> {
    const db = await databaseManager.getDatabase('MutationManager');
    const failed = (await db.get(REPLICATION_STORES.FAILED_MUTATIONS, mutationId)) as
      PendingMutation | undefined;
    if (failed && failed.authUserId !== authUserId) return 'gone';
    await confirmOwner();
    // Clean up after the record the transaction deleted, not the earlier read: a retried write
    // can fail again (and come back) while the owner check runs.
    const { result, deleted } = await deleteIfStillFailed(db, mutationId, authUserId);
    if (!deleted) return result;
    const rowRemoved = await removeOrphanedLocalOnlyRow(db, deleted);
    await this.discardReverters.afterDiscard(db, deleted, rowRemoved);
    return result;
  }

  async discardPendingMutationsForRow(
    tableName: string,
    rowId: string,
    authUserId: string,
    confirmOwner: () => Promise<void>
  ): Promise<number> {
    const db = await databaseManager.getDatabase('MutationManager');
    const all = await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS);
    const toDelete = all
      .filter(m => m.tableName === tableName && m.rowId === rowId && m.authUserId === authUserId)
      .map(m => m.id);

    if (toDelete.length === 0) return 0;

    await confirmOwner();
    const tx = db.transaction(REPLICATION_STORES.PENDING_MUTATIONS, 'readwrite');
    for (const id of toDelete) {
      await tx.store.delete(id);
    }
    await tx.done;
    this.logger.log(
      `[MutationManager] Discarded ${toDelete.length} mutation(s) for ${tableName}/${rowId} (conflict resolved: take remote)`
    );
    return toDelete.length;
  }

  async updateMutationServerVersions(
    tableName: string,
    rowId: string,
    newServerVersion: number,
    authUserId: string,
    confirmOwner?: () => Promise<void>
  ): Promise<number> {
    const db = await databaseManager.getDatabase('MutationManager');
    // Index read: only this row's writes, not the whole queue, on every acknowledgement (MYK9-2946).
    const forRow = await db.getAllFromIndex(
      REPLICATION_STORES.PENDING_MUTATIONS,
      'tableName_rowId',
      [tableName, String(rowId)]
    );
    const toUpdate = forRow.filter(m => m.authUserId === authUserId);

    if (toUpdate.length === 0) return 0;

    await confirmOwner?.();
    const updated = await rewriteQueuedMutations(
      db,
      toUpdate.map(mutation => mutation.id),
      mutation => ({ ...mutation, serverVersion: newServerVersion })
    );
    this.logger.log(
      `[MutationManager] Updated serverVersion → ${newServerVersion} for ${updated} mutation(s) on ${tableName}/${rowId}`
    );
    return updated;
  }

  async reconcilePendingMutationsForRow(
    tableName: string,
    rowId: string,
    newServerVersion: number,
    authUserId: string,
    rebuiltData?: Record<string, unknown>,
    legacyOmittedKeysServerWins: readonly string[] = [],
    confirmOwner?: () => Promise<void>
  ): Promise<number> {
    const db = await databaseManager.getDatabase('MutationManager');
    const all = await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS);
    const candidates = all.filter(
      m =>
        m.tableName === tableName &&
        m.rowId === rowId &&
        m.operation === 'UPDATE' &&
        m.authUserId === authUserId
    );
    if (candidates.length === 0) return 0;

    await confirmOwner?.();
    const changed = await rewriteQueuedMutations(
      db,
      candidates.map(mutation => mutation.id),
      mutation =>
        rebaseQueuedMutation(mutation, newServerVersion, rebuiltData, legacyOmittedKeysServerWins)
    );

    if (changed > 0) {
      this.logger.log(
        `[MutationManager] Reconciled ${changed} queued mutation(s) for ${tableName}/${rowId} ` +
          `→ serverVersion ${newServerVersion}`
      );
    }
    return changed;
  }

  /**
   * MYK9-2010: the server won these fields of the row (a check-in change another device made),
   * so this device's queued UPDATEs stop carrying them; the upload would otherwise put the
   * device's stale value back. A mutation left with nothing to send is removed.
   */
  async dropQueuedFieldsForRow(
    tableName: string,
    rowId: string,
    fields: readonly string[],
    authUserId: string
  ): Promise<number> {
    const db = await databaseManager.getDatabase('MutationManager');
    const all = (await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)) as PendingMutation[];
    const ids = all
      .filter(
        m =>
          m.tableName === tableName &&
          m.rowId === rowId &&
          m.operation === 'UPDATE' &&
          m.authUserId === authUserId
      )
      .map(m => m.id);
    const emptied: string[] = [];
    const changed = await rewriteQueuedMutations(db, ids, mutation => {
      const stripped = stripQueuedFields(mutation, fields);
      if (!stripped) return undefined;
      if (isMutationEmpty(stripped)) emptied.push(stripped.id);
      return stripped;
    });
    for (const id of emptied) await db.delete(REPLICATION_STORES.PENDING_MUTATIONS, id);
    return changed;
  }

  /** MYK9-1993: a person chose to send this row's queued writes, so no retry wait holds them. */
  async clearRetryWaitForRow(
    tableName: string,
    rowId: string,
    authUserId: string
  ): Promise<number> {
    const db = await databaseManager.getDatabase('MutationManager');
    const all = (await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)) as PendingMutation[];
    const ids = all
      .filter(
        m =>
          m.tableName === tableName &&
          String(m.rowId) === rowId &&
          m.authUserId === authUserId &&
          m.nextRetryAt !== undefined
      )
      .map(m => m.id);
    return rewriteQueuedMutations(db, ids, mutation => {
      if (mutation.nextRetryAt === undefined) return undefined;
      const ready = { ...mutation };
      delete ready.nextRetryAt;
      return ready;
    });
  }

  async clearMutationsForOwner(
    authUserId: string,
    confirmOwner: () => Promise<void>
  ): Promise<void> {
    const db = await databaseManager.getDatabase('MutationManager');
    const pending = (await db.getAll(REPLICATION_STORES.PENDING_MUTATIONS)).filter(
      mutation => mutation.authUserId === authUserId
    );
    const failed = (await db.getAll(REPLICATION_STORES.FAILED_MUTATIONS)).filter(
      mutation => mutation.authUserId === authUserId
    );
    await confirmOwner();
    const tx = db.transaction(
      [REPLICATION_STORES.PENDING_MUTATIONS, REPLICATION_STORES.FAILED_MUTATIONS],
      'readwrite'
    );
    await Promise.all([
      ...pending.map(mutation =>
        tx.objectStore(REPLICATION_STORES.PENDING_MUTATIONS).delete(mutation.id)
      ),
      ...failed.map(mutation =>
        tx.objectStore(REPLICATION_STORES.FAILED_MUTATIONS).delete(mutation.id)
      ),
      tx.done,
    ]);
  }
}

/**
 * Persist a queued mutation, moving its OCC token forward past THIS device's
 * own upload that landed while the caller was queuing it (MYK9-770).
 *
 * The caller (ReplicatedTable.queueMutation) reads `row.serverVersion` before
 * calling in. If this device's previous write to the row uploads in between,
 * the upload marks the row with the new version and re-stamps the row's queued
 * mutations (updateMutationServerVersions) — before this one is in the queue.
 * It would then carry the stale token forever: every upload matches 0 rows and
 * a full-row UPDATE is never rebased (MYK9-771).
 *
 * Only that step is taken: the token moves from `from` to `to` exactly when
 * the row's `lastOwnUpload` says this device's own upload moved it so and the
 * row still holds `to`. The payload was built on the local row, which already
 * held that upload's change, so it is based on `to`. Any other advance — a
 * download carrying another device's write — leaves the token alone, so that
 * conflict still surfaces instead of being overwritten (Codex P1).
 *
 * The read and the put share ONE readwrite transaction over both stores, which
 * IndexedDB orders wholly before or after the upload's row write; either order
 * leaves this mutation on the current token.
 */
async function putStampingCurrentServerVersion(
  db: IDBPDatabase,
  mutation: PendingMutation
): Promise<void> {
  if (mutation.operation !== 'UPDATE' || mutation.serverVersion === undefined) {
    await db.put(REPLICATION_STORES.PENDING_MUTATIONS, mutation);
    return;
  }
  const requestedVersion = mutation.serverVersion;
  // Raw IndexedDB, with the put issued from the read's own success callback:
  // that is the one place the transaction is guaranteed active. Resuming after
  // an awaited promise is not (under fake timers the transaction had already
  // committed), and a put that lands in a second transaction reopens the gap.
  const tx = (unwrap(db) as IDBDatabase).transaction(
    [REPLICATION_STORES.REPLICATED_TABLES, REPLICATION_STORES.PENDING_MUTATIONS],
    'readwrite'
  );
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Queue transaction aborted'));
    const read = tx
      .objectStore(REPLICATION_STORES.REPLICATED_TABLES)
      .get([mutation.tableName, String(mutation.rowId)]);
    read.onsuccess = () => {
      const row = read.result as ReplicatedRow<unknown> | undefined;
      const step = row?.lastOwnUpload;
      const stamped =
        step !== undefined && step.from === requestedVersion && row?.serverVersion === step.to
          ? { ...mutation, serverVersion: step.to }
          : mutation;
      tx.objectStore(REPLICATION_STORES.PENDING_MUTATIONS).put(stamped);
    };
  });
}
