/**
 * The replicated table's local writes: set, writeAndQueue and the queueing they pair with,
 * persisting a row and its revision (MYK9-2423 split from ReplicatedTable.ts).
 */
import type { ReplicatedRow, PendingMutation } from '../types';

import { databaseManager, REPLICATION_STORES } from './DatabaseManager';
import { buildReplicatedRowForSet } from './ReplicatedTableRowState';
import { isConflictSurfacingEnabled } from '../conflictConfig';
import { evictCleanCacheRows, withQuotaEviction } from '../quota-eviction';
import { putRowAndMutation, type QueuedWrite } from './putRowAndMutation';
import { conflictPromptFor } from './commitConflictChoice';
import { writeAndQueue, type WriteAndQueueResult } from './writeAndQueue';
import { changedColumnsPayload, type ChangedColumnsInput } from './changedColumns';
import {
  composeRetrySetOptions,
  isColdInsertAllowed,
  type ReplicatedSetOptions,
  type ReplicatedSetResult,
} from './coldInsertGuard';
import { ReplicatedTableQueueLink } from './ReplicatedTableQueueLink';

/** What one {@link ReplicatedTable.set} call learns across its retried attempts. */
interface SetAttempt {
  rowExisted: boolean;
  /** The row's local revision after the write that landed. */
  revision?: number;
}
export abstract class ReplicatedTableWrites<
  T extends { id: string },
