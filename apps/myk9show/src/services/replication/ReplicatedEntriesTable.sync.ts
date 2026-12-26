/**
 * Entries replica sync: per-show download, coalescing and the receipt
 * reference refresh (MYK9-2423 split from ReplicatedEntriesTable.ts).
 */
import { pageEndsRead } from './pagerServerLimit';
import {
  syncReplicatedTable,
  parseUpdatedAtMs,
  REPLICATION_INCREMENTAL_BUFFER_MS_HIGH_CHURN,
  abortableWait,
  abortReason,
  type SyncReplicatedTableAdapter,
  type SyncOptions,
  type SyncResult,
} from '@myk9/replication';
import { logger } from '@myk9/core';
import { supabase } from './supabaseBackground';
import { verifyEntriesScopeEmpty } from '@/services/database/entries/secretaryEmptyProof';
import { getSyncErrorMessage, isAbortSyncError } from './syncErrorUtils';
import { planEntriesRead } from './entriesChangedSince';
import { canReadEntriesDelta, readEntriesDeltaPage } from './entriesDeltaRead';
import { type EntryRow, type ReplicatedEntry } from './ReplicatedEntriesTable.mapper';
import {
  ENTRIES_REPLICATION_PAGE_SIZE,
  hasReceiptReferenceRefresh,
  markReceiptReferenceRefresh,
} from './ReplicatedEntriesTable.support';
import { ReplicatedEntriesBase } from './ReplicatedEntriesTable.base';

export abstract class ReplicatedEntriesSync extends ReplicatedEntriesBase {
  async sync(syncScopeId: string, options?: Partial<SyncOptions>): Promise<SyncResult> {
    const showScopeId = syncScopeId.trim();
    if (!showScopeId) {
      if (!this._hasWarnedMissingShowScope) {
        logger.warn(`[${this.getTableName()}] Skipping remote sync without show scope`);
        this._hasWarnedMissingShowScope = true;
      }
      return {
        tableName: this.getTableName(),
        success: true,
        operation: 'incremental-sync',
        rowsAffected: 0,
        duration: 0,
      };
    }

    // Background replication and report reads can request the same show together.
    // Share only the active operation; the next refresh must still contact the server.
    const running = this._syncsByShow.get(showScopeId);
    const forceFullSync = options?.forceFullSync === true;
    // A forced full sync must not be answered by an incremental one already
    // running (MYK9-752): wait that one out, then run its own. Anything shares
    // a forced run; only an ordinary call shares an ordinary one.
    // MYK9-1624: an operation whose owner cancelled it is winding down, never
    // joined: the caller waits it out and then runs its own. A joiner with its
    // own signal stops waiting when that signal aborts; the shared operation
    // is not the joiner's to cancel.
    const signal = options?.signal;
    const syncKeyArgs = [showScopeId, options] as const;
    if (running && !running.signal?.aborted && (running.forced || !forceFullSync)) {
      // A joiner never inherits the owner's cancellation: when the op it joined
      // ended because ITS owner's signal aborted, the joiner (not cancelled)
      // runs its own sync, forced-full included.
      const ownerSignal = running.signal;
      const shared = ownerSignal
        ? running.sync.then(
            result => (ownerSignal.aborted && !signal?.aborted ? this.rerun(syncKeyArgs) : result),
            error => {
              if (ownerSignal.aborted && !signal?.aborted) return this.rerun(syncKeyArgs);
              throw error;
            }
          )
        : running.sync;
      return signal ? abortableWait(shared, signal) : shared;
    }
    const start = () =>
      signal
        ? this.syncShow(showScopeId, forceFullSync, signal)
        : this.syncShow(showScopeId, forceFullSync);
    // Start at once when nothing is running, as before: only a forced sync
    // behind an ordinary one (or any call behind a cancelled one) waits.
    const waited = running ? abortableWait(running.sync.then(noop, noop), signal) : undefined;
    const sync = (waited ? waited.then(start) : start()).finally(() => {
      if (this._syncsByShow.get(showScopeId)?.sync === sync) this._syncsByShow.delete(showScopeId);
    });
    this._syncsByShow.set(showScopeId, {
      sync,
      forced: forceFullSync,
      ...(signal ? { signal } : {}),
    });
    return sync;
  }

  private rerun([showScopeId, options]: readonly [
    string,
    Partial<SyncOptions> | undefined,
  ]): Promise<SyncResult> {
    return this.sync(showScopeId, options);
  }

