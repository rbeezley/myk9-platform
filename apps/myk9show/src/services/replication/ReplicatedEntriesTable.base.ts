/**
 * The entries replica's state, reads and row hooks, and the hydration of rows a server
 * function confirmed. The layers above add sync, offline writes and the online-only server
 * functions; ReplicatedEntriesTable is the class callers use (MYK9-2423 split).
 */
import { MOVE_UP_ENTRY_RPC } from './moveUpEntryRpc';
import {
  ReplicatedTable,
  type ColdInsertGuardMode,
  type MutationManager,
  type ReplicatedSetResult,
  type RowRefetchAdapter,
  type SyncResult,
} from '@myk9/replication';
import { logger } from '@myk9/core';
import { supabase } from '@/services/database/supabaseClient';
import { PendingDeletes } from './pendingDeletes';
import {
  entryToSupabaseRow,
  rowToEntry,
  type EntryRow,
  type ReplicatedEntry,
} from './ReplicatedEntriesTable.mapper';
import { COLD_ENTRY_ROW_SELECT } from './ReplicatedEntriesTable.coldReadColumns';
import { ENTRY_DIRTY_ROW_COMPARE_POLICY } from './entriesDirtyRowComparePolicy';
import { leftBeforeAcceptancePatch } from './ReplicatedEntriesTable.support';

export abstract class ReplicatedEntriesBase extends ReplicatedTable<ReplicatedEntry> {
  /** Rows are kept per signed-in account: another account's cache is invisible (MYK9-1133). */
  override usesAccountOwnedRows(): boolean {
    return true;
  }

  /** Most recent mutation ID from a create/update operation */
  protected _lastMutationId: string | null = null;
  protected _hasWarnedMissingShowScope = false;
  protected readonly _syncsByShow = new Map<
    string,
    { sync: Promise<SyncResult>; forced: boolean; signal?: AbortSignal }
  >();

  /**
   * IDs deleted locally this session. The download sync skips these
   * so it doesn't resurrect entries the user just deleted.
   */
  protected _deletedIds = new Map<string, number | null>();
  private entryMutationManager: MutationManager | null = null;

  /** Entries this device deleted and has queued, durable across restarts (MYK9-762). */
  readonly pendingDeletes = new PendingDeletes('entries');

  /**
   * Discarding a refused entry write (score, check-in, in-ring, status) puts the
   * row back to the server's copy, so the device stops showing a score the server
   * refused (MYK9-1922).
   */
  protected override readonly revertsOnDiscard = true;

  override setMutationManager(manager: MutationManager): void {
    super.setMutationManager(manager);
    this.entryMutationManager = manager;
    this.pendingDeletes.attach(manager);
  }

  /** A cold INSERT can be queued without a cached row on production devices. */
  async hasPendingWritesForShow(showId: string): Promise<boolean> {
    if (!this.entryMutationManager) return true;
    const mutations = await this.entryMutationManager.getPendingMutationsForTable('entries');
    for (const mutation of mutations) {
      const mutationShowId = mutation.data.show_id ?? mutation.data.showId;
      if (mutationShowId === showId) return true;
      if (mutationShowId == null) {
        const row = await this.get(mutation.rowId);
        if (!row?.showId || row.showId === showId) return true;
      }
    }
    return false;
  }

