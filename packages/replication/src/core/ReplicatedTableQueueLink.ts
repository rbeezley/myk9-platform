/**
 * The replicated table's link to the MutationManager: registration, the queue's view of a
 * row (pending and unsent work), the server-merge and payload hooks tables override, and
 * row ownership moves (MYK9-2423 split from ReplicatedTable.ts).
 */

import type { ReplicatedRow, ReplicationConflictSnapshot } from '../types';
import { type RowRefetchAdapter } from '../refetchDirtyRowsById';
import type { InFlightWriteContext } from '../inflight-written-base';

import { databaseManager, REPLICATION_STORES } from './DatabaseManager';
import {
  instantFieldsFor,
  mergeNonConflictingServerFields,
  type DirtyRowComparePolicy,
} from '../conflict/detectDirtyRowConflict';
import { adoptOwnerlessRowsWithQueuedWork } from './adoptOwnerlessRows';
import { ReplicatedTableStore } from './ReplicatedTableStore';

export abstract class ReplicatedTableQueueLink<
  T extends { id: string },
> extends ReplicatedTableStore<T> {
  /**
   * Writes of this device for a row that are sent and not yet acknowledged, with
   * the overlay that places them in a merge base (MYK9-1221).
   */
  getInFlightWrites(rowId: string): InFlightWriteContext | undefined {
    return this.mutationManager?.getInFlightWrites?.(this.tableName, rowId);
  }

  /**
   * The download-adapter slice that re-reads rows by id, used after a full-row
   * UPDATE is rejected for a stale OCC token (MYK9-771): the row is fetched
   * and reconciled, which rebases the write or surfaces a same-field conflict.
   * Tables that queue full-row UPDATEs implement it with a `fetchRowsById` that
   * reads the way their sync does. Tables without it keep the write backing
   * off, unchanged.
   */
  protected getRowRefetchAdapter?(): RowRefetchAdapter<unknown, T>;

  /** The compare policy the row-refetch adapter declares (its single source). */
  protected dirtyRowComparePolicy(): DirtyRowComparePolicy | undefined {
    return this.getRowRefetchAdapter?.()?.dirtyRowComparePolicy;
  }

  /** The one merge site: route every dirty-row server merge through here so the
   *  table's compare policy (`fieldGroups`) always applies (MYK9-1378). */
  protected mergeServerFields(base: T, local: T, remote: T): T {
    const comparePolicy = this.dirtyRowComparePolicy();
    return mergeNonConflictingServerFields({
      base,
      local,
      remote,
      instantFields: instantFieldsFor(this.tableName),
      ...(comparePolicy && { comparePolicy }),
    }).merged;
  }

  /**
   * Get the number of pending mutations in the queue.
   * Useful for subclasses to guard cleanup operations.
   */
  protected async getMutationPendingCount(): Promise<number> {
    if (!this.mutationManager) return 0;
    return this.mutationManager.getPendingCount();
  }

  /**
   * Return pending mutation ids for a row in this table.
   * Used by dependency-aware local creates without exposing queue storage.
   */
  public async getPendingMutationIdsForRow(rowId: string): Promise<string[]> {
    if (!this.mutationManager) return [];
    const mutations = await this.mutationManager.getPendingMutationsForRow(this.tableName, rowId);
    return mutations.map(mutation => mutation.id);
  }

  /**
   * The signed-in user's undelivered mutations for a row: pending, or failed
   * and kept for Retry or Discard. Both queue reads are owner-scoped by the
   * manager, so another account's work on this device is never named.
   */
  public async getUnsentMutationIdsForRow(rowId: string): Promise<string[]> {
    if (!this.mutationManager) return [];
    const id = String(rowId);
    const [pending, failed] = await Promise.all([
      this.mutationManager.getPendingMutationsForRow(this.tableName, id),
      this.mutationManager.getFailedMutations(),
    ]);
    const failedHere = failed.filter(m => m.tableName === this.tableName && String(m.rowId) === id);
    return [...pending, ...failedHere].map(mutation => mutation.id);
  }

  /**
   * True when this device holds work for the row that the server may not have:
   * the row is dirty or exists only locally (`_localOnly`), or a pending or
   * failed mutation points at it. Callers that purge a row for a server-side
   * removal use this at purge time, so a create or edit queued a moment earlier
   * (this tab or another) is left for normal sync instead of being dropped.
   * Throws when the queue cannot be read: an unreadable queue is never a pass.
   */
  public async hasUnsyncedLocalWork(rowId: string): Promise<boolean> {
    const id = String(rowId);
    // Whoever owns the row: its unsent work is not ours to purge either.
    const row = await this.getReplicatedRowIncludingOtherAccounts(id);
    if (!row) return false;
    const data = row.data as { _localOnly?: unknown } | null;
    if (row.isDirty || data?._localOnly === true) return true;
    if (!this.mutationManager) return false;
    const [pending, failed] = await Promise.all([
      this.mutationManager.getPendingMutationsForRow(this.tableName, id),
      this.mutationManager.getFailedMutations(),
    ]);
    return (
      pending.length > 0 ||
      failed.some(m => m.tableName === this.tableName && String(m.rowId) === id)
    );
  }

  /**
   * Rebuild a full Supabase UPDATE payload from a local row after conflict
   * resolution. Subclasses with direct full-row UPDATE mutations should override
   * this with their table mapper; RPC/delta-only tables can keep the default.
   */
  protected rebuildUpdatePayload(_row: T): Record<string, unknown> | undefined {
    return undefined;
  }

  /**
   * Return DB keys that a legacy full-row mutation must not restore when its
   * rebuild omits them. Legacy queues lack explicitDataKeys, so adapters with
   * server-owned fields can preserve server-wins behavior without changing the
   * generic legacy payload contract for other tables.
   */
  protected getLegacyOmittedKeysServerWins(): readonly string[] | undefined {
    return undefined;
  }

  /**
   * The show a ringside RPC mutation on this row belongs to, stamped at enqueue
   * so a fresh passcode session can adopt it (MYK9-1205). Defaults to the stored
   * row's own show id; tables whose rows reach a show another way override it.
   * Undefined means the mutation is never adoptable, the safe default.
   */
  protected async resolveMutationShowId(rowId: string): Promise<string | undefined> {
    try {
      const db = await databaseManager.getDatabase(this.tableName);
      const row = (await db.get(REPLICATION_STORES.REPLICATED_TABLES, [
        this.tableName,
        String(rowId),
      ])) as ReplicatedRow<Record<string, unknown>> | undefined;
      const showId = row?.data?.showId ?? row?.data?.show_id;
      return typeof showId === 'string' && showId.length > 0 ? showId : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Recover OWNERLESS rows this account has unsent work on, after the table
   * starts keeping owners (see {@link adoptOwnerlessRowsWithQueuedWork}). Safe to
   * call on every sync: a row already owned is never touched. A no-op on a table
   * that keeps no owners, with no manager, or with no settled account.
   */
  async adoptOwnerlessRowsWithQueuedWork(): Promise<number> {
    if (!this.usesAccountOwnedRows()) return 0;
    const owner = await this.getCurrentAuthUserId();
    if (owner === null) return 0;
    const adopted = await adoptOwnerlessRowsWithQueuedWork(
      await this.init(),
      this.tableName,
      owner
    );
    if (adopted > 0) await this.notifyListeners();
    return adopted;
  }

  /**
   * Hand rows to another owner (MYK9-1205: a fresh passcode session adopting the
   * held scores of a dead one). Only a row currently owned by `from` moves; its
   * data, version, dirty flag, sync status and conflict snapshot are kept as they
   * are. Idempotent: a row already moved is no longer `from`'s. Notifies
   * subscribers like every other write, so a mounted list shows the rows at once.
   * @returns the conflict snapshots of the rows that moved, plus those of rows
   * already owned by `to` (a resumed adoption).
   */
  async transferRowOwnership(
    ids: readonly string[],
    from: string,
    to: string
  ): Promise<ReplicationConflictSnapshot<T>[]> {
    const db = await this.init();
    const tx = db.transaction(REPLICATION_STORES.REPLICATED_TABLES, 'readwrite');
    const moved: ReplicationConflictSnapshot<T>[] = [];
    let movedRows = 0;
    for (const id of new Set(ids.map(String))) {
      const row = (await tx.store.get([this.tableName, id])) as ReplicatedRow<T> | undefined;
      // A row already `to`'s with a conflict is a half-finished adoption (the
      // queue step failed after this one): hand its snapshot back so the retry
      // re-surfaces it instead of leaving uploads conflict-blocked and silent.
      if (row?.ownerAuthUserId === to && row.conflict) moved.push(row.conflict);
      if (!row || row.ownerAuthUserId !== from) continue;
      await tx.store.put({ ...row, ownerAuthUserId: to });
      movedRows++;
      if (row.conflict) moved.push(row.conflict);
    }
    await tx.done;
    if (movedRows > 0) await this.notifyListeners();
    return moved;
  }
}
