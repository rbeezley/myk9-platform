/**
 * Entries replica offline writes: status, check-in, field edits, secretary lifecycle,
 * armbands and new entries, each written locally and queued (MYK9-2423 split).
 */
import { logger } from '@myk9/core';
import type { CheckInStatus } from '@myk9/core';
import { supabase } from '@/services/database/supabaseClient';
import { entryChangedColumnsRow } from './ReplicatedEntriesTable.changedColumns';
import { sameColumnValue } from './entryColumnValues';
import {
  entryToSupabaseRow,
  rowToEntry,
  type EntryRow,
  type ReplicatedEntry,
} from './ReplicatedEntriesTable.mapper';
import { COLD_ENTRY_ROW_SELECT } from './ReplicatedEntriesTable.coldReadColumns';
import { buildRingsideRpcFields, RINGSIDE_RPC_FUNCTION } from './ringsideEntryRpc';
import { ringTimeClearPayload, staleRingTimeClear } from './entryRingTime';
import { clearStalePullSource } from './ReplicatedEntriesTable.support';
import { ReplicatedEntriesSync } from './ReplicatedEntriesTable.sync';

const snakeToCamel = (column: string) =>
  column.replace(/_([a-z0-9])/g, (_m, c: string) => c.toUpperCase());

/** Entry keys that hold a column when they are not just its camelCase and snake_case names. */
const ENTRY_KEYS_FOR_COLUMN: Record<string, string[]> = {
  total_score: ['totalScore', 'total_score'],
};

export abstract class ReplicatedEntriesWrites extends ReplicatedEntriesSync {
  /**
   * Load an entry FOR A WRITE, hydrating the local replica from the server on
   * a cache miss.
   *
   * The name carries the only justification for the hydration: `entries` is
   * show-scoped, so the INSERT it performs is opted out of the MYK9-575 guard
   * and must never be reachable from a read path. Reads use `get` /
   * `readEntryForWithdrawal`, which write nothing.
   *
   * Pages like secretary Entry Management read their lists via PostgREST and
   * never run a per-show entries sync (only /at-show and scoring surfaces call
   * `sync(showId)`), so in a fresh browser profile the replica is cold and the
   * first check-in / day-of scratch would fail with "Entry not found" even
   * though the entry exists server-side. Hydration reads the same view the
   * sync adapter uses and seeds a clean row carrying its OCC serverVersion, so
   * the queued mutation's precondition matches the server. Offline misses
   * still throw the canonical not-found error: there is nothing to write
   * against, and the caller's retry UX handles it.
   */
  private async getOrHydrateEntryForWrite(entryId: string): Promise<ReplicatedEntry> {
    const cached = await this.get(entryId);
    if (cached) return cached;

    // An entry deleted locally this session must not be resurrected by a write.
    if (!this._deletedIds.has(entryId)) {
      try {
        const { data, error } = await supabase
          .from('view_authenticated_entry_results_replication')
          .select(COLD_ENTRY_ROW_SELECT)
          .eq('id', entryId)
          .maybeSingle();

        // Re-check after the await: a deleteEntry() for this id may have landed
        // while the fetch was in flight, and must still win the race.
        if (!error && data && !this._deletedIds.has(entryId)) {
          const row = data as unknown as EntryRow;
          const hydrated = rowToEntry(row);
          const serverVersion = (row as Record<string, unknown>).version as number | undefined;
          this.reportSetResult(
            entryId,
            await this.set(entryId, hydrated, false, undefined, serverVersion, {
              allowColdInsert: 'write-path hydration of a cold show-scoped replica',
            })
          );
          logger.log(`[${this.getTableName()}] Hydrated cold-replica entry ${entryId} for write`);
          return hydrated;
        }
      } catch (error) {
        logger.warn(`[${this.getTableName()}] Cold-replica hydration failed for ${entryId}`, error);
      }
    }

    throw new Error(`Entry ${entryId} not found`);
  }

