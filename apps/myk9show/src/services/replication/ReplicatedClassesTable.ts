/**
 * ReplicatedClassesTable - Offline-first class data replication for myK9Show
 *
 * Manages class data with offline support using @myk9/replication.
 * Classes are competition categories within a trial.
 */

import {
  databaseManager,
  REPLICATION_STORES,
  type MutationManager,
  type ReplicatedRow,
} from '@myk9/replication';
import { logger } from '@myk9/core';
import { affectsClassEnrichment, invalidateClassEnrichment } from './classEnrichmentCache';
import { clearHideCountsOwed } from './hideCountsOwed';
import type { RowRefetchAdapter } from '@myk9/replication';
import type { EnrichedClassRow } from './replicatedClassRow';
import { entryWritesToFollow, isJudgedAtUpload } from './classCompletionUpload';
import { buildRingsideClassRpc, RINGSIDE_CLASS_RPC_KEYS } from './ringsideClassRpc';
import {
  SET_CLASS_JUDGE_RPC,
  discardSupersededPicks,
  judgeFieldsAfterPick,
  planClassJudgePick,
  type ClassJudgeTarget,
} from './classJudgePick';
import type { TimeLimitRule } from './resolveClassTimeLimitRules';
import { rowWithSavedRule } from './classLocalRule';
import { ReplicatedClassesSync } from './ReplicatedClassesSync';
import { CLEAR_SIGN_OFF_RPC, MARK_SIGNED_OFF_RPC, queueSlotForSignOff } from './classSignOffQueue';
import { TIME_LIMIT_KEYS, type ReplicatedClass } from './replicatedClassRow';

export { CLASS_DIRTY_ROW_COMPARE_POLICY, rowToClass } from './replicatedClassRow';
export type { ReplicatedClass } from './replicatedClassRow';
export class ReplicatedClassesTable extends ReplicatedClassesSync {
  /** Most recent mutation ID from a create/update operation */
  private _lastMutationId: string | null = null;

  constructor() {
    super('classes', { logger });
  }

  private pickQueue: MutationManager | null = null;

  /**
   * Discarding a refused class write puts the row back to the server's state (MYK9-1076), so a
   * discarded `set_class_judge` does not leave the refused judge on a row that stays dirty.
   */
  protected override readonly revertsOnDiscard = true;

  override setMutationManager(manager: MutationManager): void {
    super.setMutationManager(manager);
    this.pickQueue = manager;
  }

  /** Get the mutation ID from the last create/update operation */
  get lastMutationId(): string | null {
    return this._lastMutationId;
  }

  /**
   * Remove judge-set hide counts from the local class cache at an auth/role
   * boundary. The class table is shared across sessions, while `hideCount` is
   * only safe for officials authorized by the show-scoped RPC. Scrub the row,
   * clean base/conflict snapshots, and reset watermarks so a newly authorized
   * official rehydrates counts through the current JWT instead of inheriting a
   * prior session's local data.
   */
  async clearCachedHideCounts(): Promise<void> {
    this.hideCountBoundaryActive = true;
    this.hideCountBoundaryGeneration += 1;
    // MYK9-2918: the in-memory per-show enrichment is keyed by account only, so a same-account
    // role downgrade would let a warm sync reuse hide counts cached under the higher role.
    invalidateClassEnrichment();
    try {
      await this.scrubCachedHideCounts();
    } finally {
      this.hideCountBoundaryGeneration += 1;
      this.hideCountBoundaryActive = false;
    }
  }

  /**
   * MYK9-2866: save a max-time rule that an online lookup found onto this device's copy of the
   * class, so scoring and displays use the rulebook time on the next read without a sync. A
   * local-only enrichment write: nothing is queued, no server row changes, and the row's dirty
   * state is untouched. Returns whether the row changed.
   */
  async saveLocalTimeLimitRule(classId: string, rule: TimeLimitRule): Promise<boolean> {
    const key = [this.getTableName(), String(classId)];
    const saved = await this.runTransaction(
      REPLICATION_STORES.REPLICATED_TABLES,
      'readwrite',
      async store => {
        const next = rowWithSavedRule(
          (await store.get(key)) as ReplicatedRow<ReplicatedClass> | undefined,
          rule
        );
        if (next) await store.put!(next);
        return !!next;
      }
    );
    if (saved) this.notifyListeners();
    return saved;
  }

