import type { ReplicatedTable } from './core/ReplicatedTable';
import type { SyncResult } from './types';
import { repairStuckPendingFlagsOnce } from './core/repairStuckPendingFlags';
import { reconcileDirtyRemoteRow } from './reconcileDirtyRemoteRow';
import { anyRowNotOwnedBy, scopeStampDirective } from './rowOwnership';
import { describeError } from './error-message';
import { SyncCacheWriter } from './syncCacheWriter';
import { ABORTED_SYNC_MESSAGE, abortableWait } from './abortable';
import { abortReason } from './mutation-utils';
import { countCoveredRows, countServerBackedRows, getCoveredRemoteIds } from './replicaCoverage';
import { createExistingRowReader } from './existingRowReader';
import { WatermarkTracker, computeSince, planWatermark } from './syncWatermark';
import { scopeReaders } from './syncScopeReads';
import { checkShortReplica, recountRemoteRows, shortReplicaMessage } from './shortReplicaCheck';
export { countServerBackedRows };
import { overReplicaWatched, runStaleCleanup } from './syncStaleCleanup';
import { beginRemoteCountPass, coverageFell, emptyScopeIsKnownEmpty } from './remoteCountCadence';
import { isConflictSurfacingEnabled } from './conflictConfig';
import { planDeltaRead } from './changeProbeSkip';
import type {
  SyncScope,
  SyncReplicatedTableAdapter,
  SyncReplicatedTableOptions,
} from './syncReplicatedTable.types';
export type {
  SyncReplicatedTableOptions,
  SyncScope,
  RemoteFetchContext,
  RemoteRowCountContext,
  SyncReplicatedTableAdapter,
} from './syncReplicatedTable.types';

/** Self-heal: a full re-sync once the last is a day old (watermark drift, MYK9-1633). */
const DEFAULT_FULL_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;

export { configureConflictSurfacing, _resetConflictSurfacingForTests } from './conflictConfig';