  /**
   * Update entry status (offline-first)
   * @returns mutation ID if queued, null if no MutationManager
   */
  async updateEntryStatus(entryId: string, status: string): Promise<string | null> {
    const entry = await this.getOrHydrateEntryForWrite(entryId);

    const updated: ReplicatedEntry = {
      ...entry,
      status,
      entryStatus: status,
      entry_status: status,
      _lastModified: new Date(),
      _syncStatus: 'pending',
    };

    // Durable-first (MYK9-1206, MYK9-1471): writeAndQueue queues before the dirty
    // write, so a rejected queue leaves no dirty row without a mutation.
    const { mutationId, result } = await this.writeAndQueue(entryId, updated, {
      operation: 'UPDATE',
      // Only entry_status (MYK9-1442): a full row would write back every other
      // column at this device's last-seen value over a trigger's or another
      // device's change.
      payload: entryChangedColumnsRow(entry, { entryStatus: status }, updated),
    });
    this.reportSetResult(entryId, result);
    this._lastMutationId = mutationId;
    logger.log(`[${this.getTableName()}] Updated entry ${entryId} status to ${status}`);
    return mutationId;
  }

  /**
   * Update only the show-day check-in status.
   *
   * This deliberately queues a narrow payload because handler/self check-in
   * policies allow `check_in_status` changes without granting broad row writes.
   */
  async updateCheckInStatus(entryId: string, status: CheckInStatus): Promise<string | null> {
    const entry = await this.getOrHydrateEntryForWrite(entryId);
    const ringTimeClear = staleRingTimeClear(entry, status);

    const updated: ReplicatedEntry = {
      ...entry,
      checkInStatus: status,
      check_in_status: status,
      ...ringTimeClear,
      ...clearStalePullSource(entry, { checkInStatus: status }),
      _lastModified: new Date(),
      _syncStatus: 'pending',
    };

    // Durable-first (MYK9-1206, MYK9-1471): see updateEntryStatus.
    const { mutationId, result } = await this.writeAndQueue(entryId, updated, {
      operation: 'UPDATE',
      payload: {
        id: entryId,
        check_in_status: status,
        ...ringTimeClearPayload(ringTimeClear),
        updated_at: new Date().toISOString(),
      },
      // check_in_status and ring_entry_time are ringside-whitelisted; route through the RPC
      // so judges/stewards can persist check-ins (updated_at is auto-managed, not intent).
      rpc: {
        name: RINGSIDE_RPC_FUNCTION,
        fields: { check_in_status: status, ...ringTimeClearPayload(ringTimeClear) },
      },
    });
    this.reportSetResult(entryId, result);
    this._lastMutationId = mutationId;
    logger.log(`[${this.getTableName()}] Updated entry ${entryId} check-in status to ${status}`);
    return mutationId;
  }

