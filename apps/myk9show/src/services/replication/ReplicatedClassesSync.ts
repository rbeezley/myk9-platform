/** The classes replica's read side: sync, enrichment (visibility, hide counts, time limits,
 * judges), conflicts. ReplicatedClassesTable adds the writes (MYK9-2423). */
import { asBackgroundRead } from '@/services/database/requestScheduler/backgroundRead';
import {
  ReplicatedTable,
  syncReplicatedTable,
  parseUpdatedAtMs,
  REPLICATION_INCREMENTAL_BUFFER_MS_HIGH_CHURN,
  type RowRefetchAdapter,
  type SyncReplicatedTableAdapter,
  type SyncOptions,
  type SyncResult,
} from '@myk9/replication';
import { logger } from '@myk9/core';
import { bundledColdCount, bundledFullRows, usableLookups } from './classBundle';
import type { ClassLookupRows } from './classLookupRows';
import { supabase } from '@/services/database/supabaseClient';
import { fetchKeysetPages } from './keysetPager';
import { getSyncErrorMessage, isAbortSyncError } from './syncErrorUtils';
import { createInFlightSharer, type ShareRead } from '@/services/database/_shared/shareInFlight';
import { readPersistedAuthUserId } from '@/services/database/persistedAuthUserId';
import {
  HideCountLookupFailedError,
  invalidateClassEnrichment,
  invalidateStaleClassEnrichment,
  noteTrialHadNoClasses,
  prefetchClassTrials,
  resolveClassEnrichment,
  type ClassEnrichment,
} from './classEnrichmentCache';
import { createClassEnrichmentCoalescer } from './classEnrichmentCoalescer';
import { createClassScopeReads } from './classScopeReads';
import { classColumnsBackfill } from './classReplicaColumnBackfill';
import {
  markHideCountsOwed,
  OWED_CLASS_FETCH_CHUNK,
  owedHideCountClassIds,
  settleHideCountsOwed,
} from './hideCountsOwed';
import type { TimeLimitRule } from './resolveClassTimeLimitRules';
import { classToSupabaseRow } from './classToSupabaseRow';
import { isClassBehindOwnScores } from './classBehindOwnScores';
import {
  commitExclusion,
  excludeIds,
  exclusionShrank,
  getPastShowsFilter,
} from './pastShowsFilter';
import {
  CLASS_DIRTY_ROW_COMPARE_POLICY,
  LEGACY_OMITTED_CLASS_KEYS_SERVER_WINS,
  SERVER_OWNED_CLASS_COLUMNS,
  classReplicationSelect,
  rowToClass,
  type ClassRow,
  type EnrichedClassRow,
  type ReplicatedClass,
} from './replicatedClassRow';

export abstract class ReplicatedClassesSync extends ReplicatedTable<ReplicatedClass> {
  /**
   * Convert app-level Class to Supabase row format (snake_case).
   * Strips sync metadata fields and compatibility snake_case aliases.
   */
  protected toSupabaseRow(cls: ReplicatedClass): Record<string, unknown> {
    return classToSupabaseRow(cls);
  }

  protected override rebuildUpdatePayload(cls: ReplicatedClass): Record<string, unknown> {
    // Resend path after an OCC token advance (reconcileDirtyRow / clearConflict):
    // rebuilds a full row from local `data`, which cannot know the original
    // mutation's `updates`. Strip all server-owned columns here; the mutation queue
    // restores only keys that were deliberately present in the original payload.
    // Therefore a queued manual Mark Complete/Started retains status intent, while
    // an unrelated edit continues to accept the reconciled server values.
    const payload = this.toSupabaseRow(cls);
    for (const [dbKey] of SERVER_OWNED_CLASS_COLUMNS) {
      delete payload[dbKey];
    }
    return payload;
  }

  protected override getLegacyOmittedKeysServerWins(): readonly string[] {
    return LEGACY_OMITTED_CLASS_KEYS_SERVER_WINS;
  }

