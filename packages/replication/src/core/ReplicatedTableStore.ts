/**
 * The replicated table's storage layer: its IndexedDB rows, the per-account view of them,
 * cache and quota management, listeners and sync metadata. The layers above add the
 * mutation-queue link, writes and conflict reconcile; ReplicatedTable adds the reads and
 * is the class every table extends (MYK9-2423 split from ReplicatedTable.ts).
 */

import type { IDBPDatabase, IDBPObjectStore } from 'idb';
import type { ReplicatedRow, SyncMetadata, CacheStats, ReplicatedReadResult } from '../types';
import type { Logger, ReplicatedTableDependencies } from '../dependencies';
import { noopLogger } from '../dependencies';
import type { MutationManager } from '../MutationManager';

import { databaseManager, REPLICATION_STORES, trackTransaction } from './DatabaseManager';
import {
  ReplicatedTableCacheManager,
  type ReplicatedTableSubscriptionOptions,
} from './ReplicatedTableCache';
import { ReplicatedTableBatchManager } from './ReplicatedTableBatch';
import { ReplicatedTableQueryManager, type RowVisibility } from './ReplicatedTableQuery';
import { RowLockRegistry } from './RowLockRegistry';
import type { ScopeStampDirective } from './scopeStamp';
import { readRowsReadonly } from './readRowsReadonly';
import { type ColdInsertGuardMode } from './coldInsertGuard';

/**
 * Fraction of a table's current footprint to retain when relieving storage
 * quota pressure — evict roughly the remaining 30% (oldest/least-used first).
 */
const QUOTA_EVICTION_RETAIN_FRACTION = 0.7;
export abstract class ReplicatedTableStore<T extends { id: string }> {
  /** Every read with its local-read status; ReplicatedTable implements it (the cache manager reads through it). */
  abstract getAllWithStatus(licenseKey?: string): Promise<ReplicatedReadResult<T>>;

  protected db: IDBPDatabase | null = null;

  /** Injected dependencies */
  protected readonly logger: Logger;

  /** Extracted cache manager */
  protected cacheManager: ReplicatedTableCacheManager<T>;

  /** Extracted batch manager */
  protected batchManager: ReplicatedTableBatchManager<T>;

  /** Extracted row lock registry */
  protected rowLocks: RowLockRegistry;

  /** Extracted query manager */
  protected queryManager: ReplicatedTableQueryManager<T>;

  constructor(
    protected tableName: string,
    dependencies: ReplicatedTableDependencies = {}
  ) {
    // Inject dependencies with defaults
    this.logger = dependencies.logger ?? noopLogger;
    // Initialize extracted managers
    this.cacheManager = new ReplicatedTableCacheManager<T>(
      tableName,
      this.logger,
      () => this.init(),
      () => this.getAllWithStatus()
    );

    this.batchManager = new ReplicatedTableBatchManager<T>(
      tableName,
      this.logger,
      () => this.init(),
      () => this.notifyListeners(),
      () => this.relieveQuota(),
      id => this.acceptsRemoteRow(id)
    );

    this.queryManager = new ReplicatedTableQueryManager<T>(tableName, this.logger, () =>
      this.init()
    );

    this.rowLocks = new RowLockRegistry();
  }

  // ========================================
  // MUTATION MANAGER
  // ========================================

  /** MutationManager reference (set by app at startup) */
  protected mutationManager: MutationManager | null = null;
  /** Locks acquired before dirty cache writes are released after queueing. */
  protected readonly pendingWriteLocks = new Map<string, Array<() => void>>();
  /**
   * The revision each dirty write produced, waiting for its queueMutation to
   * stamp it as `rowRevision` (MYK9-1076). FIFO per row, the same pairing as
   * pendingWriteLocks. A dirty write that never queues leaves an older entry
   * behind, which can only make a later stamp too old: that blocks a revert,
   * it never allows a wrong one.
   */
  protected readonly pendingWriteRevisions = new Map<string, number[]>();

  /**
   * Opt in to putting a row back to its last known server state when the user
   * discards its failed UPDATE or DELETE (MYK9-1076, revertDiscardedRowWrite).
   * Off by default. Opted in: dogs (MYK9-1076) and entries (MYK9-1922).
   */
  protected readonly revertsOnDiscard: boolean = false;
  /** Rows whose mutation was queued first with deferUpload=true. */
  protected readonly deferredMutationRows = new Map<string, number>();
  /** Queue locks retained until the dependent deferred dirty writes complete. */
  protected readonly deferredWriteLocks = new Map<string, Array<() => void>>();