  /**
   * Which classes of a show hold a queued change (MYK9-3162). A change with no class it can be
   * tied to (a cold insert, a row not cached) counts against every class, never against none.
   * A move-up counts against both its old class and its destination, which has no local row yet.
   * One queue read, and one row lookup per entry however many writes it has queued.
   */
  async pendingClassesForShow(showId: string): Promise<{ all: boolean; classIds: Set<string> }> {
    const found = { all: false, classIds: new Set<string>() };
    if (!this.entryMutationManager) return { all: true, classIds: found.classIds };
    const mutations = await this.entryMutationManager.getPendingMutationsForTable('entries');
    // One read-only batch for every queued row (no per-write lookups, no access-tracking writes).
    const rows = await this.getReplicatedRowsIncludingOtherAccounts([
      ...new Set(mutations.map(mutation => mutation.rowId)),
    ]);
    for (const mutation of mutations) {
      const row = rows.get(mutation.rowId)?.data;
      const mutationShowId = mutation.data.show_id ?? mutation.data.showId ?? row?.showId;
      if (mutationShowId != null && mutationShowId !== showId) continue;
      // The class the entry is in now. A move-up's destination is added below; it never stands in
      // for an unknown source.
      const sources = [mutation.data.class_id, mutation.data.classId, row?.classId].filter(
        (value): value is string => typeof value === 'string' && value !== ''
      );
      if (sources.length === 0) found.all = true;
      for (const classId of sources) found.classIds.add(classId);
      const target = mutation.rpc?.args?.p_target_class_id;
      if (typeof target === 'string' && target !== '') found.classIds.add(target);
    }
    return found;
  }

  /**
   * Class changes this device has saved and the server has not taken, refused ones included
   * (Try again can still send them). The new class has no row here until then (MYK9-3726).
   * Null when the queue cannot be read yet.
   */
  async unsentMoveUps(): Promise<Array<{
    sourceEntryId: string;
    targetClassId: string;
    newEntryId: string;
  }> | null> {
    if (!this.entryMutationManager) return null;
    const [pending, failed] = await Promise.all([
      this.entryMutationManager.getPendingMutationsForTable('entries'),
      this.entryMutationManager.getFailedMutations(),
    ]);
    return [...pending, ...failed].flatMap(mutation =>
      mutation.rpc?.name === MOVE_UP_ENTRY_RPC
        ? [
            {
              sourceEntryId: String(mutation.rowId),
              targetClassId: String(mutation.rpc.args?.p_target_class_id),
              newEntryId: String(mutation.rpc.args?.p_new_entry_id),
            },
          ]
        : []
    );
  }

  /**
   * Classes of a show (other than `skip`) holding a row that is dirty, local-only or has a refused
   * upload, found with one read of the failed queue and one read-only batch of rows
   * (MYK9-3162). Entries with a queued change are covered by pendingClassesForShow.
   */
  async unsyncedClassIdsForShow(
    showId: string,
    skip: ReadonlySet<string> = new Set()
  ): Promise<Set<string>> {
    const entries = (await this.getEntriesByShow(showId)).filter(
      entry => entry.classId && !skip.has(entry.classId)
    );
    const classIds = new Set<string>();
    if (entries.length === 0) return classIds;
    const failed = this.entryMutationManager
      ? await this.entryMutationManager.getFailedMutations()
      : [];
    const failedIds = new Set(
      failed.filter(m => m.tableName === 'entries').map(m => String(m.rowId))
    );
    const rows = await this.getReplicatedRowsIncludingOtherAccounts(entries.map(entry => entry.id));
    for (const entry of entries) {
      const row = rows.get(entry.id);
      const data = row?.data as { _localOnly?: unknown } | null | undefined;
      if (failedIds.has(entry.id) || row?.isDirty || data?._localOnly === true) {
        if (entry.classId) classIds.add(entry.classId);
      }
    }
    return classIds;
  }

  /** Get the mutation ID from the last create/update operation */
  get lastMutationId(): string | null {
    return this._lastMutationId;
  }

  protected override rebuildUpdatePayload(entry: ReplicatedEntry): Record<string, unknown> {
    return entryToSupabaseRow(entry);
  }

  protected override presentRows(rows: ReplicatedEntry[]): ReplicatedEntry[] {
    return rows.filter(row => !this._deletedIds.has(row.id));
  }

  /**
   * MYK9-575: `entries` replicates PER SHOW, so a single-row INSERT from an
   * account-level surface (/my-entries, /exhibitor/entries) makes the store
   * non-empty and an unscoped read returns that one row as the whole dataset.
   * `set()` therefore refuses an INSERT unless the caller names its reason via
   * `allowColdInsert`; the sync download writes through `batchSet` and is
   * unaffected.
   *
   * Loud in dev/test, quiet in production: a refusal must never crash a
   * show-day write. The queued server mutation still uploads; only the local
   * cache row is skipped, which is the safe side (the account read keeps
   * falling through to PostgREST).
   */
  protected override coldInsertGuardMode(): ColdInsertGuardMode | null {
    return import.meta.env.DEV || import.meta.env.MODE === 'test' ? 'throw' : 'skip';
  }