  /**
   * Reads rows by id the way `sync` does (same column list, same enrichment),
   * so a full-row UPDATE rejected for a stale OCC token can re-fetch its row
   * and rebase or surface (MYK9-771). Without the enrichment the re-fetched
   * row would read as a server change to the judge and hide counts.
   */
  protected override getRowRefetchAdapter(): RowRefetchAdapter<EnrichedClassRow, ReplicatedClass> {
    return {
      fetchRowsById: async ids => {
        const { data, error } = await supabase
          .from('classes')
          .select(classReplicationSelect())
          .in('id', ids);
        if (error) throw new Error(`Supabase query failed: ${error.message}`);
        return this.enrichClassRows((data ?? []) as unknown as ClassRow[]);
      },
      getRemoteId: remote => String(remote.id),
      toLocalRow: remote => ({
        ...rowToClass(remote),
        selfCheckinEnabled: remote._selfCheckinEnabled,
        visibilityPreset: remote._visibilityPreset,
        timeLimitRule: remote._timeLimitRule,
      }),
      // The full row, server-owned columns included: an acknowledged write moves the
      // row's merge base forward through it (MYK9-1220).
      toRemoteRow: cls => this.toSupabaseRow(cls),
      rebuildUpdatePayload: cls => this.rebuildUpdatePayload(cls),
      dirtyRowComparePolicy: CLASS_DIRTY_ROW_COMPARE_POLICY,
      isSnapshotBehindDevice: sides =>
        isClassBehindOwnScores(sides, () => this.unsentEntryIds()),
    };
  }

  /** Entries this device still has writes queued for. */
  private async unsentEntryIds(): Promise<ReadonlySet<string>> {
    const queued = (await this.mutationManager?.getPendingMutationsForTable('entries')) ?? [];
    return new Set(queued.map(mutation => mutation.rowId));
  }

  /**
   * MYK9-1170: a show syncs one trial at a time, and each trial's enrichment asks the same
   * per-show RPCs. Overlapping asks share one round trip; see `createInFlightSharer`. Both
   * RPCs answer per caller, so the key carries the signed-in account: a sync that starts after
   * an account switch never joins the previous account's read. It also carries the hide-count
   * boundary generation (MYK9-2923): a read that starts after a role downgrade never joins a
   * lookup still in flight from before it, which answers for the higher role.
   */
  private readonly sharedShowReads = createInFlightSharer();
  private readonly shareShowRead: ShareRead = (key, read) =>
    this.sharedShowReads(
      `${readPersistedAuthUserId() ?? 'anon'}:${this.hideCountBoundaryGeneration}:${key}`,
      read
    );

  /** MYK9-3232: class passes in flight, so a pass knows whether a sibling may join its lookups. */
  private activeClassPasses = 0;
  /** The count and paged read of trial passes that run together, sent as one (MYK9-3232). */
  private readonly classScopeReads = createClassScopeReads(
    () => this.activeClassPasses > 1,
    () => classReplicationSelect()
  );
  /** One set of lookups for every pass that reaches enrichment together. */
  private readonly enrichmentDeps = {
    shareRead: this.shareShowRead,
    localTimeLimitRules: (ids: string[]) => this.cachedTimeLimitRules(ids),
    tableName: this.getTableName(),
  };
  private readonly coalescedEnrichment = createClassEnrichmentCoalescer(
    rows => resolveClassEnrichment(rows, this.enrichmentDeps),
    () => this.activeClassPasses > 1
  );

  /** Bumped on entry and exit of `clearCachedHideCounts`, so a lookup that spans it can tell. */
  protected hideCountBoundaryGeneration = 0;
  protected hideCountBoundaryActive = false;

  abstract clearCachedHideCounts(): Promise<void>;
  protected abstract scrubCachedHideCounts(): Promise<void>;