  protected unregisterRowRefetcher: (() => void) | undefined;
  protected unregisterWrittenOverlay: (() => void) | undefined;
  protected unregisterOwnerTransfer: (() => void) | undefined;
  protected unregisterDiscardReverter: (() => void) | undefined;

  // ========================================
  // PUBLIC ACCESSORS
  // ========================================

  /**
   * Get the table name
   */
  public getTableName(): string {
    return this.tableName;
  }

  // ========================================
  // DATABASE INITIALIZATION
  // ========================================

  /**
   * Initialize IndexedDB connection
   * SINGLETON PATTERN: All tables share the same DB instance
   */
  protected async init(): Promise<IDBPDatabase> {
    this.db = await databaseManager.getDatabase(this.tableName);
    return this.db;
  }

  /**
   * Transaction wrapper that tracks active transactions
   */
  protected async runTransaction<R>(
    storeName: string,
    mode: IDBTransactionMode,
    callback: (store: IDBPObjectStore<unknown, [string], string, IDBTransactionMode>) => Promise<R>
  ): Promise<R> {
    const db = await this.init();

    const txPromise = (async () => {
      const tx = db.transaction(storeName, mode);
      const result = await callback(tx.objectStore(storeName));
      await tx.done;
      return result;
    })();

    const voidPromise = txPromise.then(
      () => {},
      () => {}
    ) as Promise<void>;
    trackTransaction(voidPromise);

    return txPromise;
  }

  // ========================================
  // CORE CRUD OPERATIONS
  // ========================================

  /**
   * Get single row by ID
   */
  async get(id: string): Promise<T | null> {
    const row = await this.getReplicatedRow(id);
    if (!row) return null;
    return row.data;
  }

  /**
   * Get the replicated row wrapper for an ID.
   * Used by package-level sync workflows that need cache metadata such as
   * dirty state without relying on app-specific fields.
   */
  async getReplicatedRow(id: string): Promise<ReplicatedRow<T> | null> {
    const row = await this.getReplicatedRowIncludingOtherAccounts(id);
    if (!row) return null;
    const visible = await this.visibleRows();
    return !visible || visible(row as ReplicatedRow<never>) ? row : null;
  }

  /**
   * Whether this table keeps rows per account (MYK9-1133). Such a table stores
   * each row's `ownerAuthUserId` and every reader sees only its own account's
   * rows, so a replica left by one account is invisible to the next. Default
   * off: a table that does not opt in is unchanged.
   */
  usesAccountOwnedRows(): boolean {
    return false;
  }

  /**
   * Which stored rows a reader may return: all of them, or only the signed-in
   * account's. An account that cannot be settled sees none. The ONE place a read
   * is narrowed; every collection reader and `getReplicatedRow` goes through it.
   */
  protected async visibleRows(): Promise<RowVisibility | undefined> {
    if (!this.usesAccountOwnedRows()) return undefined;
    const current = await this.getCurrentAuthUserId();
    return row => current !== null && row.ownerAuthUserId === current;
  }

  /**
   * Several stored rows by id, whoever owns them, in one readonly transaction and
   * with no access-stat write: the sync download's lookup (MYK9-2578).
   */
  async getReplicatedRowsIncludingOtherAccounts(
    ids: readonly string[]
  ): Promise<Map<string, ReplicatedRow<T>>> {
    return readRowsReadonly<T>(await this.init(), this.tableName, ids);
  }

  /**
   * The stored row whoever owns it. For the sync engine and the cache's own
   * bookkeeping only (dirty detection, conflict code): a reader that returned
   * this would hand one account another's rows.
   */
  async getReplicatedRowIncludingOtherAccounts(id: string): Promise<ReplicatedRow<T> | null> {
    const db = await this.init();
    const normalizedId = String(id);
    const key = [this.tableName, normalizedId];

    const row = (await db.get(REPLICATION_STORES.REPLICATED_TABLES, key)) as
      ReplicatedRow<T> | undefined;

    if (!row) {
      this.logger.log(`[${this.tableName}] Cache miss for ID: ${normalizedId}`);
      return null;
    }

    // Update access tracking for LRU+LFU eviction. This is best-effort
    // metadata: a read must never fail (or emit an unhandled rejection)
    // because the access-stats write hit a full storage quota. Swallow any
    // write error and return the row we already read.
    //
    // CRITICAL: read AND write must share a single readwrite transaction and
    // re-read the CURRENT row inside it, then bump ONLY the access-stat fields.
    // The original split-tx version read the row here, then put() the whole
    // stale copy back in a separate auto-commit tx — so a concurrent
    // set(..., isDirty=true) (a score save) committing in between was silently
    // clobbered: dirty flag and new value reverted, and the next pull replaced
    // it with server data. This is the same race PR #351 fixed in
    // markAsSynced/reconcileDirtyRow; getReplicatedRow (the hottest read path,
    // also called at the top of the sync loop) was missed. See the July 2026
    // replication audit finding C3.
    try {
      const tx = db.transaction(REPLICATION_STORES.REPLICATED_TABLES, 'readwrite');
      const current = (await tx.store.get(key)) as ReplicatedRow<T> | undefined;
      if (current) {
        current.lastAccessedAt = Date.now();
        current.accessCount = (current.accessCount || 0) + 1;
        await tx.store.put(current);
      }
      await tx.done;
    } catch (error) {
      this.logger.warn(
        `[${this.tableName}] Access-tracking write failed for ${normalizedId} (non-fatal):`,
        error
      );
    }

    return row;
  }

