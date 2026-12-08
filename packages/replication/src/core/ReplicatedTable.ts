/**
 * ReplicatedTable - Generic Base Class for Table Replication
 *
 * Provides CRUD operations with automatic caching, sync, and conflict resolution.
 * All table-specific implementations extend this class.
 *
 * Features:
 * - Offline-first data access
 * - Capacity-based cache management without wall-clock expiry
 * - Optimistic updates with version tracking
 * - Subscription-based reactive updates
 * - LRU/LFU cache eviction
 *
 * Built in layers, one concern each (MYK9-2423): ReplicatedTableStore (storage, cache,
 * listeners) <- ReplicatedTableQueueLink (MutationManager link) <- ReplicatedTableWrites
 * <- ReplicatedTableReconcile <- this class (reads, batches, stale cleanup, the abstract
 * sync contract).
 */
/**
 * ReplicatedTable - Generic Base Class for Table Replication
 *
 * Provides CRUD operations with automatic caching, sync, and conflict resolution.
 * All table-specific implementations extend this class.
 *
 * Features:
 * - Offline-first data access
 * - Capacity-based cache management without wall-clock expiry
 * - Optimistic updates with version tracking
 * - Subscription-based reactive updates
 * - LRU/LFU cache eviction
 */

import type { RepairStuckPendingFlagsResult, StuckRepairAdapter } from './repairStuckPendingFlags';
import type { ReplicatedRow, SyncResult, SyncOptions, ReplicatedReadResult } from '../types';
import type { MutationManager } from '../MutationManager';
import { fetchRowForDiscard, refetchDirtyRowsById } from '../refetchDirtyRowsById';
import { MAX_OPTIMISTIC_UPDATE_RETRIES } from '../constants';
import { createWrittenFieldOverlay } from '../mutation-written-overlay';

import { REPLICATION_STORES } from './DatabaseManager';
import { type RowVisibility } from './ReplicatedTableQuery';
import { selectStaleCleanRows } from './ReplicatedTableRowState';
import type { SyncDeleteAuthority } from './syncDeleteAuthority';
import { ReplicatedTableReconcile } from './ReplicatedTableReconcile';

// Re-export REPLICATION_STORES for backward compatibility
export { REPLICATION_STORES } from './DatabaseManager';

/**
 * Generic replicated table base class
 *
 * @template T - Type of the table row (must have an 'id' field)
 */
/** Rows stored for exactly this account. */
const ownedBy =
  (owner: string): RowVisibility =>
  row =>
    row.ownerAuthUserId === owner;
export abstract class ReplicatedTable<
  T extends { id: string },