  /**
   * Settles once the sync of this show running now has settled, its scope's sync
   * metadata included; null when none is running. Starts nothing. For a reader
   * that stopped waiting on a bounded refresh (MYK9-1130): recording a scope as
   * synced notifies no listener, so the reader rechecks from here.
   */
  whenShowSyncSettles(showId: string): Promise<void> | null {
    return this._syncsByShow.get(showId.trim())?.sync.then(noop, noop) ?? null;
  }

  /** Runs the one-time reference refresh for each saved show this account has not had it for. */
  async refreshReceiptReferencesForUser(): Promise<void> {
    const accountId = await this.getCurrentAuthUserId();
    if (!accountId) return;
    // MYK9-774: getAll() on purpose — maintenance: [] refreshes nothing this
    // pass; receipts keep their current references until the next refresh.
    const localRows = await this.getAll();
    const showIds = new Set(
      localRows.map(row => row.showId).filter((showId): showId is string => Boolean(showId))
    );

    await Promise.all(
      [...showIds]
        .filter(showId => !hasReceiptReferenceRefresh(showId, accountId))
        .map(showId => this.sync(showId))
    );
  }

  private async syncShow(
    showScopeId: string,
    forceFullSync = false,
    signal?: AbortSignal
  ): Promise<SyncResult> {
    logger.log(`[${this.getTableName()}] Starting sync`);
    // MYK9-3607: recorded per auth account, the same answer on every start. An account that
    // cannot be settled forces and records nothing (the engine refuses that pass anyway).
    const accountId = await this.getCurrentAuthUserId();
    const needsReceiptReferenceRefresh =
      accountId !== null && !hasReceiptReferenceRefresh(showScopeId, accountId);
    let remoteRowCount: number | undefined;
    let receiptReferenceColumnObserved = false;
    const confirmedDeletionIds = new Set<string>();
    const restoredIds = new Set<string>();
    // MYK9-1369: the last view read is recorded only once the engine has applied
    // its rows; a read whose rows were never written must not license a skip.
    let recordViewRead = () => {};
    // MYK9-1521: set when this pass's probe said the caller may read none of the show.
    let probedNoAccess = false;

    const adapter: SyncReplicatedTableAdapter<EntryRow, ReplicatedEntry> = {
      ...this.getRowRefetchAdapter(),
      // The server counts a deleted entry until its queued DELETE uploads; it
      // is not a missing row, and must not force every sync full (MYK9-762).
      getPendingDeleteIds: () => this.pendingDeletes.coveredIds(showScopeId),
      remotePageSize: ENTRIES_REPLICATION_PAGE_SIZE,
      getRemoteRowCount: async () => {
        try {
          let countQuery = supabase
            .from('view_authenticated_entry_results_replication')
            .select('id', { count: 'exact', head: true })
            .eq('show_id', showScopeId);
          if (signal) countQuery = countQuery.abortSignal(signal);
          const { count, error } = await countQuery;

          if (error) {
            logger.warn(
              `[${showScopeId}] Entries coverage count unavailable; continuing sync`,
              'replication',
              { message: error.message }
            );
            return undefined;
          }

          remoteRowCount = count ?? 0;
          return remoteRowCount;
        } catch (error) {
          logger.warn(
            `[${showScopeId}] Entries coverage count unavailable; continuing sync`,
            'replication',
            { message: error instanceof Error ? error.message : String(error) }
          );
          return undefined;
        }
      },
      fetchRemoteRows: async ({ since, forceFullSync }) => {
        // MYK9-1369: a definite "nothing moved" skips the view's per-row build.
        const readWindow = {
          showId: showScopeId,
          since,
          forceFullSync,
          bufferMs: REPLICATION_INCREMENTAL_BUFFER_MS_HIGH_CHURN,
        };
        recordViewRead = () => {};
        probedNoAccess = false;
        const readPlan = await planEntriesRead(readWindow);
        probedNoAccess = readPlan.callerHasNoAccess;
        if (readPlan.skip) return [];
        const completed = (done: EntryRow[]) => {
          recordViewRead = readPlan.recordCompleted;
          return done;
        };
        // Filter by show_id if provided. In myK9Show this scope value is the Show ID.
        // Read through the authenticated result view instead of public.entries:
        // managers receive raw scored fields, while exhibitors only receive
        // their own entries with result columns nulled by the release cascade.
        // The view flattens dog display fields as dog_call_name/dog_breed.
        const rows: EntryRow[] = [];
        let cursorUpdatedAt: string | null = null;
        let cursorId: string | null = null;
        let previousPageLength = 0;

        // The view's own page: the read every full sync makes, and the fallback for the delta.
        const readViewPage = async (): Promise<EntryRow[]> => {
          let query = supabase.from('view_authenticated_entry_results_replication').select('*');

          if (cursorUpdatedAt && cursorId && typeof query.or === 'function') {
            query = query.or(
              `updated_at.gt.${cursorUpdatedAt},and(updated_at.eq.${cursorUpdatedAt},id.gt.${cursorId})`
            );
          } else {
            query = query.gt('updated_at', new Date(since).toISOString());
          }

          query = query.order('updated_at', { ascending: true });
          if (typeof query.order === 'function') {
            query = query.order('id', { ascending: true });
          }

          query = query.eq('show_id', showScopeId);
          // MYK9-1624: a cancelled sync stops paging and releases the request.
          if (signal) {
            if (signal.aborted) throw abortReason(signal);
            query = query.abortSignal(signal);
          }
          const response =
            typeof query.range === 'function'
              ? await query.range(0, ENTRIES_REPLICATION_PAGE_SIZE - 1)
              : await query;

          if (response.error) {
            throw new Error(`Entries refresh failed: ${response.error.message}`);
          }

          return (response.data ?? []) as unknown as EntryRow[];
        };
        // MYK9-3264: an incremental page comes from the delta function, which builds the view
        // only for the entries that moved. 'use-view' (no such function, unusable answer) drops
        // back to the view read for the rest of this pass, resuming at the same keyset.
        let useDelta = canReadEntriesDelta(since, forceFullSync);

        for (;;) {
          let deltaRows: EntryRow[] | undefined;
          if (useDelta) {
            if (signal?.aborted) throw abortReason(signal);
            const delta = await readEntriesDeltaPage({
              showId: showScopeId,
              since,
              cursor:
                cursorUpdatedAt && cursorId ? { updatedAt: cursorUpdatedAt, id: cursorId } : null,
              limit: ENTRIES_REPLICATION_PAGE_SIZE,
              ...(signal ? { signal } : {}),
            });
            if (delta.kind === 'rows') deltaRows = delta.rows as unknown as EntryRow[];
            else useDelta = false;
          }
          const pageRows = deltaRows ?? (await readViewPage());
          const pageEnd = pageRows[pageRows.length - 1];
          // A page ending on the row the cursor already sits on means the server
          // ignored the cursor: stop rather than loop (and never keep the repeat).
          if (
            pageEnd &&
            String(pageEnd.updated_at) === cursorUpdatedAt &&
            String(pageEnd.id) === cursorId
          ) {
            return completed(rows);
          }
          rows.push(...pageRows);
          if (
            pageRows.some(row =>
              Object.prototype.hasOwnProperty.call(row, 'registration_confirmation_number')
            )
          ) {
            receiptReferenceColumnObserved = true;
          }
          // Only an empty page ends the read (MYK9-2252): a lower hosted max_rows
          // returns short pages with more rows behind them.
          const lastRow = pageRows[pageRows.length - 1];
          if (!lastRow?.updated_at || !lastRow.id) return completed(rows);
          if (deltaRows) {
            // The delta function honours its own limit exactly, whatever PostgREST's row cap
            // is: a short page is the last, and its length says nothing about the server's cap,
            // so it never feeds the learned-limit rule below (MYK9-3264).
            if (pageRows.length < ENTRIES_REPLICATION_PAGE_SIZE) return completed(rows);
            previousPageLength = 0;
          } else {
            // A page shorter than a server limit already observed is the last (MYK9-3019).
            if (pageEndsRead(previousPageLength, pageRows.length, ENTRIES_REPLICATION_PAGE_SIZE))
              return completed(rows);
            previousPageLength = pageRows.length;
          }
          cursorUpdatedAt = String(lastRow.updated_at);
          cursorId = String(lastRow.id);
        }
      },
      getRemoteUpdatedAt: remote => parseUpdatedAtMs(remote.updated_at),
      filterLocalRows: (rows, scope) =>
        scope.value ? rows.filter(row => row.showId === scope.value) : rows,
      localScopeIndex: 'show',
      // A successful full show download is authoritative about missing rows;
      // the result view can hide secretary-deleted entries entirely. Scope the
      // cleanup above so entries cached for other shows survive this pass.
      cleanupStaleRowsOnFullSync: true,
      // The coverage count reads the same RLS-filtered view as the fetch, so an
      // RLS gap reads 0 of 0. A zero-row fetch over a warm replica only cleans
      // up when the manager-authorized SECURITY DEFINER count confirms the show
      // is empty; exhibitors and offline devices get false, so the replica is
      // kept (MYK9-880). MYK9-1476: or the server says the caller's role set
      // grants no access to the show (a just-revoked staff member).
      verifyScopeEmpty: () => verifyEntriesScopeEmpty(showScopeId),
      resolveConflict: (local, remote) => this.resolveConflict(local, remote),
      shouldSkipRemoteRow: remote => {
        const entryId = String(remote.id);
        const deletedVersion = this._deletedIds.get(entryId);
        const guarded = this._deletedIds.has(entryId);
        const remoteVersion = typeof remote.version === 'number' ? remote.version : null;
        const restored =
          guarded &&
          deletedVersion !== null &&
          deletedVersion !== undefined &&
          remoteVersion !== null &&
          remoteVersion > deletedVersion &&
          !remote.deleted_at;
        if (restored) restoredIds.add(entryId);
        if (guarded && remote.deleted_at) confirmedDeletionIds.add(entryId);
        const shouldSkip = guarded && !restored;
        if (shouldSkip) {
          logger.log(`[${this.getTableName()}] Skipping deleted entry ${entryId} during sync`);
        }
        return shouldSkip;
      },
      afterSuccessfulSync: async ({ serverIds, localRows, staleCleanupCompleted, cache }) => {
        const pendingCount = await this.getMutationPendingCount();
        for (const [id, deletedVersion] of this._deletedIds) {
          if (
            restoredIds.has(id) ||
            confirmedDeletionIds.has(id) ||
            (staleCleanupCompleted &&
              !serverIds.has(id) &&
              (deletedVersion !== null || pendingCount === 0) &&
              !(await this.get(id)))
          ) {
            this._deletedIds.delete(id);
          }
        }
        if (pendingCount > 0) {
          return;
        }

        for (const local of localRows) {
          if (local._localOnly && !serverIds.has(local.id)) {
            logger.log(`[${this.getTableName()}] Removing orphan local entry ${local.id}`);
            await cache.delete(local.id);
          }
        }
      },
    };

    const syncOptions = {
      forceFullSync: forceFullSync || needsReceiptReferenceRefresh,
      incrementalBufferMs: REPLICATION_INCREMENTAL_BUFFER_MS_HIGH_CHURN,
      ...(signal ? { signal } : {}),
    };
    let result = await syncReplicatedTable(this, adapter, { value: showScopeId }, syncOptions);
    // MYK9-1521: a caller revoked to zero reads no rows, so an incremental pass
    // sees nothing move and stale cleanup (full syncs only) would wait for the
    // count cadence. The probe has just said they hold no access: run the full
    // pass now so `verifyScopeEmpty` re-proves it and clears the show's rows.
    // Only while a row the cleanup may remove is left: rows with unsynced local
    // work survive it, so counting them would re-run this pass on every poll.
    if (result.success && probedNoAccess && (await this.hasPurgeableEntries(showScopeId))) {
      const purge = await syncReplicatedTable(
        this,
        adapter,
        { value: showScopeId },
        { ...syncOptions, forceFullSync: true, skipMutationUpload: true }
      );
      // One sync to the caller: keep the first pass's work and any upload failure,
      // as the engine's own full re-run does (the purge pass skips the upload).
      result = {
        ...purge,
        rowsAffected: result.rowsAffected + purge.rowsAffected,
        conflictsResolved: (result.conflictsResolved ?? 0) + (purge.conflictsResolved ?? 0),
        ...(result.uploadError ? { uploadError: result.uploadError } : {}),
      };
    }
    if (result.success) recordViewRead();

    if (
      needsReceiptReferenceRefresh &&
      result.success &&
      (receiptReferenceColumnObserved || remoteRowCount === 0) &&
      // An account that changed during the download read some pages as someone else.
      (await this.getCurrentAuthUserId()) === accountId
    ) {
      markReceiptReferenceRefresh(showScopeId, accountId);
    }

    if (!result.success && result.error && !isAbortSyncError(result.error)) {
      logger.error(`[${this.getTableName()}] Sync failed:`, result.error);
      return { ...result, error: getSyncErrorMessage(result.error) };
    }

    return result;
  }
}

function noop() {}