  /**
   * Whether a downloaded (clean) row may be stored by {@link batchSet}, which
   * every sync download and row fetch goes through. Checked synchronously in
   * the write's own IndexedDB transaction, just before the put, so a decision
   * made after the server was read (for example: this row's delete was just
   * confirmed) cannot be overtaken by the write. Default: every row.
   */
  protected acceptsRemoteRow(_id: string): boolean {
    return true;
  }

  /**
   * Show-scoped tables override this so `set()` refuses a cold INSERT that the
   * caller did not opt into (MYK9-575). `null` = account-scoped, no guard.
   */
  protected coldInsertGuardMode(): ColdInsertGuardMode | null {
    return null;
  }

  /** The owner a write stamps on its rows: undefined on a table that keeps no owners. */
  protected async rowOwnerFor(explicit?: string): Promise<string | undefined> {
    if (!this.usesAccountOwnedRows()) return undefined;
    return explicit ?? (await this.getCurrentAuthUserId()) ?? undefined;
  }

  // --- Cache Management ---

  subscribe(
    callback: (data: T[]) => void,
    options?: ReplicatedTableSubscriptionOptions
  ): () => void {
    return this.cacheManager.subscribe(callback, options);
  }

  protected async notifyListeners(): Promise<void> {
    return this.cacheManager.notifyListeners();
  }

  async estimateTotalSize(): Promise<number> {
    return this.cacheManager.estimateTotalSize();
  }

  async getCacheStats(): Promise<CacheStats> {
    return this.cacheManager.getCacheStats();
  }

  async evictLRU(targetSizeBytes: number): Promise<number> {
    return this.cacheManager.evictLRU(targetSizeBytes);
  }

  /**
   * Free local cache space in response to storage-quota pressure by evicting
   * the oldest/least-used ~30% of this table's footprint. Dirty/unsynced and
   * recently-touched rows are always protected (see {@link evictLRU}), so this
   * never drops pending offline mutations. Returns the number of rows evicted.
   *
   * SCOPE: per-table. All replicated tables share one IndexedDB object store
   * and the browser quota is global, so this reclaims space within the table
   * whose write overflowed — the common case, since bulk sync overflows on the
   * large table that grew. A genuine cross-table overflow (this table has no
   * evictable rows while another holds gigabytes of garbage) won't recover
   * here; that would need a store-wide evictor — tracked as a follow-up.
   */
  async relieveQuota(keepId?: string): Promise<number> {
    return this.cacheManager.evictRetainingFraction(QUOTA_EVICTION_RETAIN_FRACTION, keepId);
  }

  async getSyncMetadata(scopeValue?: string): Promise<SyncMetadata | null> {
    return this.cacheManager.getSyncMetadata(scopeValue);
  }

  /**
   * {@link getSyncMetadata} that throws when the read fails or times out instead
   * of answering null, so a caller can tell "never synced" from "could not
   * tell" (MYK9-1133).
   */
  async getSyncMetadataOrThrow(scopeValue?: string): Promise<SyncMetadata | null> {
    return this.cacheManager.getSyncMetadataOrThrow(scopeValue);
  }

  async updateSyncMetadata(
    updates: Partial<SyncMetadata>,
    options?: {
      scopeValue?: string;
      advanceWatermarkMonotonically?: boolean;
      scopeSyncedBy?: string | null | ScopeStampDirective;
    }
  ): Promise<void> {
    return this.cacheManager.updateSyncMetadata(updates, options);
  }

  /**
   * The signed-in auth user, from the same source the mutation queue stamps its
   * owner with. Null when it cannot be settled (no manager wired, no session, or
   * an expired session that cannot refresh offline): callers treat null as its
   * own state, never as a match and never as "no rows" (MYK9-1133).
   */
  async getCurrentAuthUserId(): Promise<string | null> {
    return this.mutationManager ? this.mutationManager.resolveCurrentUserId() : null;
  }
}