> extends ReplicatedTableQueueLink<T> {
  /**
   * Queue a mutation for upload to Supabase.
   * Subclasses call this after set() with the Supabase-format payload.
   */
  protected async queueMutation(
    operation: 'INSERT' | 'UPDATE' | 'DELETE',
    rowId: string,
    supabasePayload: Record<string, unknown>,
    dependsOn?: string[],
    /** Optional: apply via a SECURITY DEFINER RPC (see PendingMutation.rpc). */
    rpc?: PendingMutation['rpc'],
    /**
     * When true, persist the mutation but DON'T schedule the upload yet — the
     * caller will mark the cache row dirty and then call {@link requestUpload}.
     * Prevents an online flush from deleting the mutation before the dirty row
     * exists (which would strand the row as pending).
     */
    deferUpload = false
  ): Promise<string | null> {
    if (!this.mutationManager) {
      this.logger.warn(`[${this.tableName}] No MutationManager set — mutation not queued`);
      return null;
    }

    const lockKey = String(rowId);
    if (deferUpload) {
      this.deferredMutationRows.set(lockKey, (this.deferredMutationRows.get(lockKey) ?? 0) + 1);
    }
    // A deferred queue runs BEFORE its dirty write, so it has no revision yet.
    const rowRevision = deferUpload ? undefined : this.takeWriteRevision(lockKey);
    const pendingLocks = this.pendingWriteLocks.get(lockKey);
    const releaseLocalWriteLock = pendingLocks?.shift();
    if (pendingLocks && pendingLocks.length === 0) this.pendingWriteLocks.delete(lockKey);
    const releaseQueueLock =
      releaseLocalWriteLock ?? (await this.mutationManager.acquireMutationWriteLock?.());
    const retainQueueLockForDeferredWrite = deferUpload && releaseQueueLock !== undefined;
    let queueSucceeded = false;

    try {
      // Capture the server-side version for OCC precondition on UPDATE — but only
      // when conflict surfacing is enabled. When the flag is off, no precondition is
      // attached and last-write-wins behavior is preserved end-to-end (the kill-switch
      // contract documented in syncReplicatedTable.ts).
      let serverVersion: number | undefined;
      if (operation === 'UPDATE' && isConflictSurfacingEnabled()) {
        const db = await databaseManager.getDatabase(this.tableName);
        const row = (await db.get(REPLICATION_STORES.REPLICATED_TABLES, [
          this.tableName,
          String(rowId),
        ])) as ReplicatedRow<unknown> | undefined;
        serverVersion = row?.serverVersion;
      }

      const mutationId = await this.mutationManager.queueMutation(
        this.tableName,
        operation,
        rowId,
        supabasePayload,
        dependsOn,
        serverVersion,
        rpc,
        !deferUpload,
        rowRevision,
        rpc ? await this.resolveMutationShowId(rowId) : undefined
      );
      queueSucceeded = true;
      return mutationId;
    } finally {
      if (!queueSucceeded && deferUpload) {
        const deferredCount = this.deferredMutationRows.get(lockKey) ?? 0;
        if (deferredCount <= 1) this.deferredMutationRows.delete(lockKey);
        else this.deferredMutationRows.set(lockKey, deferredCount - 1);
      }
      if (queueSucceeded && retainQueueLockForDeferredWrite) {
        const locks = this.deferredWriteLocks.get(lockKey) ?? [];
        locks.push(releaseQueueLock);
        this.deferredWriteLocks.set(lockKey, locks);
      } else {
        releaseQueueLock?.();
      }
    }
  }

  /**
   * Trigger a debounced upload after a deferred queueMutation (deferUpload) and
   * its dependent cache write have completed. No-op if no MutationManager.
   */
  protected requestUpload(): void {
    this.mutationManager?.requestUpload();
  }

  /**
   * Run many writes as one change (MYK9-3727): this table's listeners and the queue's
   * "waiting to sync" readers hear about them once, when `run` settles. Each write is still
   * saved and queued on its own.
   */
  async writeAsOneChange<R>(run: () => Promise<R>): Promise<R> {
    const releaseRows = this.cacheManager.notices.hold();
    const releaseQueue = this.mutationManager?.queuedNotices.hold();
    try {
      return await run();
    } finally {
      releaseQueue?.();
      releaseRows();
    }
  }

  /**
   * Set (upsert) a row in local cache
   *
   * @param incomingServerVersion - The server's `version` column value from the
   *   downloaded row. Only pass for clean (isDirty=false) server writes; dirty
   *   writes preserve the existing serverVersion from the IDB row.
   */
  async set(
    id: string,
    data: T,
    isDirty = false,
    expectedVersion?: number,
    incomingServerVersion?: number,
    options?: ReplicatedSetOptions
  ): Promise<ReplicatedSetResult> {
    const lockKey = String(id);
    const deferredCount = this.deferredMutationRows.get(lockKey) ?? 0;
    const deferred = isDirty && deferredCount > 0;
    if (deferred) {
      if (deferredCount === 1) this.deferredMutationRows.delete(lockKey);
      else this.deferredMutationRows.set(lockKey, deferredCount - 1);
    }
    const deferredLocks = this.deferredWriteLocks.get(lockKey);
    const deferredWriteLock = deferred ? deferredLocks?.shift() : undefined;
    if (deferredLocks && deferredLocks.length === 0) this.deferredWriteLocks.delete(lockKey);
    const releaseWriteLock =
      deferredWriteLock ??
      (isDirty && !deferred ? await this.mutationManager?.acquireMutationWriteLock?.() : undefined);
    try {
      const { result, revision } = await this.persistRow(
        id,
        data,
        isDirty,
        expectedVersion,
        incomingServerVersion,
        options
      );
      if (isDirty && !deferred && result.written && revision !== undefined) {
        const revisions = this.pendingWriteRevisions.get(lockKey) ?? [];
        revisions.push(revision);
        this.pendingWriteRevisions.set(lockKey, revisions);
      }
      if (deferredWriteLock) {
        deferredWriteLock();
      } else if (releaseWriteLock) {
        if (!result.written) {
          // Nothing was stored, so no later markAsSynced will release this lock.
          releaseWriteLock();
        } else {
          const locks = this.pendingWriteLocks.get(lockKey) ?? [];
          locks.push(releaseWriteLock);
          this.pendingWriteLocks.set(lockKey, locks);
        }
      }
      return result;
    } catch (error) {
      releaseWriteLock?.();
      throw error;
    }
  }

  /**
   * Mark the row dirty and queue its mutation in ONE IndexedDB transaction
   * (MYK9-1471); see {@link writeAndQueue}. Replaces `set(..., true)` followed
   * by `queueMutation(...)` in table write methods.
   */
  protected writeAndQueue(
    id: string,
    data: T,
    queue: {
      operation: 'INSERT' | 'UPDATE' | 'DELETE';
      payload: Record<string, unknown>;
      dependsOn?: string[] | undefined;
      rpc?: PendingMutation['rpc'] | undefined;
    },
    setOptions?: {
      expectedVersion?: number | undefined;
      options?: ReplicatedSetOptions | undefined;
    }
  ): Promise<WriteAndQueueResult> {
    const manager = this.mutationManager;
    if (!manager)
      this.logger.warn(`[${this.tableName}] No MutationManager set — mutation not queued`);
    return writeAndQueue({
      acquireLock: async () => manager?.acquireMutationWriteLock?.(),
      prepare: async () =>
        manager
          ? {
              mutation: await manager.prepareMutation(
                this.tableName,
                queue.operation,
                id,
                queue.payload,
                queue.dependsOn,
                queue.rpc,
                queue.rpc ? await this.resolveMutationShowId(id) : undefined
              ),
              sequencer: manager.sequencer,
            }
          : null,
      queueAlone: () =>
        this.queueMutation(queue.operation, id, queue.payload, queue.dependsOn, queue.rpc),
      write: queued =>
        this.persistRow(
          id,
          data,
          true,
          setOptions?.expectedVersion,
          undefined,
          setOptions?.options,
          queued ?? undefined
        ),
      announce: async () => manager?.announceQueued(),
      requestUpload: () => this.requestUpload(),
      logger: this.logger,
    });
  }

  /**
   * An edit's UPDATE, narrowed in the core (MYK9-2636): the queued payload carries the
   * columns the caller's `updates` keys write, plus any column whose value differs from
   * the device's copy (`before`), plus `id` and `updated_at`. Nothing else, so a column
   * another device or a server trigger moved is never sent back at this device's stale
   * value, with no per-table deny-list to keep up. `rpc` routes on the narrowed payload.
   */
  protected writeAndQueueUpdate(
    id: string,
    change: ChangedColumnsInput<T>,
    queue?: {
      dependsOn?: string[] | undefined;
      rpc?: ((payload: Record<string, unknown>) => PendingMutation['rpc'] | undefined) | undefined;
    }
  ): Promise<WriteAndQueueResult> {
    const payload = changedColumnsPayload(change);
    return this.writeAndQueue(id, change.after, {
      operation: 'UPDATE',
      payload,
      dependsOn: queue?.dependsOn,
      rpc: queue?.rpc?.(payload),
    });
  }

  /**
   * One logical row write, wrapped so a storage-quota abort triggers eviction
   * + one retry rather than escaping as an unhandled "AbortError:
   * QuotaExceededError". The cold-insert decision (MYK9-575) belongs to the
   * LOGICAL write, not each attempt: `relieveQuota()` evicts CLEAN rows, so the
   * retry of a legitimate UPDATE can find its own row gone and would otherwise
   * be refused as an INSERT. `attempt.rowExisted`, recorded inside the first
   * transaction, carries that fact into the retry. `queued` rides in the same
   * transaction as the row.
   */
  private async persistRow(
    id: string,
    data: T,
    isDirty: boolean,
    expectedVersion?: number,
    incomingServerVersion?: number,
    options?: ReplicatedSetOptions,
    queued?: QueuedWrite
  ): Promise<{ result: ReplicatedSetResult; revision: number | undefined }> {
    const attempt: SetAttempt = { rowExisted: false };
    // A queued edit's row belongs to the account its mutation was stamped with,
    // not whoever is signed in when the row is written: another tab can switch
    // accounts in between, and the edit's upload is held for its author
    // (MYK9-2168, Codex round 2).
    const ownerAuthUserId = await this.rowOwnerFor(queued?.mutation.authUserId);
    const result = await withQuotaEviction(
      () =>
        this.setOnce(
          id,
          data,
          isDirty,
          expectedVersion,
          incomingServerVersion,
          composeRetrySetOptions(options, attempt.rowExisted),
          attempt,
          ownerAuthUserId,
          queued
        ),
      // The mutation lands in the same transaction, so a full disk is relieved the
      // way the queue store relieves it: this table first, then clean rows of any
      // table (Codex round 3, MYK9-1471).
      async () => {
        // Never the row being written: evicting it would drop its Discard snapshot
        // (baseData, baseServerVersion) and OCC token (Codex rounds 4-5).
        const evicted = await this.relieveQuota(queued ? String(id) : undefined);
        if (evicted > 0 || !queued) return evicted;
        return evictCleanCacheRows(await this.init(), [this.tableName, String(id)]);
      },
      this.logger
    );
    return { result, revision: attempt.revision };
  }

  /** The oldest revision recorded for this row's dirty writes, consumed by its queue. */
  private takeWriteRevision(lockKey: string): number | undefined {
    const revisions = this.pendingWriteRevisions.get(lockKey);
    const revision = revisions?.shift();
    if (revisions && revisions.length === 0) this.pendingWriteRevisions.delete(lockKey);
    return revision;
  }

  /** Single attempt of {@link set}; opens its own transaction so it is safe to retry. */
  private async setOnce(
    id: string,
    data: T,
    isDirty: boolean,
    expectedVersion?: number,
    incomingServerVersion?: number,
    options?: ReplicatedSetOptions,
    attempt?: SetAttempt,
    ownerAuthUserId?: string,
    queued?: QueuedWrite
  ): Promise<ReplicatedSetResult> {
    const db = await this.init();
    const tx = db.transaction(
      queued
        ? [
            REPLICATION_STORES.REPLICATED_TABLES,
            REPLICATION_STORES.PENDING_MUTATIONS,
            REPLICATION_STORES.SYNC_METADATA,
          ]
        : REPLICATION_STORES.REPLICATED_TABLES,
      'readwrite'
    );
    const rowStore = (queued
      ? tx.objectStore(REPLICATION_STORES.REPLICATED_TABLES)
      : tx.store) as unknown as {
      get(key: unknown): Promise<unknown>;
      put(value: unknown): Promise<unknown>;
    };

    const normalizedId = String(id);
    const existingRow = (await rowStore.get([this.tableName, normalizedId])) as
      ReplicatedRow<T> | undefined;

    if (existingRow) {
      if (attempt) attempt.rowExisted = true;
    }

    options?.assertStored?.(existingRow?.data);

    // MYK9-575: a show-scoped table refuses a single-row INSERT unless the
    // caller names its reason. Decided INSIDE this transaction, on the same
    // `existingRow` read the write uses, so no sync landing mid-call can
    // re-open the seeding hole.
    if (
      !existingRow &&
      !isColdInsertAllowed({
        mode: this.coldInsertGuardMode(),
        tableName: this.tableName,
        rowId: normalizedId,
        options,
        logger: this.logger,
      })
    ) {
      await tx.done;
      return { written: false, reason: 'cold-insert-refused' };
    }

    // Optimistic locking - verify version hasn't changed
    if (expectedVersion !== undefined && existingRow && existingRow.version !== expectedVersion) {
      await tx.done;
      throw new Error(
        `[${this.tableName}] Concurrent modification detected for row ${normalizedId}. ` +
          `Expected version ${expectedVersion}, found ${existingRow.version}.`
      );
    }

    // Guard: never overwrite a locally-dirty row with a clean server value.
    // A dirty row has a pending mutation that hasn't been flushed to Supabase yet.
    // Allowing a real-time push (isDirty=false) to clobber it would cause data loss
    // — this is the scoring-sync-bug root cause.
    if (!isDirty && existingRow?.isDirty) {
      await tx.done;
      this.logger.log(
        `[${this.tableName}] Skipped server push for row ${normalizedId} — local mutation pending`
      );
      return { written: false, reason: 'dirty-row-preserved' };
    }

    const row = buildReplicatedRowForSet({
      tableName: this.tableName,
      id: normalizedId,
      data,
      isDirty,
      existingRow,
      incomingServerVersion,
      ownerAuthUserId,
      now: Date.now(),
    });

    if (queued) {
      await putRowAndMutation(tx, rowStore.put(row), row, queued);
    } else {
      await rowStore.put(row);
      await tx.done;
    }
    if (attempt) attempt.revision = row.version;

    this.logger.log(
      `[${this.tableName}] Cached row: ${normalizedId} (version: ${row.version}, dirty: ${isDirty})`
    );

    this.notifyListeners();
    // MYK9-2357: an edit to a row held in conflict raises its prompt again with the edit on the
    // local side, so the open notice never offers a choice about a value that is gone.
    const prompt = isDirty ? conflictPromptFor(row) : null;
    if (prompt && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('replication:conflict', { detail: prompt }));
    }
    return { written: true };
  }
}