  /**
   * `set()` can legitimately store NOTHING — a refused cold INSERT in
   * production `skip` mode (MYK9-575), or a dirty row preserved against a clean
   * server value. Never let a caller report such a write as stored. The queued
   * server mutation is the authoritative half and still uploads; only the
   * optimistic local row is missing, and the next per-show sync restores it.
   *
   * @returns true when the local cache row was actually written.
   */
  protected reportSetResult(entryId: string, result: ReplicatedSetResult): boolean {
    if (result.written) return true;
    logger.warn(
      `[${this.getTableName()}] Local cache write skipped for ${entryId} (${result.reason}); ` +
        'any queued server mutation still applies'
    );
    return false;
  }

  /**
   * Reads rows by id the way `sync` does (the same authenticated result view),
   * so a full-row UPDATE rejected for a stale OCC token can re-fetch its row and
   * rebase or surface (MYK9-771). Ringside scoring goes through the
   * ringside_update_entry RPC and never takes this path.
   */
  protected override getRowRefetchAdapter(): RowRefetchAdapter<EntryRow, ReplicatedEntry> {
    return {
      fetchRowsById: async ids => {
        const { data, error } = await supabase
          .from('view_authenticated_entry_results_replication')
          .select('*')
          .in('id', ids);
        if (error) throw new Error(`Entries refresh failed: ${error.message}`);
        return (data ?? []) as unknown as EntryRow[];
      },
      getRemoteId: remote => String(remote.id),
      toLocalRow: rowToEntry,
      // An acknowledged write moves the row's merge base forward through this (MYK9-1220).
      toRemoteRow: entry => entryToSupabaseRow(entry),
      // After a non-conflicting dirty sync-down reconciles a row, a queued full-row
      // direct UPDATE (updateStatus/updateEntry) must be refreshed to the merged
      // payload so advancing its OCC token doesn't clobber server-changed untouched
      // fields (e.g. final_placement bumped by the recalc trigger). RPC writes carry
      // a delta and don't need this.
      rebuildUpdatePayload: entry => entryToSupabaseRow(entry),
      // Sync and the by-id refetch both read this adapter, so both compare null and
      // undefined as one value (MYK9-1236).
      dirtyRowComparePolicy: ENTRY_DIRTY_ROW_COMPARE_POLICY,
    };
  }

  /**
   * Conflict resolution for entries.
   * Only clean rows reach here: `syncReplicatedTable` holds a dirty row (a
   * write whose mutation has not uploaded) back before calling it. So the
   * server row wins. Do NOT test the data-level `_syncStatus` here: it is a
   * display hint that older builds left 'pending' after the upload was
   * acknowledged, and honouring it pinned the local row over the server's
   * recalculated placements forever (MYK9-1050).
   */
  protected resolveConflict(_local: ReplicatedEntry, remote: ReplicatedEntry): ReplicatedEntry {
    return remote;
  }

  /**
   * Get entries by class ID, through the class index (MYK9-1366)
   */
  async getEntriesByClass(classId: string): Promise<ReplicatedEntry[]> {
    return this.getByClassOrThrow(classId);
  }

  /**
   * Get entries by show ID, through the show index (MYK9-792)
   */
  async getEntriesByShow(showId: string): Promise<ReplicatedEntry[]> {
    return this.getByShowOrThrow(showId);
  }