  protected override async scrubCachedHideCounts(): Promise<void> {
    clearHideCountsOwed();
    await this.runTransaction(REPLICATION_STORES.REPLICATED_TABLES, 'readwrite', async store => {
      const index = store.index('tableName');
      const rows = (await index.getAll(this.getTableName())) as ReplicatedRow<ReplicatedClass>[];

      for (const row of rows) {
        const nextRow: ReplicatedRow<ReplicatedClass> = { ...row };
        let changed = false;

        const scrub = (value: ReplicatedClass): ReplicatedClass => {
          if (!Object.prototype.hasOwnProperty.call(value, 'hideCount')) return value;
          const next = { ...value };
          delete next.hideCount;
          changed = true;
          return next;
        };

        nextRow.data = scrub(row.data);
        if (row.baseData) nextRow.baseData = scrub(row.baseData);

        if (row.conflict) {
          nextRow.conflict = {
            ...row.conflict,
            localData: scrub(row.conflict.localData),
            remoteData: scrub(row.conflict.remoteData),
            baseData: scrub(row.conflict.baseData),
          };
        }

        if (changed) await store.put!(nextRow);
      }
    });

    // A scrubbed official row must be fetched again under the current session;
    // otherwise an unchanged class would remain count-less after re-auth.
    await this.updateSyncMetadata({
      lastFullSyncAt: 0,
      lastIncrementalSyncAt: 0,
      totalRows: 0,
      syncStatus: 'idle',
      errorMessage: undefined,
      scopes: {},
    });
    await this.notifyListeners();
  }

  /** Get classes by trial ID, through the trial index (MYK9-1366). */
  async getClassesByTrial(trialId: string): Promise<ReplicatedClass[]> {
    return this.getByTrialOrThrow(trialId);
  }

  /**
   * Get class by ID
   */
  async getClassById(classId: string): Promise<ReplicatedClass | null> {
    return this.get(classId);
  }

  /** A class reaches its show through its trial (MYK9-1205). */
  protected override async resolveMutationShowId(classId: string): Promise<string | undefined> {
    try {
      const db = await databaseManager.getDatabase(this.getTableName());
      const cls = (await db.get(REPLICATION_STORES.REPLICATED_TABLES, [
        this.getTableName(),
        classId,
      ])) as ReplicatedRow<ReplicatedClass> | undefined;
      const trialId = cls?.data?.trialId;
      if (!trialId) return undefined;
      const trial = (await db.get(REPLICATION_STORES.REPLICATED_TABLES, ['trials', trialId])) as
        ReplicatedRow<{ showId?: string }> | undefined;
      return trial?.data?.showId || undefined;
    } catch {
      return undefined;
    }
  }

  protected override getRowRefetchAdapter(): RowRefetchAdapter<EnrichedClassRow, ReplicatedClass> {
    return {
      ...super.getRowRefetchAdapter(),
      deferConflictToUpload: async ({ fields, local }) =>
        this.pickQueue ? isJudgedAtUpload(this.pickQueue, local.id, fields) : false,
    };
  }