> extends ReplicatedTableReconcile<T> {
  /**
   * Connect this table to a MutationManager for mutation upload.
   * Must be called once at app startup before any writes.
   */
  setMutationManager(manager: MutationManager): void {
    this.mutationManager = manager;
    this.unregisterRowRefetcher?.();
    const getAdapter = this.getRowRefetchAdapter?.bind(this);
    this.unregisterRowRefetcher = getAdapter
      ? manager.rowRefetchers.register(this.tableName, rowIds =>
          refetchDirtyRowsById(this, getAdapter(), rowIds)
        )
      : undefined;
    this.unregisterWrittenOverlay?.();
    const adapter = getAdapter?.();
    this.unregisterWrittenOverlay = adapter?.toRemoteRow
      ? manager.writtenOverlays?.register(
          this.tableName,
          createWrittenFieldOverlay({
            toLocalRow: remote => adapter.toLocalRow(remote),
            toRemoteRow: local => adapter.toRemoteRow!(local),
          })
        )
      : undefined;
    this.unregisterOwnerTransfer?.();
    this.unregisterOwnerTransfer = manager.ownerTransfers?.register(
      this.tableName,
      (ids, from, to) => this.transferRowOwnership(ids, from, to)
    );
    this.unregisterDiscardReverter?.();
    this.unregisterDiscardReverter = this.revertsOnDiscard
      ? manager.discardReverters.register(this.tableName, {
          onChanged: () => this.notifyListeners(),
          fetchRow: getAdapter ? rowId => fetchRowForDiscard(getAdapter(), rowId) : undefined,
        })
      : undefined;
  }

  /**
   * How this table's rows leave a collection read. Every collection reader
   * (getAll, getAllWithStatus, getBy{Show,Class,Trial}WithStatus) applies it, so a table
   * that must strip fields from its cached rows says so once here and no new
   * reader can bypass it (MYK9-788: the show read skipped the judge-assignment
   * redaction that lived in a getAllWithStatus override). `get()` stays raw.
   */
  protected presentRows(rows: T[]): T[] {
    return rows;
  }

  private presentResult(result: ReplicatedReadResult<T>): ReplicatedReadResult<T> {
    return result.ok ? { ...result, rows: this.presentRows(result.rows) } : result;
  }

  /**
   * Get all rows for this table
   */
  async getAll(licenseKey?: string): Promise<T[]> {
    return this.presentRows(await this.queryManager.getAll(licenseKey, await this.visibleRows()));
  }

  /**
   * Get all rows with explicit local-read status. Use this when an empty result
   * would drive a user-visible or operational claim.
   */
  async getAllWithStatus(licenseKey?: string): Promise<ReplicatedReadResult<T>> {
    return this.presentResult(
      await this.queryManager.getAllWithStatus(licenseKey, await this.visibleRows())
    );
  }

  /**
   * One show's rows (by the mapped row's `showId`) with explicit local-read
   * status, read through the show index instead of a whole-table scan
   * (MYK9-788).
   */
  async getByShowWithStatus(showId: string): Promise<ReplicatedReadResult<T>> {
    return this.presentResult(
      await this.queryManager.getByShowWithStatus(showId, await this.visibleRows())
    );
  }

  /** One class's rows through the class index (MYK9-1366); see getByShowWithStatus. */
  async getByClassWithStatus(classId: string): Promise<ReplicatedReadResult<T>> {
    return this.presentResult(
      await this.queryManager.getByClassWithStatus(classId, await this.visibleRows())
    );
  }

  /** One trial's rows through the trial index (MYK9-1366); see getByShowWithStatus. */
  async getByTrialWithStatus(trialId: string): Promise<ReplicatedReadResult<T>> {
    return this.presentResult(
      await this.queryManager.getByTrialWithStatus(trialId, await this.visibleRows())
    );
  }

  /**
   * Get all rows, or throw when the device could not read them. getAll() hands
   * back [] for a failed read, which a caller then reports or acts on as "there
   * are none". Scoped readers built on this throw instead, so a failed read
   * reaches the caller's error state, fallback or aborted write.
   */
  async getAllOrThrow(licenseKey?: string): Promise<T[]> {
    return this.rowsOrThrow(await this.getAllWithStatus(licenseKey));
  }

  /**
   * Every row whoever owns it, or throw when the device could not read them.
   * For the sync engine's emptiness proof only: a reader would hand one
   * account another's rows.
   */
  async getAllOrThrowIncludingOtherAccounts(licenseKey?: string): Promise<T[]> {
    return this.rowsOrThrow(
      this.presentResult(await this.queryManager.getAllWithStatus(licenseKey))
    );
  }

  /**
   * One show's rows through the show index (getByShowWithStatus), or throw
   * exactly as getAllOrThrow does when the device could not read them
   * (MYK9-792). A show-scoped reader uses this instead of filtering a
   * whole-table read, which scans every show held on the device.
   */
  async getByShowOrThrow(showId: string): Promise<T[]> {
    return this.rowsOrThrow(await this.getByShowWithStatus(showId));
  }

  /**
   * A show's or trial's rows through its index whoever owns them, or throw. The
   * indexed sibling of getAllOrThrowIncludingOtherAccounts, for the sync
   * engine's coverage views (MYK9-2579); presentRows still applies.
   */
  async getByIndexOrThrowIncludingOtherAccounts(
    index: 'show' | 'trial',
    value: string
  ): Promise<T[]> {
    const result =
      index === 'show'
        ? await this.queryManager.getByShowWithStatus(value)
        : await this.queryManager.getByTrialWithStatus(value);
    return this.rowsOrThrow(this.presentResult(result));
  }

  /** One class's rows through the class index, or throw as getByShowOrThrow does (MYK9-1366). */
  async getByClassOrThrow(classId: string): Promise<T[]> {
    return this.rowsOrThrow(await this.getByClassWithStatus(classId));
  }

  /** One trial's rows through the trial index, or throw as getByShowOrThrow does (MYK9-1366). */
  async getByTrialOrThrow(trialId: string): Promise<T[]> {
    return this.rowsOrThrow(await this.getByTrialWithStatus(trialId));
  }

  private rowsOrThrow(result: ReplicatedReadResult<T>): T[] {
    if (!result.ok) {
      // Plain words for any screen that shows it; the table and the storage
      // error ride along as the cause for logging.
      // Named so a caller's server fallback can tell "the device could not read"
      // from any other throw (it must not serve server rows over writes this
      // device has not uploaded).
      throw Object.assign(new Error("This device couldn't read its saved show data. Try again."), {
        name: 'ReplicaReadError',
        cause: { table: this.tableName, error: result.error },
      });
    }
    return result.rows;
  }

  /**
   * Optimistic update with automatic retry on version conflicts
   *
   * Note: this has no production callers today, so its `written: false` branch
   * (MYK9-575) is exercised only by tests.
   */
  async optimisticUpdate(
    id: string,
    updateFn: (current: T) => T | Promise<T>,
    _maxRetries = MAX_OPTIMISTIC_UPDATE_RETRIES
  ): Promise<T> {
    return this.rowLocks.withRowLock(id, async () => {
      const db = await this.init();
      const existingRow = (await db.get(REPLICATION_STORES.REPLICATED_TABLES, [
        this.tableName,
        id,
      ])) as ReplicatedRow<T> | undefined;

      if (!existingRow) {
        throw new Error(`[${this.tableName}] Row ${id} not found for optimistic update`);
      }

      const currentVersion = existingRow.version;
      const currentData = existingRow.data;

      const updatedData = await updateFn(currentData);
      const result = await this.set(id, updatedData, true, currentVersion);
      if (!result.written) {
        // The pre-check above proves the row existed, so this is an anomaly —
        // report what the store actually holds rather than the value we failed
        // to write (MYK9-575).
        this.logger.warn(
          `[${this.tableName}] Optimistic update for ${id} stored nothing (${result.reason})`
        );
        return currentData;
      }

      this.logger.log(`[${this.tableName}] Optimistic update succeeded for ${id}`);
      return updatedData;
    });
  }

  // ========================================
  // DELEGATED METHODS (to extracted managers)
  // ========================================

  // --- Batch Operations ---

  /**
   * Downloaded (clean) rows. On an account-owned table they are written as the
   * `ownerAuthUserId` account: the sync passes the account it captured before
   * its fetch; any other caller writes as the signed-in account.
   */
  async batchSet(
    items: T[],
    serverVersions?: Map<string, number>,
    ownerAuthUserId?: string,
    versionsAtFetch?: ReadonlyMap<string, number>
  ): Promise<void> {
    return this.batchManager.batchSet(
      items,
      serverVersions,
      await this.rowOwnerFor(ownerAuthUserId),
      versionsAtFetch
    );
  }

  /** For the sync engine: see ReplicatedTableBatchManager.cleanServerVersions. */
  async cleanServerVersions(ids: Iterable<string>): Promise<Map<string, number>> {
    return this.batchManager.cleanServerVersions(ids);
  }

  async batchSetChunked(
    items: T[],
    chunkSize?: number,
    serverVersions?: Map<string, number>,
    ownerAuthUserId?: string
  ): Promise<void> {
    return this.batchManager.batchSetChunked(
      items,
      chunkSize,
      serverVersions,
      await this.rowOwnerFor(ownerAuthUserId)
    );
  }

  async batchDelete(ids: string[], by?: SyncDeleteAuthority): Promise<void> {
    return this.batchManager.batchDelete(ids, by);
  }

  /**
   * Atomically delete the rows with no unsynced local work (dirty, `_localOnly`,
   * pending or failed mutation); the check and delete share one IndexedDB
   * transaction, so another tab cannot dirty a row in between (MYK9-922).
   */
  async deleteRowsIfClean(
    ids: Iterable<string>,
    remoteVersions?: ReadonlyMap<string, number>,
    by?: SyncDeleteAuthority
  ): Promise<{ deleted: string[]; kept: string[] }> {
    return this.batchManager.deleteRowsIfClean(ids, remoteVersions, by);
  }

  /** One-time repair for rows stuck at a `'pending'` data flag (MYK9-1055). */
  async repairStuckPendingFlags<TRemote>(
    adapter: StuckRepairAdapter<TRemote, T>
  ): Promise<RepairStuckPendingFlagsResult> {
    return this.batchManager.repairStuckPendingFlags(adapter);
  }

  async clearCache(by?: SyncDeleteAuthority): Promise<void> {
    if (!(await this.batchManager.clearCache(by))) return;

    // Also reset sync metadata so next sync does a full fetch. `scopes: {}` clears
    // every per-scope watermark too, so a scoped sync after clearCache re-fetches
    // from epoch rather than reading a stale scoped watermark.
    await this.cacheManager.updateSyncMetadata(
      {
        lastFullSyncAt: 0,
        lastIncrementalSyncAt: 0,
        totalRows: 0,
        syncStatus: 'idle',
        errorMessage: undefined,
        scopes: {},
      },
      { scopeSyncedBy: null }
    );
    this.logger.log(`[${this.tableName}] Sync metadata reset`);
  }

  // ========================================
  // STALE ENTRY DETECTION
  // ========================================

  async getAllLocalIds(): Promise<Set<string>> {
    return this.queryManager.getAllLocalIds(await this.visibleRows());
  }

  /**
   * The syncing account's own rows with explicit read status (MYK9-1250). Stale
   * cleanup computes what to keep from THIS, never from the ambient account.
   */
  async getAllWithStatusOwnedBy(ownerAuthUserId: string): Promise<ReplicatedReadResult<T>> {
    return this.presentResult(
      await this.queryManager.getAllWithStatus(undefined, ownedBy(ownerAuthUserId))
    );
  }

  /**
   * `ownerAuthUserId` pins the rows considered to that account's (MYK9-1250).
   * The sync passes the account whose server response proved the rows absent;
   * the signed-in account is NOT consulted, so a session that switched while the
   * pass ran can never have its own cache selected for deletion. Without it, an
   * account-owned table falls back to the signed-in account.
   */
  async removeStaleEntries(
    serverIds: Set<string>,
    options: { syncedBefore?: number; ownerAuthUserId?: string; by: SyncDeleteAuthority }
  ): Promise<number> {
    // Only the syncing account's own rows are ever stale to it: another
    // account's cache must survive this account's sync (MYK9-1133). Settled
    // before the transaction opens, never inside it.
    const visible = options.ownerAuthUserId
      ? ownedBy(options.ownerAuthUserId)
      : await this.visibleRows();
    const db = await this.init();
    // Right before the transaction opens: a cancelled sync deletes nothing.
    if (options.by.aborted) return 0;
    const tx = db.transaction(REPLICATION_STORES.REPLICATED_TABLES, 'readwrite');
    const index = tx.store.index('tableName');
    const rows = ((await index.getAll(this.tableName)) as ReplicatedRow<T>[]).filter(
      row => !visible || visible(row as ReplicatedRow<never>)
    );

    let removedCount = 0;

    for (const row of rows.filter(row => row.isDirty)) {
      this.logger.log(`[${this.tableName}] Preserving dirty row ${row.id}`);
    }

    for (const row of selectStaleCleanRows(rows, serverIds, options)) {
      if (options.by.aborted) break;
      await tx.store.delete([row.tableName, row.id]);
      removedCount++;
      this.logger.log(`[${this.tableName}] Removed stale entry: ${row.id}`);
    }

    await tx.done;

    if (removedCount > 0) {
      this.logger.log(`[${this.tableName}] Removed ${removedCount} stale entries`);
      this.notifyListeners();
    }

    return removedCount;
  }

  // ========================================
  // ABSTRACT METHODS (to be implemented by subclasses)
  // ========================================

  /**
   * Sync with server (to be implemented by subclasses)
   */
  abstract sync(licenseKey: string, options?: Partial<SyncOptions>): Promise<SyncResult>;

  /**
   * Resolve conflicts (to be implemented by subclasses)
   */
  protected abstract resolveConflict(local: T, remote: T): T;
}
