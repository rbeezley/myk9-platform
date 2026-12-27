/**
 * The replicated table's reconcile layer: conflict marking, synced and remote-replaced
 * rows, dirty-row reconcile against the server, deletes and the user's conflict choice
 * (MYK9-2423 split from ReplicatedTable.ts).
 */

import type {
  ReplicatedRow,
  ReplicationConflictResolution,
  ReplicationConflictSnapshot,
} from '../types';

import { REPLICATION_STORES } from './DatabaseManager';
import { applyConflictSnapshot, buildRemoteReplacementRow } from './ReplicatedTableConflict';
import {
  buildReconciledDirtyRow,
  buildSyncedReplicatedRow,
  isOlderThanRow,
} from './ReplicatedTableRowState';
import {
  commitConflictChoice,
  conflictPromptFor,
  promptTokenOf,
  type ConflictPromptToken,
} from './commitConflictChoice';
import type { SyncDeleteAuthority } from './syncDeleteAuthority';
import { ReplicatedTableWrites } from './ReplicatedTableWrites';

export abstract class ReplicatedTableReconcile<
  T extends { id: string },
> extends ReplicatedTableWrites<T> {
  /** Returns the snapshot as stored; null if the version changed under us (row
   *  edited concurrently, or `remoteServerVersion` is older than the row's
   *  token: a stale snapshot either way, safe to ignore). */
  async markConflict(
    id: string,
    conflict: ReplicationConflictSnapshot<T>,
    remoteServerVersion?: number
  ): Promise<ReplicationConflictSnapshot<T> | null> {
    const db = await this.init();
    const normalizedId = String(id);
    const tx = db.transaction(REPLICATION_STORES.REPLICATED_TABLES, 'readwrite');
    const existingRow = (await tx.store.get([this.tableName, normalizedId])) as
      ReplicatedRow<T> | undefined;

    const conflictedRow = applyConflictSnapshot(existingRow, conflict, remoteServerVersion);
    if (!conflictedRow) {
      await tx.done;
      return null;
    }

    await tx.store.put(conflictedRow);
    await tx.done;

    this.notifyListeners();
    // The STORED snapshot: a prompt must carry the `detectedAt` a choice is checked against.
    return conflictedRow.conflict ?? null;
  }

  async replaceFromRemote(id: string, remoteData: T, remoteServerVersion?: number): Promise<void> {
    const db = await this.init();
    const normalizedId = String(id);
    const tx = db.transaction(REPLICATION_STORES.REPLICATED_TABLES, 'readwrite');
    const existingRow = (await tx.store.get([this.tableName, normalizedId])) as
      ReplicatedRow<T> | undefined;

    const row = buildRemoteReplacementRow({
      tableName: this.tableName,
      id: normalizedId,
      remoteData,
      existingRow,
      remoteServerVersion,
    });

    await tx.store.put(row);
    await tx.done;
    this.notifyListeners();
  }

  /**
   * Mark a previously-dirty row as synced after the server has confirmed
   * receipt of a locally-applied mutation through a side channel (e.g., a
   * direct submitScore() call that doesn't go through MutationManager).
   *
   * The natural `set(id, data, false)` path would be blocked by the dirty-row
   * guard at line 253 above — that guard exists to stop real-time pushes from
   * clobbering pending local mutations. Here we KNOW the server has the row's
   * current state, so the guard would be wrong; this method bypasses it via
   * a direct IDB put that preserves the existing data and version.
   *
   * No-ops if the row doesn't exist or is already clean (idempotent).
   *
   * @see project_scoring_sync_bug.md — added 2026-05-25 to close the
   *   "online happy-path leaves _syncStatus:'pending' forever" follow-up
   *   from PR #341. Without this, every subsequent replication pull takes
   *   the wasteful mergeDirtyRow branch instead of normal resolveConflict.
   */
  async markAsSynced(id: string, onlyIfVersion?: number): Promise<void> {
    const db = await this.init();
    const normalizedId = String(id);

    // CRITICAL: read AND write must share a single readwrite transaction so a
    // concurrent set(..., true) can't slip a fresh dirty mutation in between
    // our get() and put() and get silently clobbered. The original split-tx
    // version had this race; see PR #351 review finding #1.
    const tx = db.transaction(REPLICATION_STORES.REPLICATED_TABLES, 'readwrite');
    const existingRow = (await tx.store.get([this.tableName, normalizedId])) as
      ReplicatedRow<T> | undefined;

    if (!existingRow || !existingRow.isDirty) {
      // No-op: row absent, or already synced. End the transaction cleanly.
      await tx.done;
      return;
    }

    // MYK9-2010: the caller judged the row clean at `onlyIfVersion`. A local edit since then bumped
    // the version (and queued a write), so it must stay dirty; the check shares this transaction.
    if (onlyIfVersion !== undefined && existingRow.version !== onlyIfVersion) {
      await tx.done;
      return;
    }

    await tx.store.put(buildSyncedReplicatedRow(existingRow, Date.now()));
    await tx.done;

    this.logger.log(`[${this.tableName}] Marked row ${normalizedId} as synced (was dirty)`);

    this.notifyListeners();
  }

  /**
   * True when the row already holds `version` as its token while a queued UPDATE
   * is still behind it. Checked only then, so an ordinary sync reads no queue.
   */
  private async hasQueuedUpdateBehind(rowId: string, version: number | undefined) {
    if (version === undefined || !this.mutationManager) return false;
    const row = await this.getReplicatedRow(rowId);
    if (!row?.isDirty || row.serverVersion !== version) return false;
    // No signed-in owner to read the queue for: nothing of ours to rebase.
    const queued = await this.mutationManager
      .getPendingMutationsForRow(this.tableName, rowId)
      .catch(() => []);
    return queued.some(
      m => m.operation === 'UPDATE' && m.serverVersion !== undefined && m.serverVersion < version
    );
  }

  private async reconcileQueuedMutations(
    rowId: string,
    serverVersion: number,
    rebuiltData: Record<string, unknown> | undefined
  ): Promise<void> {
    if (!this.mutationManager) return;
    const legacyOmittedKeysServerWins = this.getLegacyOmittedKeysServerWins();
    // Only pass the fifth argument when the adapter names keys (call-shape pins).
    await (legacyOmittedKeysServerWins
      ? this.mutationManager.reconcilePendingMutationsForRow(
          this.tableName,
          rowId,
          serverVersion,
          rebuiltData,
          legacyOmittedKeysServerWins
        )
      : this.mutationManager.reconcilePendingMutationsForRow(
          this.tableName,
          rowId,
          serverVersion,
          rebuiltData
        ));
  }

  /**
   * Reconcile a locally-dirty row against a freshly-synced server snapshot WITHOUT
   * discarding the pending local edit. Used by syncReplicatedTable's dirty branch
   * when there is NO same-field conflict, to fix the root cause of the ringside OCC
   * conflict storm: a dirty row's `serverVersion` token never advanced on sync-down,
   * so every subsequent write carried a stale OCC precondition and 40001'd forever.
   *
   * Two things happen atomically:
   *  1. Server-changed fields the client never touched are merged into the row's
   *     data (3-way merge against `base`), so the next FULL-row write doesn't
   *     regress them to their stale optimistic values (silent data loss). A caller
   *     with a custom merge can pass `mergedData` to override the generic merge.
   *  2. The OCC `serverVersion` token advances forward-only to `remoteServerVersion`,
   *     and the merge base advances to the server snapshot.
   *
   * No-op (returns false, no write) when: the row vanished or went clean under us,
   * the row is in `conflict` state (left for the user to resolve), or nothing would
   * change — neither a field merged nor the token advanced (the Performance guard
   * against per-sync write churn).
   *
   * @returns true if the row was written, false on any no-op path above.
   */
  async reconcileDirtyRow(
    id: string,
    params: {
      base: T;
      remote: T;
      remoteServerVersion: number | undefined;
      /** Pre-merged data from an adapter's mergeDirtyRow; omit for a generic 3-way merge. */
      mergedData?: T;
      /** Fields to take from `remote` over the merged value (MYK9-1104). */
      adoptRemoteFields?: readonly string[];
      /** Fields the server won (MYK9-2010): queued writes stop carrying them. */
      dropQueuedFields?: readonly string[];
      /** The local row `version` the conflict check read. Adopting is skipped
       *  (row left dirty for the next pass) if the row has moved since. */
      detectedAtVersion?: number;
      /** Rebuild a full Supabase UPDATE payload from the reconciled row, so a queued
       *  full-row UPDATE can be refreshed (not just the IDB row) and won't clobber. */
      rebuildPayload?: (local: T) => Record<string, unknown>;
    }
  ): Promise<boolean> {
    const db = await this.init();
    const normalizedId = String(id);
    // Read the queue before the tx opens: awaiting it inside would commit the tx.
    const queueBehind = await this.hasQueuedUpdateBehind(normalizedId, params.remoteServerVersion);

    // Single readwrite tx: a concurrent set(..., true) must not slip a fresh dirty
    // mutation between our read and write (same race markAsSynced guards against).
    const tx = db.transaction(REPLICATION_STORES.REPLICATED_TABLES, 'readwrite');
    const existingRow = (await tx.store.get([this.tableName, normalizedId])) as
      ReplicatedRow<T> | undefined;

    // Only reconcile a still-dirty, non-conflicted row, and never from a snapshot
    // older than the row's token (a download may have landed first, MYK9-794).
    if (
      !existingRow ||
      !existingRow.isDirty ||
      existingRow.syncStatus === 'conflict' ||
      isOlderThanRow(existingRow, params.remoteServerVersion)
    ) {
      await tx.done;
      return false;
    }

    // Convergence was judged on a snapshot; a local edit since then (the same
    // revision guard markConflict applies) must not be overwritten by it.
    if (
      params.adoptRemoteFields?.length &&
      params.detectedAtVersion !== undefined &&
      existingRow.version !== params.detectedAtVersion
    ) {
      await tx.done;
      return false;
    }

    const mergedData =
      params.mergedData ?? this.mergeServerFields(params.base, existingRow.data, params.remote);
    const normalizedMerged = { ...mergedData, id: normalizedId } as T;
    for (const field of params.adoptRemoteFields ?? []) {
      (normalizedMerged as Record<string, unknown>)[field] = (
        params.remote as Record<string, unknown>
      )[field];
    }

    // Forward-only token advance: never pull the token back on a late/backdated row.
    const advanceToken =
      params.remoteServerVersion !== undefined &&
      params.remoteServerVersion > (existingRow.serverVersion ?? -Infinity);
    const nextServerVersion = advanceToken ? params.remoteServerVersion : existingRow.serverVersion;

    // The row may already hold the server's token while a queued write is still
    // behind it: an OCC rejection advances the row only (MYK9-771). The caller
    // found no same-field conflict against this remote, so rebase that write too.
    const rebaseQueue =
      advanceToken || (queueBehind && params.remoteServerVersion === existingRow.serverVersion);

    // Churn guard: skip the IDB write when neither the data nor the token changed.
    const dataChanged = JSON.stringify(normalizedMerged) !== JSON.stringify(existingRow.data);
    if (!rebaseQueue && !dataChanged) {
      await tx.done;
      return false;
    }

    const row = buildReconciledDirtyRow({
      existingRow,
      mergedData: normalizedMerged,
      newBaseData: params.remote,
      baseServerVersion: params.remoteServerVersion,
      serverVersion: nextServerVersion,
      now: Date.now(),
    });

    await tx.store.put(row);
    await tx.done;

    // The upload reads serverVersion/data from the QUEUED mutation, not this row —
    // so reconcile the queue too, or the stuck mutation keeps uploading the stale
    // token forever (storm) and, for full-row UPDATEs, the stale payload (clobber).
    if (rebaseQueue && params.remoteServerVersion !== undefined) {
      const rebuiltData = params.rebuildPayload?.(normalizedMerged);
      await this.reconcileQueuedMutations(normalizedId, params.remoteServerVersion, rebuiltData);
    }

    if (params.dropQueuedFields?.length && this.mutationManager?.dropQueuedFieldsForRow) {
      await this.mutationManager.dropQueuedFieldsForRow(
        this.tableName,
        normalizedId,
        params.dropQueuedFields
      );
      // Dropping the last queued write leaves nothing to upload and mark the row synced.
      const left = await this.mutationManager
        .getPendingMutationsForRow(this.tableName, normalizedId)
        .catch(() => [undefined]);
      if (left.length === 0) await this.markAsSynced(normalizedId, row.version);
    }

    this.logger.log(
      `[${this.tableName}] Reconciled dirty row ${normalizedId} ` +
        `(serverVersion: ${nextServerVersion}, merged: ${dataChanged})`
    );

    this.notifyListeners();
    return true;
  }

  /**
   * Delete a row from local cache
   */
  async delete(id: string, by?: SyncDeleteAuthority): Promise<void> {
    const db = await this.init();
    if (by?.aborted) return;
    const normalizedId = String(id);
    await db.delete(REPLICATION_STORES.REPLICATED_TABLES, [this.tableName, normalizedId]);
    this.logger.log(`[${this.tableName}] Deleted row: ${normalizedId}`);

    this.notifyListeners();
  }

  /**
   * Return the persisted conflict snapshots for every row in this table that is
   * currently in `syncStatus: 'conflict'`.  Used by the app shell on provider
   * mount to re-surface conflicts the user navigated away from before resolving,
   * so the Sonner resolution toast reappears on next visit rather than silently
   * disappearing.
   */
  async getConflictedRows(): Promise<ReplicationConflictSnapshot<T>[]> {
    // The account is settled BEFORE the transaction opens: a lookup awaited
    // inside it lets the transaction auto-commit (TransactionInactiveError).
    const visible = await this.visibleRows();
    const db = await this.init();
    const tx = db.transaction(REPLICATION_STORES.REPLICATED_TABLES, 'readonly');
    const index = tx.store.index('tableName');
    const rows = ((await index.getAll(this.tableName)) as ReplicatedRow<T>[]).filter(
      row => !visible || visible(row as ReplicatedRow<never>)
    );
    // The current local side, so a reopened prompt answers for the row as it is now (MYK9-2357).
    return rows
      .map(row => conflictPromptFor(row))
      .filter((prompt): prompt is ReplicationConflictSnapshot<T> => prompt !== null);
  }

  /**
   * Answer a conflict prompt (MYK9-2357). The row check, the queue rewrite and the release are
   * ONE IndexedDB transaction (`commitConflictChoice`), so a ringside edit or a replacement
   * conflict landing while the person chose is never overwritten, and a refused choice leaves
   * the queue exactly as it was.
   *
   * - 'keep-local': the row keeps the local side (with what the server settled, MYK9-2010) and
   *   its queued writes rebase onto the conflict's server version. Nothing here sends them:
   *   callers follow with `mutationManager.sendRowNow` (MYK9-1993).
   * - 'take-remote': the queued writes are deleted and the row takes the server copy.
   *
   * @param options.expected the prompt the person answered (`promptTokenOf`). Without it, the
   *   row as read when the call starts is the prompt.
   * @returns false, having changed nothing, when the row is no longer in conflict or no longer
   *   matches the prompt: show the current prompt again.
   */
  async resolveReplicationConflict(
    id: string,
    resolution: ReplicationConflictResolution,
    options?: {
      expected?: ConflictPromptToken;
      rebuildUpdatePayload?: (local: T) => Record<string, unknown>;
    }
  ): Promise<boolean> {
    const normalizedId = String(id);
    // Everything that is not IndexedDB is settled BEFORE the transaction opens.
    const visible = await this.visibleRows();
    const queueOwner = this.mutationManager
      ? await this.mutationManager.resolveLocalQueueOwner()
      : null;
    let expected = options?.expected;
    if (!expected) {
      const prompt = conflictPromptFor(await this.getReplicatedRowIncludingOtherAccounts(id));
      if (!prompt) return false;
      expected = promptTokenOf(prompt);
    }
    const db = await this.init();
    const committed = await commitConflictChoice<T>({
      db,
      tableName: this.tableName,
      rowId: normalizedId,
      choice: resolution,
      expected,
      queueOwner,
      canSee: row => !visible || visible(row as ReplicatedRow<never>),
      mergeKept: (row, conflict) => {
        const merged = this.mergeServerFields(conflict.baseData, row.data, conflict.remoteData);
        // MYK9-2010: keeping my side of the collision keeps the server's side of what was
        // settled before it (a pull).
        for (const field of conflict.serverWonFields ?? []) {
          (merged as Record<string, unknown>)[field] = (
            conflict.remoteData as Record<string, unknown>
          )[field];
        }
        return merged;
      },
      rebuildUpdatePayload: kept =>
        options?.rebuildUpdatePayload?.(kept) ?? this.rebuildUpdatePayload(kept),
      legacyOmittedKeysServerWins: this.getLegacyOmittedKeysServerWins() ?? [],
    });
    if (committed) this.notifyListeners();
    return committed;
  }
}