  /**
   * MYK9-1521: whether the show holds a row the full-sync cleanup may remove.
   * Rows with unsynced local work (dirty, local-only or queued) are kept by that
   * cleanup, so they never count. An unreadable queue counts as "nothing to purge".
   */
  protected async hasPurgeableEntries(showId: string): Promise<boolean> {
    try {
      for (const entry of await this.getEntriesByShow(showId)) {
        if (!(await this.hasUnsyncedLocalWork(entry.id))) return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  /**
   * Get entries by armband number
   */
  async getEntriesByArmband(armband: string): Promise<ReplicatedEntry[]> {
    const all = await this.getAllOrThrow();
    return all.filter(e => e.armband === armband);
  }

  /**
   * Get entry by ID
   */
  async getEntryById(entryId: string): Promise<ReplicatedEntry | null> {
    return this.get(entryId);
  }

  /** The scored row's durable upload state; a local cache write alone is not an acknowledgement. */
  async getScoreUploadState(entryId: string): Promise<'pending' | 'failed' | 'uploaded'> {
    if (!this.entryMutationManager || !(await this.get(entryId))) return 'pending';
    const failed = await this.entryMutationManager.getFailedMutations();
    if (failed.some(m => m.tableName === 'entries' && String(m.rowId) === entryId)) {
      return 'failed';
    }
    return (await this.hasUnsyncedLocalWork(entryId)) ? 'pending' : 'uploaded';
  }

  /** Read through the same authenticated result view as replication, without changing the cache. */
  async readScoreFromServer(entryId: string): Promise<ReplicatedEntry | null> {
    const rows = await this.getRowRefetchAdapter().fetchRowsById([entryId]);
    const row = rows.find(candidate => String(candidate.id) === entryId);
    return row ? rowToEntry(row) : null;
  }

  /**
   * Refresh both halves of a move from the replication view, CLEAN.
   *
   * One read for the pair, because the server committed them together. The
   * show-scoped rule (MYK9-573) is respected through `anchorWasCached`: if the
   * row this operation started from was not in the replica, this show is not
   * loaded here and writing either row back would make an account-scope read
   * treat them as the user's whole entry list.
   */
  protected async hydrateMovedPair(entryIds: string[], anchorWasCached: boolean): Promise<void> {
    if (entryIds.length === 0) return;
    if (!anchorWasCached) {
      logger.log(
        `[${this.getTableName()}] Move-up pair not written back — the show-scoped replica does not hold this show`
      );
      return;
    }
    await this.refreshServerChangedEntries(entryIds, {
      insert: 'always',
      reason: 'move-up pair confirmed by the server',
    });
  }

  /**
   * Store entries a server-side operation just committed (a move-up RPC; a wait
   * list offer or its withdrawal, MYK9-1001), CLEAN, read by id the way `sync`
   * reads them (`getRowRefetchAdapter().fetchRowsById`). Counts the app derives
   * from the replica (class capacity, the Waitlist tab's "Offer Spot") then
   * match the server without waiting for the next sync.
   *
   * A row this store does not hold yet is INSERTed only as `insert` allows:
   * `'always'` when the caller proved this show is loaded, `'if-show-loaded'`
   * to insert only when the store already holds rows of the row's show. The
   * show-scoped rule (MYK9-573/575) forbids seeding a show one row at a time.
   *
   * Best effort: the server change is COMMITTED; a failed read or write is
   * logged and the next sync brings the rows in.
   */
  async refreshServerChangedEntries(
    entryIds: readonly string[],
    options: { insert: 'always' | 'if-show-loaded'; reason: string }
  ): Promise<void> {
    if (entryIds.length === 0) return;
    try {
      const remotes = await this.getRowRefetchAdapter().fetchRowsById([...new Set(entryIds)]);
      for (const raw of remotes) {
        const row = raw as EntryRow & Record<string, unknown>;
        const id = String(row.id);
        // Never write a tombstone back into the cache. The view returns
        // soft-deleted rows to whoever OWNS or handles the dog
        // (`deleted_at IS NULL OR is_own_entry`), so a small-club secretary
        // moving their own dog up gets the removed row back — and `set`ting it
        // would undo the local delete this class performs by design, leaving
        // the dog live in two classes and inflating the target's capacity
        // count. `getEntriesByClass` filters nothing.
        if (row.deleted_at) {
          await this.delete(id);
          continue;
        }
        const entry = rowToEntry(raw);
        if (
          options.insert === 'if-show-loaded' &&
          !(await this.get(id)) &&
          !(entry.showId && (await this.getEntriesByShow(entry.showId)).length > 0)
        ) {
          continue;
        }
        this.reportSetResult(
          id,
          await this.set(id, entry, false, undefined, row.version as number | undefined, {
            allowColdInsert: options.reason,
          })
        );
      }
    } catch (readBackError) {
      logger.warn(`[${this.getTableName()}] Read-back failed (${options.reason})`, readBackError);
    }
  }

  protected async hydrateConfirmedRow(
    entryId: string,
    wasCached: boolean,
    newVersion?: number,
    // MYK9-632: the status the server just committed. The read-back below is the
    // normal path, but when it fails this is the ONLY thing that keeps a pull
    // from being cached as a withdrawal.
    confirmedStatus: string = 'withdrawn'
  ): Promise<void> {
    if (!wasCached) {
      logger.log(
        `[${this.getTableName()}] Entry ${entryId} was not in the show-scoped replica; ` +
          'skipping the post-withdrawal cache write so an account-scope read still falls through'
      );
      return;
    }

    try {
      const { data, error } = await supabase
        .from('view_authenticated_entry_results_replication')
        .select(COLD_ENTRY_ROW_SELECT)
        .eq('id', entryId)
        .maybeSingle();
      if (!error && data) {
        // Re-checked HERE as well as before the RPC: an eviction DURING the
        // call would otherwise let this INSERT the row straight back.
        if (!(await this.get(entryId))) return;
        const row = data as unknown as EntryRow;
        const serverVersion =
          ((row as Record<string, unknown>).version as number | undefined) ?? newVersion;
        this.reportSetResult(
          entryId,
          await this.set(entryId, rowToEntry(row), false, undefined, serverVersion)
        );
        return;
      }
    } catch (readBackError) {
      logger.warn(
        `[${this.getTableName()}] Withdrawal read-back failed for ${entryId}`,
        readBackError
      );
    }

    try {
      const cached = await this.get(entryId);
      if (!cached) return;
      this.reportSetResult(
        entryId,
        await this.set(
          entryId,
          {
            ...cached,
            entryStatus: confirmedStatus,
            entry_status: confirmedStatus,
            status: confirmedStatus,
            ...leftBeforeAcceptancePatch(cached, { entryStatus: confirmedStatus }),
          },
          false,
          undefined,
          newVersion
        )
      );
    } catch (writeError) {
      // The server change is already COMMITTED; this is only a cache refresh, so a
      // store read or write failure is swallowed too (MYK9-749). An eviction between the `get` above and the transaction turns the write
      // into a cold INSERT, which the MYK9-575 guard refuses (loudly in dev) —
      // and refusing is correct here, so swallow it rather than fail a
      // withdrawal that succeeded.
      logger.warn(
        `[${this.getTableName()}] Post-withdrawal cache write skipped for ${entryId}`,
        writeError
      );
    }
  }

  /**
   * Undo of a server soft-delete (restore_entry): stop guarding the row, so the
   * next download brings it back even if its version did not move past the one
   * recorded at delete time.
   */
  forgetServerDeletion(entryId: string): void {
    this._deletedIds.delete(entryId);
  }

  /**
   * The server soft-deleted this entry: guard racing downloads and evict the
   * row. A row that holds local work at this moment (dirty, local-only, or a
   * pending or failed mutation, e.g. queued in another tab while the RPC ran) is
   * left alone, queue and all, for normal sync: the server's trigger refuses an
   * upload under a deleted parent and the replication layer reports it, which
   * beats silently dropping the user's edit.
   */
  async acknowledgeServerDeletion(entryId: string, deletedVersion: number): Promise<void> {
    if (await this.hasUnsyncedLocalWork(entryId)) return;
    this._deletedIds.set(entryId, deletedVersion);
    await this.delete(entryId);
  }
}