  /**
   * Update class (marks as dirty for sync)
   * @returns mutation ID if queued, null if no MutationManager
   */
  async updateClass(classId: string, updates: Partial<ReplicatedClass>): Promise<string | null> {
    const currentClass = await this.get(classId);
    if (!currentClass) {
      throw new Error(`Class ${classId} not found`);
    }

    const updatedClass: ReplicatedClass = {
      ...currentClass,
      ...updates,
      _lastModified: new Date(),
      _syncStatus: 'pending',
    };
    // MYK9-2120: the server stamps when a limit was set; a local change to one must not sit
    // beside the old stamp, so it reads as unknown until the server's stamp syncs back.
    if (TIME_LIMIT_KEYS.some(key => key in updates && updates[key] !== currentClass[key])) {
      updatedClass.timeLimitSetAt = null;
    }

    // MYK9-2636: the merged row carries this device's copy of every column, server-owned ones
    // (status, status_source, ring phase...) included. The core sends only what this edit
    // changes, so an unrelated edit never re-uploads a stale value over server-derived state.
    // A ringside-only write (status / start time / max time) goes through
    // ringside_update_class, which admits the class's judge; classes_update RLS
    // would deny it (MYK9-1096, MYK9-1086). Anything else stays direct.
    // MYK9-3796: a completion uploads after this class's scores.
    const dependsOn =
      updates.classStatus === 'completed' && this.pickQueue
        ? await entryWritesToFollow(this.pickQueue, classId)
        : [];

    const { mutationId } = await this.writeAndQueueUpdate(
      classId,
      {
        before: currentClass,
        updates,
        after: updatedClass,
        toRow: cls => this.toSupabaseRow(cls),
        // The mapper folds any unknown status into 'upcoming', so no probe reveals that
        // classStatus writes `status`. Naming each ringside key's column also keeps the
        // payload carrying every column buildRingsideClassRpc routes on.
        keyColumns: RINGSIDE_CLASS_RPC_KEYS,
      },
      {
        dependsOn: dependsOn.length > 0 ? dependsOn : undefined,
        rpc: payload => buildRingsideClassRpc(Object.keys(updates), payload) ?? undefined,
      }
    );
    if (affectsClassEnrichment(updates)) invalidateClassEnrichment();
    this._lastMutationId = mutationId;
    logger.log(`[${this.getTableName()}] Updated class ${classId}`);
    return mutationId;
  }

  /**
   * MYK9-1030: record (`signOff` set) or clear (`null`) the judge's sign-off on ONE class,
   * offline-first. The local row changes now; the write is queued as an RPC-routed UPDATE, so it
   * replays in queue order on reconnect (after a queued Mark Complete, say) and the server
   * authorizes it with can_manage_trial. One class per mutation, so the RPC's returned version
   * keeps this row's OCC token fresh. A class already signed off keeps its first stamp, as the
   * server does.
   */
  async setJudgeSignOff(
    classId: string,
    signOff: { at: string; by: string | null } | null,
    options: { dependsOn?: string[] | undefined } = {}
  ): Promise<string | null> {
    // MYK9-3728: record and Undo keep their order behind whatever the class still has to send.
    const earlier = this.pickQueue ? await queueSlotForSignOff(this.pickQueue, classId) : [];
    const dependsOn = [...(options.dependsOn ?? []), ...earlier];
    const currentClass = await this.get(classId);
    if (!currentClass) {
      throw new Error(`Class ${classId} not found`);
    }

    const alreadySigned = Boolean(currentClass.judgeSignedOffAt);
    const judgeSignedOffAt = signOff
      ? alreadySigned
        ? currentClass.judgeSignedOffAt
        : signOff.at
      : null;
    const judgeSignedOffBy = signOff
      ? alreadySigned
        ? currentClass.judgeSignedOffBy
        : signOff.by
      : null;

    const { mutationId } = await this.writeAndQueue(
      classId,
      {
        ...currentClass,
        judgeSignedOffAt,
        judgeSignedOffBy,
        _lastModified: new Date(),
        _syncStatus: 'pending',
      },
      {
        operation: 'UPDATE',
        payload: { id: classId, judge_signed_off_at: judgeSignedOffAt ?? null },
        dependsOn: dependsOn.length > 0 ? dependsOn : undefined,
        rpc: signOff
          ? {
              name: MARK_SIGNED_OFF_RPC,
              args: { p_class_ids: [classId], p_signed_off_at: signOff.at },
            }
          : { name: CLEAR_SIGN_OFF_RPC, args: { p_class_id: classId } },
      }
    );
    this._lastMutationId = mutationId;
    return mutationId;
  }