  /**
   * Write saved ringside columns (check-in, run order, scores, placements) back to an entry,
   * for loading a saved copy of unsent work (MYK9-3169).
   *
   * Safe-only: the copy is restored only while the row is exactly where the copy left it.
   * The row must have no waiting local change and must still hold the server version the
   * saved change was made against (`savedVersion`), so an older file can never overwrite work
   * done or sent since. The queued payload and RPC fields are ALL the saved columns, so
   * `is_scored` and the rest of one save stay together on the RPC, and no entry-key alias can
   * change how the write is routed. The cached row gets each value under the keys the mapper
   * reads, and the write is refused (throws) if the row would not then serialise to the saved
   * values. The saved columns already carry any ring-time or pull-source clears the original
   * write made, so they are not recomputed.
   * @returns 'same' when the row already holds every column, 'newer' when it moved on since the
   * copy (nothing is written), otherwise 'queued'.
   */
  async writeSavedRingsideColumns(
    entryId: string,
    saved: Record<string, unknown>,
    savedVersion: number | undefined
  ): Promise<'queued' | 'same' | 'newer'> {
    const entry = await this.getOrHydrateEntryForWrite(entryId);
    const stored = entryToSupabaseRow(entry);
    const changed = Object.entries(saved).filter(
      ([col, value]) => !sameColumnValue(stored[col], value)
    );
    if (changed.length === 0) return 'same';

    const replica = await this.getReplicatedRow(entryId);
    if (savedVersion === undefined || replica?.serverVersion !== savedVersion || replica.isDirty) {
      return 'newer';
    }

    const columns = saved;
    const patch: Record<string, unknown> = {};
    for (const [column, value] of Object.entries(columns)) {
      for (const key of ENTRY_KEYS_FOR_COLUMN[column] ?? [snakeToCamel(column), column]) {
        patch[key] = value;
      }
    }
    // The mapper falls back to these when the first two are unset, so a clear must reach them.
    if ('total_score' in columns)
      Object.assign(patch, { totalPoints: undefined, total_points: undefined });
    const updated: ReplicatedEntry = {
      ...entry,
      ...patch,
      _lastModified: new Date(),
      _syncStatus: 'pending',
    };
    const row = entryToSupabaseRow(updated);
    for (const [column, value] of Object.entries(columns)) {
      if (!(column in row) || !sameColumnValue(row[column], value)) {
        throw new Error(`Column ${column} cannot be loaded into an entry`);
      }
    }

    const { mutationId, result } = await this.writeAndQueue(entryId, updated, {
      operation: 'UPDATE',
      payload: { id: entryId, ...columns, updated_at: new Date().toISOString() },
      rpc: { name: RINGSIDE_RPC_FUNCTION, fields: columns },
    });
    this.reportSetResult(entryId, result);
    this._lastMutationId = mutationId;
    logger.log(`[${this.getTableName()}] Loaded saved columns into entry ${entryId}`);
    return 'queued';
  }

  /**
   * Update entry (marks as dirty for sync)
   * @returns mutation ID if queued, null if no MutationManager
   */
  async updateEntry(entryId: string, updates: Partial<ReplicatedEntry>): Promise<string | null> {
    const entry = await this.getOrHydrateEntryForWrite(entryId);
    return this.applyEntryUpdate(entryId, entry, updates);
  }

  /**
   * `updateEntry` whose payload depends on the row's current values (e.g. a
   * score reset that also moves a `completed` check-in back, MYK9-1737). The
   * builder sees the same row the write is based on, hydrated from the server
   * on a cold replica, so a decision is never made against a missing or
   * different row than the one written. Return null to skip the write.
   */
  async updateEntryWith(
    entryId: string,
    build: (current: ReplicatedEntry) => Partial<ReplicatedEntry> | null
  ): Promise<string | null> {
    const entry = await this.getOrHydrateEntryForWrite(entryId);
    const updates = build(entry);
    return updates && this.applyEntryUpdate(entryId, entry, updates);
  }