export async function syncReplicatedTable<TRemote, TLocal extends { id: string }>(
  table: ReplicatedTable<TLocal>,
  adapter: SyncReplicatedTableAdapter<TRemote, TLocal>,
  scope: SyncScope = {},
  options: SyncReplicatedTableOptions = {}
): Promise<SyncResult> {
  const startedAt = Date.now();
  let rowsAffected = 0;
  let conflictsResolved = 0;
  let uploadError: string | undefined;
  // Ids handed to the bulk write: input to the one stamp decision at every ending.
  const writtenIds: string[] = [];
  let syncingAuthUserId: string | null = null;
  let accountOwned = false;

  // A download failure must not erase a prior upload failure (Codex review, P2).
  const failed = (operation: SyncResult['operation'], error: string): SyncResult => ({
    tableName: table.getTableName(),
    success: false,
    operation,
    rowsAffected,
    conflictsResolved,
    duration: Date.now() - startedAt,
    error,
    ...(uploadError ? { uploadError } : {}),
  });

  const { getLocalRowsForScope, getAllRowsForScope } = scopeReaders(table, adapter, scope);

  const signal = options.signal;
  const cache = new SyncCacheWriter(table, signal);
  // MYK9-1624: checked before every write, delete or stamp, so a cancelled sync
  // changes nothing after the fact, whatever its abandoned reads return later.
  const stopIfAborted = () => {
    if (signal?.aborted) throw abortReason(signal);
  };

  try {
    stopIfAborted();
    // MYK9-1055: once per table instance, heal rows a pre-MYK9-1050 build left stuck.
    await repairStuckPendingFlagsOnce(table, adapter);

    // Snapshot metadata BEFORE the 'syncing' write below, scoped to this sync's
    // scope.value so `since` is derived from the correct per-scope watermark. A
    // partial updateSyncMetadata does not preserve scope coverage metadata, so
    // reading after the status write would lose the prior counts needed to
    // detect an unexpected replica recovery.
    const metadata = await table.getSyncMetadata(scope.value);

    // MYK9-1133: on a table that keeps rows per account, the rows this sync
    // writes belong to the account that was signed in BEFORE the fetch. Without
    // a settled account nothing may be written (an ownerless row is invisible).
    accountOwned = table.usesAccountOwnedRows();
    syncingAuthUserId = accountOwned ? await table.getCurrentAuthUserId() : null;
    if (accountOwned && syncingAuthUserId === null) {
      throw new Error('The signed-in account could not be settled; nothing was applied.');
    }
    // A scope this account has not stamped is not known to be whole for it
    // (another account's, a pre-ownership cache, or never synced): download it
    // in full so every row is written, and owned, by this account.
    const scopeNotStampedByMe =
      accountOwned &&
      metadata?.totalRows !== undefined &&
      metadata.syncedByAuthUserId !== syncingAuthUserId;

    stopIfAborted();
    await table.updateSyncMetadata({ syncStatus: 'syncing', errorMessage: undefined });

    if (!options.skipMutationUpload && options.uploadPendingMutations) {
      // A crashed upload pass now rejects instead of masquerading as an empty
      // queue. Don't let that abort the download phase — dirty local rows are
      // protected from clobber by reconcileDirtyRow, and a fresh download is
      // exactly what a wedged client needs. But DON'T discard the failure: a
      // download-only success would otherwise read as fully healthy while
      // pending writes stay unsynced (Codex review, P2). Retain it on the
      // result via `uploadError` so callers can distinguish the two. The pass
      // already logged the error (this engine stays logger-free).
      try {
        await options.uploadPendingMutations();
      } catch (error) {
        uploadError = describeError(error);
      }
    }

    // MYK9-2579: one local read per scope, reused by line-of-sight callers that only
    // need the scope's ids at fetch time (the table-wide version read below, when no
    // account owns rows). Re-read on purpose, each through the scope index: the
    // emptiness proof (a concurrent sync may have filled the scope during the
    // fetch), stale cleanup, the post-write short-replica check and the over-replica
    // re-check (all run after this pass's own writes).
    const localRows = await getLocalRowsForScope();

    // Periodic self-heal. The server-authoritative watermark below removes the
    // systemic drop, but a *partially* stale replica (most rows present, a few
    // missing) would never re-run a full sync on its own — `forceFullSync` would
    // otherwise only fire on a fully empty replica. Force a full sync when the
    // last full sync is older than the staleness window. Guarded on `> 0` so a
    // never-full-synced table (lastFullSyncAt = 0) does NOT force-full every tick.
    const fullSyncIntervalMs = options.fullSyncIntervalMs ?? DEFAULT_FULL_SYNC_INTERVAL_MS;
    const lastFullSyncAt = metadata?.lastFullSyncAt || 0;
    const fullSyncStale = lastFullSyncAt > 0 && Date.now() - lastFullSyncAt > fullSyncIntervalMs;

    const forced =
      options.forceFullSync === true ||
      (localRows.length === 0 &&
        !emptyScopeIsKnownEmpty(0, metadata, accountOwned ? syncingAuthUserId : undefined)) ||
      scopeNotStampedByMe ||
      fullSyncStale;
    const fell = coverageFell(localRows, metadata?.expectedRemoteRows);
    stopIfAborted();
    const count = await abortableWait(
      beginRemoteCountPass(table, adapter, scope, forced || fell, signal),
      signal
    );
    const expectedRemoteRows =
      typeof count.rawCount === 'number' && Number.isFinite(count.rawCount) && count.rawCount >= 0
        ? Math.floor(count.rawCount)
        : undefined;
    // After the count: a DELETE that lands in between then reads short, never over.
    const pendingDeleteIds = await adapter.getPendingDeleteIds?.({ scope }).catch(() => undefined);

    // Compare the server count with the rows this device accounts for: never a
    // pending local create (MYK9-752), always a pending delete (MYK9-762).
    const partialReplica =
      expectedRemoteRows !== undefined &&
      countCoveredRows(localRows, pendingDeleteIds) < expectedRemoteRows;
    // More server-backed rows here than on the server: something was deleted
    // there. Only acted on when a full sync can clean it up (MYK9-775).
    const overReplica =
      overReplicaWatched(adapter) &&
      expectedRemoteRows !== undefined &&
      countServerBackedRows(localRows) > expectedRemoteRows;
    const forceFullSync = forced || partialReplica || overReplica;

    // Observability: a full sync triggered by an empty local replica that metadata
    // says previously held rows is an unexpected eviction/heal — the silent failure
    // mode this engine guards against. Prefer server coverage when available; the
    // local count is retained as a legacy fallback for older metadata.
    const recoveredFromEmptyReplica =
      localRows.length === 0 && (metadata?.expectedRemoteRows ?? metadata?.totalRows ?? 0) > 0;

    const since = computeSince(
      metadata?.lastIncrementalSyncAt,
      forceFullSync,
      options.incrementalBufferMs ?? 0
    );
    // MYK9-1633: how a full sync's write tells a restore from a race; MYK9-2507: foreign rows too.
    const versionsAtFetch = forceFullSync
      ? await table.cleanServerVersions(
          // Only an account-owned table can hold rows localRows leaves out (another account's);
          // it needs the all-accounts view, never localRows (a foreign row must yield, MYK9-2507).
          (accountOwned ? await getAllRowsForScope() : localRows).map(r => r.id)
        )
      : undefined;
    const fetchStartedAt = Date.now();
    // MYK9-3017: the pass's one "what changed?" probe may make this read unnecessary.
    const readPlan = await planDeltaRead(table, scope, metadata, forceFullSync, options, adapter);
    stopIfAborted();
    const fetchContext = { cache, scope, since, localRows, forceFullSync, signal };
    const remoteRows = readPlan.skip
      ? []
      : await abortableWait(adapter.fetchRemoteRows(fetchContext), signal);
    stopIfAborted();

    // The account must be the one that asked: rows fetched for another account
    // are never applied, and never written ownerless.
    if (accountOwned && (await table.getCurrentAuthUserId()) !== syncingAuthUserId) {
      throw new Error('The signed-in account changed during the sync; nothing was applied.');
    }

    const serverIds = new Set<string>();
    // A server row this sync could not apply because another account holds
    // unsent work on it: the download is not whole for this account.
    let skippedForeignUnsentRow = false;
    const heldBackIds = new Set<string>();
    const coveredServerIds = getCoveredRemoteIds(remoteRows, adapter);
    // Collect clean rows for a single bulk IDB transaction (batchSet perf path).
    const cleanRowsToCache: TLocal[] = [];
    // Rows another account (or nobody) owned that this download takes over: each
    // must be this account's after the write, or the download is not whole.
    const takenOverIds: string[] = [];
    const serverVersionMap = new Map<string, number>();

    // The max server `updated_at` observed this fetch, not the client clock, is the next watermark.
    const watermark = new WatermarkTracker();

    const remoteIds = remoteRows.map(r => String(adapter.getRemoteId(r)));
    const existingRowAt = createExistingRowReader(table, remoteIds);
    for (const [index, remote] of remoteRows.entries()) {
      const id = remoteIds[index]!;
      serverIds.add(id);
      watermark.observe(adapter.getRemoteUpdatedAt?.(remote));

      // Whoever owns it: another account's UNSENT row must be seen to be kept.
      const existing = await existingRowAt(index);
      const ownRow = !accountOwned || existing?.ownerAuthUserId === syncingAuthUserId;
      if (existing?.isDirty && !ownRow) {
        skippedForeignUnsentRow = true;
        heldBackIds.add(id);
        continue;
      }
      const remoteLocal = { ...adapter.toLocalRow(remote), id } as TLocal;
      const local = ownRow ? (existing?.data ?? null) : null;
      // Extract the server-side `version` column before toLocalRow() strips it.
      // Stored as serverVersion on the IDB row so the next offline UPDATE can
      // carry an OCC precondition (WHERE version = remoteServerVersion).
      const remoteServerVersion = (remote as Record<string, unknown>).version as number | undefined;

      if (adapter.shouldSkipRemoteRow?.(remote, { local })) {
        heldBackIds.add(id);
        continue;
      }

      if (existing?.isDirty) {
        // Phase 4: detect same-field collisions when the flag is on and we have a
        // clean base snapshot to diff against. If fields overlap → surface the
        // conflict; the row is held dirty and the user must reconcile. Non-overlapping
        // fields are reconciled below (merge untouched server fields + advance token).
        const surfaceConflicts = options.conflictSurfacingEnabled ?? isConflictSurfacingEnabled();
        if (surfaceConflicts && existing.baseData !== undefined) {
          // Same-field collision → marked for the user; otherwise untouched server
          // fields merge in and the OCC token (row and queue) advances.
          const outcome = await reconcileDirtyRemoteRow(table, adapter, {
            id,
            existing: { ...existing, baseData: existing.baseData },
            remoteLocal,
            remoteServerVersion,
          });
          if (outcome.conflict || outcome.changed) rowsAffected++;
          if (outcome.changed) conflictsResolved++;
          continue;
        }

        // Flag off OR no base snapshot to diff against: legacy behavior. Let an
        // adapter merge server-authoritative fields (last-write-wins); otherwise the
        // dirty row is preserved untouched until its pending mutation uploads. No OCC
        // token exists in this path (it is only captured when surfacing is on), so
        // there is nothing to advance.
        if (adapter.mergeDirtyRow) {
          const merged = adapter.mergeDirtyRow(existing.data, remoteLocal);
          await table.set(id, { ...merged, id } as TLocal, true);
          rowsAffected++;
          conflictsResolved++;
        }
        continue;
      }

      const nextRow = local
        ? (adapter.resolveConflict?.(local, remoteLocal) ?? remoteLocal)
        : remoteLocal;

      if (local) {
        conflictsResolved++;
      }

      // Bulk write; the server version lets the next offline UPDATE carry an OCC precondition.
      cleanRowsToCache.push({ ...nextRow, id } as TLocal);
      if (accountOwned && !ownRow && existing) takenOverIds.push(id);
      if (remoteServerVersion !== undefined) {
        serverVersionMap.set(id, remoteServerVersion);
      }
      rowsAffected++;
    }

    stopIfAborted();
    if (cleanRowsToCache.length > 0) {
      writtenIds.push(...cleanRowsToCache.map(r => r.id));
      await table.batchSet(
        cleanRowsToCache,
        serverVersionMap.size > 0 ? serverVersionMap : undefined,
        syncingAuthUserId ?? undefined,
        versionsAtFetch
      );
    }
    // The bulk write skips a row held at a newer server version (left foreign).
    const rowsLeftForeign = await anyRowNotOwnedBy(table, takenOverIds, syncingAuthUserId);

    // MYK9-880: a zero-row fetch is not proof of an empty scope. The count and
    // the fetch share one RLS, so an RLS gap returns 0 and 0 -- "complete".
    // Over a warm replica that needs independent proof; otherwise skip cleanup.
    const scopeEmptyIsProven = async (): Promise<boolean> => {
      if (serverIds.size > 0 || countServerBackedRows(await getAllRowsForScope()) === 0)
        return true;
      try {
        return (await adapter.verifyScopeEmpty?.({ scope })) === true;
      } catch {
        return false;
      }
    };

    // Stale cleanup deletes cached rows: the destructive step of a table sync.
    stopIfAborted();
    const cleanup = await runStaleCleanup({
      table,
      cache,
      adapter,
      scope,
      serverIds,
      accountOwned,
      syncingAuthUserId,
      forceFullSync,
      expectedRemoteRows,
      coveredCount: coveredServerIds.size,
      fetchStartedAt,
      scopeEmptyIsProven,
      getLocalRowsForScope,
    });
    rowsAffected += cleanup.removed;
    const staleCleanupCompleted = cleanup.completed;

    stopIfAborted();
    await adapter.afterSuccessfulSync?.({
      scope,
      serverIds,
      localRows,
      staleCleanupCompleted,
      cache,
    });

    // MYK9-2254: a full download short of the count fails; a counted whole pass re-arms.
    const afterRows = await getLocalRowsForScope();
    const shortCheck =
      expectedRemoteRows !== undefined
        ? await checkShortReplica({
            full: forceFullSync,
            tableName: table.getTableName(),
            scopeValue: scope.value,
            expectedRemoteRows,
            localRows: afterRows,
            pendingDeleteIds,
            deleteQueueUnreadable: pendingDeleteIds === undefined && !!adapter.getPendingDeleteIds,
            heldBackIds,
            coveredServerIds,
            recount: () => recountRemoteRows(adapter, scope, signal),
          })
        : undefined;
    const serverCount = shortCheck?.serverCount ?? expectedRemoteRows;
    const shortReplica = shortCheck?.short ?? null;
    // Whole for THIS account: the fetch covered the server's count, nothing was held back for another
    // account's unsent work, taken-over rows are its own, an empty answer was proven, same sign-in at both ends.
    let wholeDownload = false;
    if (accountOwned) {
      // A count skipped by the cadence proves nothing about completeness.
      const fetchComplete =
        serverCount === undefined ? !count.skipped : coveredServerIds.size >= serverCount;
      wholeDownload =
        fetchComplete &&
        !shortReplica &&
        !skippedForeignUnsentRow &&
        !rowsLeftForeign &&
        (serverIds.size > 0 || (await scopeEmptyIsProven())) &&
        (await table.getCurrentAuthUserId()) === syncingAuthUserId;
    }

    const planned = planWatermark(Boolean(adapter.getRemoteUpdatedAt), watermark);
    // MYK9-3198: a probe that answered about MORE rows than this read covers (an attended-shows
    // armband read) says "changed" for rows this read never sees. An empty read of the narrower set
    // (or one that only re-returns rows at or before the watermark, as the buffered read does) means
    // nothing it covers moved, so the watermark may move to the probe's server clock;
    // otherwise another show's newer row keeps every later probe at "changed" for good. The next
    // read still starts a buffer before it, so late commits are covered as for any other watermark.
    const probeAnswer = options.changeProbe;
    const moveToProbeClock =
      !readPlan.skip &&
      !forceFullSync &&
      probeAnswer?.changed === true &&
      (remoteRows.length === 0 || watermark.saw) &&
      watermark.max <= (metadata?.lastIncrementalSyncAt ?? 0) &&
      probeAnswer.watermark === metadata?.lastIncrementalSyncAt &&
      probeAnswer.serverNow > probeAnswer.watermark &&
      (await adapter.changeProbeCoversMoreThanRead?.()) === true;
    const advanceWatermark = planned.advanceWatermark || moveToProbeClock;
    const watermarkUpdate =
      moveToProbeClock && probeAnswer
        ? { lastIncrementalSyncAt: probeAnswer.serverNow }
        : planned.watermarkUpdate;

    const totalRows = afterRows.length;
    // A stale sync (the account changed) completes nothing, but still settles the stamp.
    if (accountOwned && (await table.getCurrentAuthUserId()) !== syncingAuthUserId) {
      await table.updateSyncMetadata(
        {},
        {
          scopeValue: scope.value,
          scopeSyncedBy: scopeStampDirective(writtenIds, syncingAuthUserId, false),
        }
      );
      return failed(
        forceFullSync ? 'full-sync' : 'incremental-sync',
        'The signed-in account changed during the sync; nothing was completed.'
      );
    }
    const scopeSyncedBy = accountOwned
      ? scopeStampDirective(writtenIds, syncingAuthUserId, wholeDownload, shortReplica !== null)
      : undefined;

    stopIfAborted();
    count.record(remoteRows.length, adapter.remotePageSize);

    await table.updateSyncMetadata(
      {
        ...watermarkUpdate,
        // Record full-sync completions so the 24h self-heal (above) has a baseline.
        ...(forceFullSync && !shortReplica ? { lastFullSyncAt: Date.now() } : {}),
        syncStatus: shortReplica ? 'error' : 'idle',
        errorMessage: shortReplica ? shortReplicaMessage(shortReplica) : undefined,
        conflictCount: conflictsResolved,
        totalRows,
        ...(serverCount !== undefined ? { expectedRemoteRows: serverCount } : {}),
      },
      {
        scopeValue: scope.value,
        advanceWatermarkMonotonically: advanceWatermark,
        ...(scopeSyncedBy !== undefined ? { scopeSyncedBy } : {}),
      }
    );

    if (shortReplica) {
      return { ...failed('full-sync', shortReplicaMessage(shortReplica)), shortReplica };
    }

    // An incremental fetch can hide a deletion behind an equal count (one row
    // deleted and one added since the last sync): the pre-fetch check saw the
    // counts agree. After merging the new row the device holds MORE than the
    // server counts, so run the full fetch and cleanup now, in this sync, rather
    // than leave the deleted row until the next one (MYK9-775, Codex P2).
    // Bounded: the re-run is already a full sync, so it cannot recurse.
    if (
      overReplicaWatched(adapter) &&
      !forceFullSync &&
      expectedRemoteRows !== undefined &&
      countServerBackedRows(await getLocalRowsForScope()) > expectedRemoteRows
    ) {
      const full = await syncReplicatedTable(table, adapter, scope, {
        ...options,
        forceFullSync: true,
        skipMutationUpload: true,
      });
      // One sync to the caller: keep this pass's work and any upload failure
      // (the re-run skips the upload, so it cannot report one itself).
      return {
        ...full,
        rowsAffected: rowsAffected + full.rowsAffected,
        conflictsResolved: conflictsResolved + (full.conflictsResolved ?? 0),
        duration: Date.now() - startedAt,
        ...(uploadError ? { uploadError } : {}),
      };
    }

    readPlan.recordCompleted();
    return {
      tableName: table.getTableName(),
      success: true,
      operation: forceFullSync ? 'full-sync' : 'incremental-sync',
      rowsAffected,
      conflictsResolved,
      duration: Date.now() - startedAt,
      since,
      recoveredFromEmptyReplica,
      ...(uploadError ? { uploadError } : {}),
    };
  } catch (error) {
    if (signal?.aborted) {
      // Cancelled, not failed: idle, worded so isAbortSyncError recognises it.
      await table.updateSyncMetadata({ syncStatus: 'idle', errorMessage: undefined });
      return failed(options.forceFullSync ? 'full-sync' : 'incremental-sync', ABORTED_SYNC_MESSAGE);
    }
    const message = describeError(error);
    const stampOnFailure = accountOwned
      ? scopeStampDirective(writtenIds, syncingAuthUserId, false)
      : undefined;
    await table.updateSyncMetadata(
      { syncStatus: 'error', errorMessage: message },
      stampOnFailure ? { scopeValue: scope.value, scopeSyncedBy: stampOnFailure } : undefined
    );

    return failed(options.forceFullSync ? 'full-sync' : 'incremental-sync', message);
  }
}