  /**
   * MYK9-1327: pick (or, with `null`, remove) a class's judge as ONE queued `set_class_judge` RPC,
   * which replaces the class's judge assignment atomically on the server. The local row shows the
   * pick now; the row stays dirty while the pick is queued, so a pull never restores the old judge
   * (CLASS_DIRTY_ROW_COMPARE_POLICY). The pick waits for this class's pending INSERT and for an
   * earlier pick, and discards earlier FAILED picks first (a throwing discard aborts the pick) so Retry cannot replay an old intent.
   */
  async setClassJudge(classId: string, judge: ClassJudgeTarget | null): Promise<string | null> {
    const personId = judge?.personId ?? null;
    if (this.pickQueue) {
      // Supersede first. A discard that throws leaves nothing written or queued; the discard's
      // row revert runs before our local write, so the row ends on the NEW judge.
      const { supersededFailedIds } = await planClassJudgePick(this.pickQueue, classId, personId);
      await discardSupersededPicks(this.pickQueue, supersededFailedIds);
    }
    // Plan again so dependsOn never names a discarded pick.
    const plan = this.pickQueue
      ? await planClassJudgePick(this.pickQueue, classId, personId)
      : { dependsOn: undefined };
    // Read the row only after the queue work, right before the write, so a class edit or sync
    // that lands meanwhile (or a discard's revert) is merged in rather than overwritten.
    const currentClass = await this.get(classId);
    if (!currentClass) throw new Error(`Class ${classId} not found`);
    const { mutationId } = await this.writeAndQueue(
      classId,
      {
        ...currentClass,
        ...judgeFieldsAfterPick(currentClass, judge),
        _lastModified: new Date(),
        _syncStatus: 'pending',
      },
      {
        operation: 'UPDATE',
        payload: { id: classId },
        dependsOn: plan.dependsOn,
        rpc: { name: SET_CLASS_JUDGE_RPC, args: { p_class_id: classId, p_person_id: personId } },
      }
    );
    invalidateClassEnrichment();
    this._lastMutationId = mutationId;
    return mutationId;
  }

  /**
   * Create a new class locally (queued for sync)
   * @param classData - Class data (must include id)
   * @param trialMutationId - Optional mutation ID of the parent trial (for dependency tracking)
   * The mutation ID is available via `lastMutationId` for dependency tracking.
   */
  async createClass(
    classData: ReplicatedClass,
    trialMutationId?: string
  ): Promise<ReplicatedClass> {
    const newClass: ReplicatedClass = {
      ...classData,
      _version: 1,
      _lastModified: new Date(),
      _syncStatus: 'pending',
      _localOnly: true,
    };

    const { mutationId } = await this.writeAndQueue(classData.id, newClass, {
      operation: 'INSERT',
      payload: this.toSupabaseRow(newClass),
      dependsOn: trialMutationId ? [trialMutationId] : undefined,
    });
    this._lastMutationId = mutationId;
    logger.log(`[${this.getTableName()}] Created new class ${classData.id}`);
    return newClass;
  }

  /**
   * Re-queue INSERT mutations for local-only classes whose mutations were
   * permanently deleted (e.g. due to a schema mismatch that has since been fixed).
   */
  async repairUnsynced(): Promise<number> {
    // MYK9-774: getAll() on purpose — maintenance: [] repairs nothing this
    // pass and the next run retries; it never reports or writes a wrong fact.
    const allLocal = await this.getAll();
    let repaired = 0;

    for (const cls of allLocal) {
      if (!cls._localOnly) continue;

      // Re-queue with corrected payload (fixes status mapping, etc.)
      await this.queueMutation('INSERT', cls.id, this.toSupabaseRow(cls));
      repaired++;
    }

    if (repaired > 0) {
      logger.log(`[${this.getTableName()}] Re-queued ${repaired} unsynced class mutations`);
    }
    return repaired;
  }
}

// Singleton export
export const replicatedClassesTable = new ReplicatedClassesTable();