  private async applyEntryUpdate(
    entryId: string,
    entry: ReplicatedEntry,
    callerUpdates: Partial<ReplicatedEntry>
  ): Promise<string | null> {
    const updates: Partial<ReplicatedEntry> = {
      ...callerUpdates,
      ...staleRingTimeClear(
        entry,
        callerUpdates.checkInStatus ?? callerUpdates.check_in_status,
        callerUpdates
      ),
    };
    const updated: ReplicatedEntry = {
      ...entry,
      ...updates,
      ...clearStalePullSource(entry, updates),
      _lastModified: new Date(),
      _syncStatus: 'pending',
    };

    // Only the columns the caller changed (MYK9-1442), never the whole row.
    const supabaseRow = entryChangedColumnsRow(entry, updates, updated);
    // Auto-route ringside-only writes (scoring/run-order/check-in/placement)
    // through the SECURITY DEFINER RPC so assigned judges / stewards — who are
    // denied by the entries UPDATE RLS policy — can persist. Writes that touch
    // any non-ringside column fall through to the direct UPDATE. See
    // ./ringsideEntryRpc.ts.
    const rpcFields = buildRingsideRpcFields(Object.keys(updates), supabaseRow);

    // Durable-first: writeAndQueue queues the mutation BEFORE mutating the local
    // cache. If the queue write THROWS (overflow/quota), the optimistic cache is
    // never touched, so we don't strand a dirty row that shows as saved but has
    // no mutation to upload — the caller's error path leaves the list unchanged.
    // The OCC serverVersion precondition reads the pre-update cache row, which
    // our optimistic edit hasn't changed. The upload is deferred until the dirty
    // row exists, so a fast flush cannot strand the row as pending forever.
    //
    // A `null` mutationId means no MutationManager is wired (a dev/test or
    // misconfiguration case, never production, where the provider always wires
    // it). We still update the cache so offline-cache behavior works; the scoring
    // caller separately treats `null` as a failure and surfaces it.
    const { mutationId, result } = await this.writeAndQueue(entryId, updated, {
      operation: 'UPDATE',
      payload: supabaseRow,
      rpc: rpcFields ? { name: RINGSIDE_RPC_FUNCTION, fields: rpcFields } : undefined,
    });
    this.reportSetResult(entryId, result);
    this._lastMutationId = mutationId;
    logger.log(`[${this.getTableName()}] Updated entry ${entryId}`);
    return mutationId;
  }

  /**
   * Update only the secretary lifecycle status fields.
   *
   * Entry Management still has a PostgREST read path during Wave D, so the row
   * may not be hydrated in IndexedDB yet. This method can seed the local cache
   * from the already-loaded secretary row while queueing a narrow UPDATE payload
   * so missing seed fields are not uploaded as NULL.
   */
  async updateSecretaryLifecycleStatus(
    entryId: string,
    updates: Partial<ReplicatedEntry>,
    seed: Partial<ReplicatedEntry> = {}
  ): Promise<string | null> {
    const cached = await this.get(entryId);
    // MYK9-575: with no cached row AND no seed there is nothing to store but a
    // stub `{ id, entry_status }` — `bulkUpdateEntryStatus` passes no seed, so a
    // cold bulk status change would otherwise INSERT a partial row as dirty and
    // then upload it. Queue the server mutation and write nothing locally; the
    // next per-show sync brings the real row back.
    const seededRow =
      Object.keys(seed).length > 0 ? ({ id: entryId, ...seed } as ReplicatedEntry) : null;
    const entry = cached ?? seededRow;

    const payload: Record<string, unknown> = {
      id: entryId,
      entry_status: updates.entry_status ?? updates.entryStatus ?? updates.status,
      updated_at: new Date().toISOString(),
    };

    if (updates.check_in_status !== undefined || updates.checkInStatus !== undefined) {
      payload.check_in_status = updates.check_in_status ?? updates.checkInStatus;
    }
    const ringTimeClear = staleRingTimeClear(
      entry,
      updates.check_in_status ?? updates.checkInStatus,
      updates
    );
    Object.assign(payload, ringTimeClearPayload(ringTimeClear));

    if (updates.withdrawal_reason !== undefined || updates.withdrawalReason !== undefined) {
      payload.withdrawal_reason = updates.withdrawal_reason ?? updates.withdrawalReason;
    }

    // MYK9-632: the manager's Withdraw carries the recognised reason CODE, and
    // their Pull carries an explicit null that CLEARS a code a previous
    // withdrawal left. `??` would swallow that null, so both keys are read for
    // presence and the value is taken from whichever was supplied.
    if (
      updates.withdrawal_reason_code !== undefined ||
      updates.withdrawalReasonCode !== undefined
    ) {
      payload.withdrawal_reason_code =
        updates.withdrawal_reason_code !== undefined
          ? updates.withdrawal_reason_code
          : updates.withdrawalReasonCode;
    }

    let mutationId: string | null;
    if (entry) {
      const updated: ReplicatedEntry = {
        ...entry,
        ...updates,
        ...ringTimeClear,
        ...clearStalePullSource(entry, updates),
        _lastModified: new Date(),
        _syncStatus: 'pending',
      };
      const written = await this.writeAndQueue(
        entryId,
        updated,
        { operation: 'UPDATE', payload },
        {
          options: cached
            ? undefined
            : { allowColdInsert: 'secretary lifecycle write seeded from the loaded row' },
        }
      );
      mutationId = written.mutationId;
      if (!written.result.written) {
        logger.warn(
          `[${this.getTableName()}] Local cache write skipped for ${entryId} (${written.result.reason}); the server mutation is still queued`
        );
      }
    } else {
      logger.log(
        `[${this.getTableName()}] No cached row and no seed for ${entryId}; queueing the status mutation without a local write`
      );
      mutationId = await this.queueMutation('UPDATE', entryId, payload);
    }
    this._lastMutationId = mutationId;
    logger.log(`[${this.getTableName()}] Updated entry ${entryId} secretary lifecycle status`);
    return mutationId;
  }