  /** Owed classes in this scope that the incremental fetch did not already return (MYK9-1458). */
  private async fetchOwedClassRows(
    fetched: ClassRow[],
    scope: { value?: string | undefined },
    excludeTrialIds?: ReadonlySet<string>
  ): Promise<ClassRow[]> {
    const have = new Set(fetched.map(row => String(row.id)));
    const owed = owedHideCountClassIds(scope.value, excludeTrialIds).filter(id => !have.has(id));
    const rows: ClassRow[] = [];
    // Chunked so a long owed list stays under URL and row caps; best-effort so a failed retry
    // never holds the sync it rides on. Its ids simply stay owed for the next one.
    for (let start = 0; start < owed.length; start += OWED_CLASS_FETCH_CHUNK) {
      const chunk = owed.slice(start, start + OWED_CLASS_FETCH_CHUNK);
      try {
        const { data, error } = await asBackgroundRead(
          supabase.from('classes').select(classReplicationSelect())
        ).in('id', chunk);
        if (error) throw new Error(error.message);
        const fetched = (data ?? []) as unknown as ClassRow[];
        // A class the server no longer returns (deleted, or no longer visible) is owed nothing,
        // but only when this same read returned some row: that proves it can see this scope. An
        // entirely empty answer with no error is also what an expired token or an RLS miss
        // gives, so it settles nothing and its ids stay owed for the next sync.
        if (fetched.length > 0) {
          const returned = new Set(fetched.map(row => String(row.id)));
          settleHideCountsOwed(chunk.filter(id => !returned.has(id)));
        }
        rows.push(...fetched);
      } catch (error) {
        logger.warn(
          `[${this.getTableName()}] Owed hide-count retry skipped this sync`,
          'replication',
          {
            message: error instanceof Error ? error.message : String(error),
          }
        );
      }
    }
    return rows;
  }

  /** The hide counts this device persisted for `rows`, keyed by class id; absent ones omitted. */
  private async savedHideCounts(rows: ClassRow[]): Promise<Map<string, number>> {
    const saved = new Map<string, number>();
    const locals = await Promise.all(rows.map(row => this.get(String(row.id))));
    for (const local of locals) {
      if (local?.hideCount !== undefined) saved.set(String(local.id), local.hideCount);
    }
    return saved;
  }

  /**
   * Server-derived values a class row carries offline (visibility, hides, judge).
   *
   * Visibility, time-limit and judge lookups are best-effort inside (MYK9-1360): a failure keeps
   * what the device has and must not break class replication. A failed hide-count lookup
   * (MYK9-1451) must not read as "no count" either: it never changes a count this device saved,
   * and a class with none takes whatever the partial lookup answered. Every class in the batch
   * is then owed a lookup (`hideCountsOwed`), which the next sync retries by id even when the
   * class itself has not changed (MYK9-1458). Rows always apply; no role's sync is held.
   *
   * A saved count wins over a partial answer on purpose: a failed official RPC can leave a rule's
   * default total in the answer, which must not replace a judge-set count mid-scoring. The class
   * stays owed, so the next good lookup corrects it.
   *
   * `answered` collects the classes whose lookup succeeded. Only the sync settles them, and only
   * after its rows are applied (`settleAppliedOwed`).
   */
  private async enrichClassRows(
    rows: ClassRow[],
    answered?: Set<string>,
    lookups?: ClassLookupRows
  ): Promise<EnrichedClassRow[]> {
    const boundary = this.hideCountBoundaryGeneration;
    let enrichment: ClassEnrichment;
    try {
      enrichment = lookups
        ? await resolveClassEnrichment(rows, this.enrichmentDeps, lookups)
        : await this.coalescedEnrichment(rows);
      // MYK9-2923: a boundary that ran or is running since this began means the answer was
      // read under the previous role. Drop its counts and leave the classes unanswered. The sync
      // then scrubs again as it ends (`crossedBoundary` in `sync`), which resets the watermarks,
      // so the next sync reads every class again under the current role.
      if (this.hideCountBoundaryActive || boundary !== this.hideCountBoundaryGeneration) {
        enrichment = { ...enrichment, hideCounts: new Map() };
      } else {
        for (const row of rows) answered?.add(String(row.id));
      }
    } catch (error) {
      if (!(error instanceof HideCountLookupFailedError)) throw error;
      // Passes that shared one lookup share its error: copy the counts before this pass edits them.
      enrichment = { ...error.enrichment, hideCounts: new Map(error.enrichment.hideCounts) };
      const saved = await this.savedHideCounts(rows);
      // An account-boundary strip that ran or is running since this began wins: never carry a
      // count it removed back into the row, nor re-owe the previous account's classes.
      if (!this.hideCountBoundaryActive && boundary === this.hideCountBoundaryGeneration) {
        markHideCountsOwed(rows);
        for (const [id, count] of saved) enrichment.hideCounts.set(id, count);
      }
    }
    const {
      visibility: visibilityByClassId,
      hideCounts: hideCountByClassId,
      timeLimitRules: timeLimitRuleByClassId,
      judges: judgeByClassId,
    } = enrichment;

    return rows.map(row => ({
      ...row,
      // `has` vs `get`: an absent key means the enrichment never ran for this row, which
      // must NOT be committed over a good cached name (MYK9-494 review, P1).
      _judge: judgeByClassId.get(String(row.id)) ?? null,
      _judgeResolved: judgeByClassId.has(String(row.id)),
      num_hides: hideCountByClassId.get(String(row.id)) ?? null,
      _selfCheckinEnabled: visibilityByClassId.get(String(row.id))?.selfCheckinEnabled,
      _visibilityPreset: visibilityByClassId.get(String(row.id))?.visibilityPreset,
      _timeLimitRule: timeLimitRuleByClassId.get(String(row.id)),
    }));
  }

  /** The max-time rules already cached on this device, by class id. */
  private async cachedTimeLimitRules(ids: string[]): Promise<Map<string, TimeLimitRule>> {
    const byId = new Map<string, TimeLimitRule>();
    for (const id of ids) {
      const rule = (await this.get(id))?.timeLimitRule;
      if (rule) byId.set(id, rule);
    }
    return byId;
  }

  /**
   * Of `ids`, those holding an unsent edit under any account on this device. The sync skips or
   * merges such a row rather than writing the server copy, so its count may not have applied.
   * Null when the device store could not be read: the caller then settles nothing, and the
   * classes simply stay owed. Never throws, so it cannot change a sync's result.
   */
  private async withUnsentEdits(ids: string[]): Promise<Set<string> | null> {
    try {
      const dirty = new Set<string>();
      for (const id of ids) {
        if ((await this.getReplicatedRowIncludingOtherAccounts(id))?.isDirty) dirty.add(id);
      }
      return dirty;
    } catch (error) {
      logger.warn(`[${this.getTableName()}] Owed hide-count check skipped`, 'replication', {
        message: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  /**
   * Settle owed classes the sync both looked up and applied: answered in this sync, and holding
   * no unsent edit when it started or now. Any other stays owed for a later sync.
   */
  private async settleAppliedOwed(
    answered: Set<string>,
    dirtyAtStart: Set<string> | null
  ): Promise<void> {
    if (!dirtyAtStart) return;
    // Accepted (MYK9-1459): an edit that never uploads keeps its class owed, and so does a class
    // that was hard-deleted or became invisible when its by-id chunk answers empty (that settles
    // nothing). Each sync re-reads them by id, one request per 100; an account switch clears the
    // list. No count changes.
    const candidates = owedHideCountClassIds(undefined).filter(
      id => answered.has(id) && !dirtyAtStart.has(id)
    );
    if (candidates.length === 0) return;
    const dirtyNow = await this.withUnsentEdits(candidates);
    if (!dirtyNow) return;
    settleHideCountsOwed(candidates.filter(id => !dirtyNow.has(id)));
  }

  async sync(syncScopeId: string, options?: Partial<SyncOptions>): Promise<SyncResult> {
    this.activeClassPasses += 1;
    try {
      return await this.runClassPass(syncScopeId, options);
    } finally {
      this.activeClassPasses -= 1;
    }
  }

  private async runClassPass(
    syncScopeId: string,
    options?: Partial<SyncOptions>
  ): Promise<SyncResult> {
    logger.log(`[${this.getTableName()}] Starting sync`);
    const answered = new Set<string>();
    const boundaryAtStart = this.hideCountBoundaryGeneration;
    const dirtyAtStart = await this.withUnsentEdits(owedHideCountClassIds(undefined));
    // MYK9-2913: an unscoped pass leaves completed shows' classes out (null: nothing left out).
    const past = await getPastShowsFilter(syncScopeId);
    // One full sync backfills old timestamps: a trial back from the exclusion, or a new column.
    const backfill =
      (!syncScopeId && exclusionShrank(this.getTableName(), past?.trialIds)) ||
      classColumnsBackfill.owed(syncScopeId);

    const adapter: SyncReplicatedTableAdapter<EnrichedClassRow, ReplicatedClass> = {
      ...this.getRowRefetchAdapter(),
      getRemoteRowCount: async ({ scope, signal }) => {
        try {
          // A trial-scoped pass never carries the past-show exclusion (`getPastShowsFilter`).
          if (scope.value) return await this.classScopeReads.count(scope.value, signal);
          // MYK9-3244: a cold unscoped pass counts together with the trials pass.
          const both = await bundledColdCount('classes', this, { scope, signal }, past?.trialIds);
          if (both !== null) return both;
          let query = asBackgroundRead(
            supabase.from('classes').select('id', { count: 'exact', head: true })
          );
          query = excludeIds(query, 'trial_id', past?.trialIds);

          if (signal) query = query.abortSignal(signal);
          const { count, error } = await query;
          if (error) {
            logger.warn(
              `[${this.getTableName()}] Classes coverage count unavailable; continuing sync`,
              'replication',
              { message: error.message }
            );
            return undefined;
          }

          return count ?? 0;
        } catch (error) {
          logger.warn(
            `[${this.getTableName()}] Classes coverage count unavailable; continuing sync`,
            'replication',
            { message: error instanceof Error ? error.message : String(error) }
          );
          return undefined;
        }
      },
      fetchRemoteRows: async ({ scope, since, forceFullSync, signal }) => {
        // A full sync re-derives everything; never answer it from the enrichment cache.
        // MYK9-3234: the passes of one cold start share what the pass before them just looked
        // up, but a refresh the user asked for always looks everything up again.
        if (forceFullSync) {
          if (options?.forceFullSync === true) invalidateClassEnrichment();
          else invalidateStaleClassEnrichment();
        }
        // MYK9-2907: a cold or forced (full) trial-scoped pass names its trial now, so its
        // `trials` read overlaps the class fetch instead of following it.
        // MYK9-3232: with sibling trial passes running, enrichment reads `trials` once for all.
        if (scope.value && forceFullSync && this.activeClassPasses <= 1) {
          prefetchClassTrials(scope.value, signal);
        }
        // MYK9-3244: a cold unscoped full fetch reads together with the trials pass.
        const fetch = { scope, since, forceFullSync, signal };
        const bundled = await bundledFullRows('classes', this, fetch, past?.trialIds);
        const rows = bundled
          ? (bundled.rows as ClassRow[])
          : scope.value
            ? await this.classScopeReads.rows(scope.value, since, signal)
            : ((await fetchKeysetPages({
                background: true,
                base: () => supabase.from('classes').select(classReplicationSelect()),
                since,
                signal,
                scope: query => excludeIds(query, 'trial_id', past?.trialIds),
              })) as unknown as ClassRow[]);
        if (scope.value && forceFullSync && rows.length === 0) noteTrialHadNoClasses(scope.value);
        const owed = await this.fetchOwedClassRows(rows, scope, past?.trialIds);
        // The bundle's lookups cover its own rows only, never owed rows riding along.
        const lookups = usableLookups(bundled, owed.length === 0);
        return this.enrichClassRows([...rows, ...owed], answered, lookups);
      },
      getRemoteUpdatedAt: remote => parseUpdatedAtMs(remote.updated_at),
      filterLocalRows: (rows, scope) =>
        scope.value
          ? rows.filter(r => r.trialId === scope.value)
          : rows.filter(r => !(r.trialId && past?.trialIds.has(r.trialId))),
      localScopeIndex: 'trial',
      resolveConflict: (local, remote) => this.resolveConflict(local, remote),
      // MYK9-2346: hard-deleted classes leave on a full sync. The engine keeps dirty rows and
      // pending writes, and skips cleanup after a fetch short of the count (getRemoteRowCount).
      cleanupStaleRowsOnFullSync: true,
    };

    const result = await syncReplicatedTable(
      this,
      adapter,
      { value: syncScopeId },
      {
        forceFullSync: options?.forceFullSync === true || backfill,
        incrementalBufferMs: REPLICATION_INCREMENTAL_BUFFER_MS_HIGH_CHURN,
        ...(options?.signal ? { signal: options.signal } : {}),
      }
    );

    // MYK9-2923: a boundary that ran between enrichment and the row writes lets the old role's
    // counts land after the scrub, or while it still runs. Scrub again (it also resets the
    // watermarks) and settle nothing. The bare scrub, not `clearCachedHideCounts`: it must not
    // bump the generation, or every overlapping sync would read this one's strip as a boundary.
    const crossedBoundary =
      this.hideCountBoundaryActive || boundaryAtStart !== this.hideCountBoundaryGeneration;
    if (crossedBoundary) await this.scrubCachedHideCounts();
    if (result.success && !crossedBoundary) await this.settleAppliedOwed(answered, dirtyAtStart);
    if (result.success && !syncScopeId) commitExclusion(this.getTableName(), past?.trialIds);
    if (result.success) classColumnsBackfill.settle(syncScopeId);

    if (!result.success && result.error && !isAbortSyncError(result.error)) {
      logger.error(`[${this.getTableName()}] Sync failed:`, result.error);
      return { ...result, error: getSyncErrorMessage(result.error) };
    }

    return result;
  }

  protected resolveConflict(local: ReplicatedClass, remote: ReplicatedClass): ReplicatedClass {
    // Server-authoritative for class config. The Phase 1h visibility fields are
    // enrichment-only (not on the raw row), so any sync path that didn't enrich
    // carries them as undefined — preserve the prior values rather than wiping
    // an already-enriched class.
    const merged: ReplicatedClass = {
      ...remote,
      selfCheckinEnabled: remote.selfCheckinEnabled ?? local.selfCheckinEnabled,
      visibilityPreset: remote.visibilityPreset ?? local.visibilityPreset,
      timeLimitRule: remote.timeLimitRule ?? local.timeLimitRule,
    };

    // MYK9-494: judge NAMES are enrichment too, and their resolver is allowed to fail (the
    // catch at fetchRemoteRows swallows it). `judgeResolved === false` therefore means
    // "unknown", not "no judge" — committing it would regress a correct schedule to
    // `Judge TBD` on an incremental re-fetch that had nothing to do with the judge.
    //
    // Retained ONLY when the remote row still carries a confirmed assignment for the SAME
    // person: a removed or swapped judge must not keep the old name on the board.
    const keepCachedJudgeName =
      remote.judgeResolved !== true &&
      remote.judgeId !== undefined &&
      remote.judgeId === local.judgeId &&
      (local.judgeFirstName !== undefined || local.judgeLastName !== undefined);

    if (!keepCachedJudgeName) return merged;

    return {
      ...merged,
      judgeName: local.judgeName,
      judgeFirstName: local.judgeFirstName,
      judgeLastName: local.judgeLastName,
      judgeResolved: local.judgeResolved,
    };
  }
}