  async updateArmbandForDogInShow(
    showId: string,
    dogId: string,
    armband: string,
    entryIds: string[] = []
  ): Promise<{ updated: number; mutationIds: string[] }> {
    const entries = (await this.getEntriesByShow(showId)).filter(
      entry => entry.dogId === dogId && !entry.deletedAt && !entry.deleted_at
    );
    const targets = new Map<string, ReplicatedEntry | null>();
    entries.forEach(entry => targets.set(entry.id, entry));
    entryIds.forEach(entryId => {
      if (entryId && !targets.has(entryId)) {
        targets.set(entryId, null);
      }
    });

    const mutationIds: string[] = [];
    for (const [entryId, entry] of targets) {
      const payload = { id: entryId, armband, updated_at: new Date().toISOString() };
      let mutationId: string | null;
      if (entry) {
        const updated: ReplicatedEntry = {
          ...entry,
          armband,
          armbandNumber: armband,
          _lastModified: new Date(),
          _syncStatus: 'pending',
        };

        const written = await this.writeAndQueue(entryId, updated, {
          operation: 'UPDATE',
          payload,
        });
        this.reportSetResult(entryId, written.result);
        mutationId = written.mutationId;
      } else {
        mutationId = await this.queueMutation('UPDATE', entryId, payload);
      }
      if (mutationId) {
        mutationIds.push(mutationId);
        this._lastMutationId = mutationId;
      }
    }

    logger.log(
      `[${this.getTableName()}] Updated ${targets.size} entries for dog ${dogId} to armband ${armband}`
    );
    return { updated: targets.size, mutationIds };
  }

  /**
   * Create a new entry locally (queued for sync)
   * @param entry - Entry data (must include id)
   * @param dependsOn - Optional mutation IDs that must upload before this entry
   * The mutation ID is available via `lastMutationId` for dependency tracking.
   */
  async createEntry(
    entry: ReplicatedEntry,
    dependsOn: string | string[] = []
  ): Promise<ReplicatedEntry> {
    const newEntry: ReplicatedEntry = {
      ...entry,
      _version: 1,
      _lastModified: new Date(),
      _syncStatus: 'pending',
      _localOnly: true,
    };

    const { mutationId, result } = await this.writeAndQueue(
      entry.id,
      newEntry,
      {
        operation: 'INSERT',
        payload: entryToSupabaseRow(newEntry),
        dependsOn:
          typeof dependsOn === 'string'
            ? [dependsOn]
            : dependsOn.length > 0
              ? dependsOn
              : undefined,
      },
      { options: { allowColdInsert: 'local create of a new entry' } }
    );
    this.reportSetResult(entry.id, result);
    this._lastMutationId = mutationId;
    logger.log(`[${this.getTableName()}] Created new entry ${entry.id}`);
    return newEntry;
  }
}
