/**
 * ReplicatedTrialsTable - Offline-first trial data replication for myK9Show
 *
 * Manages trial data with offline support using @myk9/replication.
 * Trials are date-specific events within a show.
 */

import { asBackgroundRead } from '@/services/database/requestScheduler/backgroundRead';
import {
  ReplicatedTable,
  syncReplicatedTable,
  parseUpdatedAtMs,
  REPLICATION_INCREMENTAL_BUFFER_MS,
  type MutationManager,
  type RowRefetchAdapter,
  type SyncReplicatedTableAdapter,
  type SyncOptions,
  type SyncResult,
} from '@myk9/replication';
import { logger } from '@myk9/core';
import { features } from '@/config/features';
import { bundledUnscopedCount, bundledUnscopedRows } from './classBundle';
import { fetchKeysetPages } from './keysetPager';
import {
  commitExclusion,
  excludeIds,
  exclusionShrank,
  getPastShowsFilter,
} from './pastShowsFilter';
import { supabase } from '@/services/database/supabaseClient';
import { getSyncErrorMessage, isAbortSyncError } from './syncErrorUtils';
import { PendingDeletes } from './pendingDeletes';
import type { Database } from '@/types/supabase';

/**
 * Database row type from Supabase schema
 */
type TrialRow = Database['public']['Tables']['trials']['Row'];

/**
 * App-level Trial type with camelCase fields and sync metadata
 */
export interface ReplicatedTrial {
  id: string;
  showId?: string | undefined;
  name: string;
  date: string;
  trialNumber?: string | undefined;
  status?: string | undefined;
  maxEntriesPerDog?: number | undefined;
  maxTotalEntries?: number | undefined;
  maxEntriesPerHandler?: number | undefined;
  trialType?: string | undefined;
  plannedStartTime?: string | undefined;
  actualStartTime?: string | undefined;
  actualEndTime?: string | undefined;
  eventNumber?: string | undefined;
  displayOrder?: number | undefined;
  category?: string | undefined;
  imageUrl?: string | undefined;
  /**
   * MYK9-1514: `false` turns the judge's stale-class prompt off for this trial. Undefined (the
   * column is NULL, or not pushed yet) means enabled.
   */
  autoCompleteStaleClasses?: boolean | undefined;
  /** MYK9-1945: the status the close step overwrote with completed; set by close, cleared by reopen. */
  statusBeforeClose?: string | null | undefined;
  /** IANA timezone (migration 192 default 'America/New_York'); drives show-local date logic. */
  timezone?: string | undefined;
  /** Sanctioning body (migration 192 default 'AKC'); drives registry-aware copy + class structure. */
  registryId?: string | undefined;

  // Extra fields for scoring
  trial_date?: string | undefined;
  trial_number?: string | undefined;

  deletedAt?: string | undefined;

  // Sync metadata
  _version?: number | undefined;
  _lastModified?: Date | undefined;
  _lastModifiedBy?: string | undefined;
  _syncStatus?: 'synced' | 'pending' | 'error' | 'conflict' | undefined;
  _localOnly?: boolean | undefined;
}

/** MYK9-1945: absent until the migration is applied, so an older row reads as unset, not null. */
/**
 * MYK9-2450: DB columns only a deliberate act writes (close-out, reopen, a secretary setting the
 * status or the actual times, or flipping the stale-class switch, MYK9-2499), paired with the
 * `ReplicatedTrial` key a caller sets to change them. Since MYK9-2636 `updateTrial` sends only
 * the columns its edit changes (the replication core's `writeAndQueueUpdate`), so this list no
 * longer guards what an edit sends. It serves the rebase path only: `rebuildUpdatePayload` leaves
 * these out so a queued deliberate change keeps its queued value, and a queue written before
 * explicit keys existed drains without them. Same shape as classes (`SERVER_OWNED_CLASS_COLUMNS`).
 */
const SERVER_OWNED_TRIAL_COLUMNS: ReadonlyArray<readonly [string, keyof ReplicatedTrial]> = [
  ['status', 'status'],
  ['actual_start_time', 'actualStartTime'],
  ['actual_end_time', 'actualEndTime'],
  ['status_before_close', 'statusBeforeClose'],
  ['auto_complete_stale_classes', 'autoCompleteStaleClasses'],
];

const LEGACY_OMITTED_TRIAL_KEYS_SERVER_WINS: readonly string[] = SERVER_OWNED_TRIAL_COLUMNS.map(
  ([dbKey]) => dbKey
);

function statusBeforeCloseFromRow(row: object): Pick<ReplicatedTrial, 'statusBeforeClose'> {
  if (!('status_before_close' in row)) return {};
  return { statusBeforeClose: (row.status_before_close as string | null | undefined) ?? null };
}

/**
 * Convert database row to app Trial type
 */
export function rowToTrial(row: TrialRow): ReplicatedTrial {
  return {
    id: String(row.id),
    showId: row.show_id ?? undefined,
    name: row.name,
    date: row.date,
    trialNumber: row.trial_number ?? undefined,
    status: row.status ?? undefined,
    maxEntriesPerDog: row.max_entries_per_dog ?? undefined,
    maxTotalEntries: row.max_total_entries ?? undefined,
    maxEntriesPerHandler: row.max_entries_per_handler ?? undefined,
    trialType: row.trial_type ?? undefined,
    plannedStartTime: row.planned_start_time ?? undefined,
    actualStartTime: row.actual_start_time ?? undefined,
    actualEndTime: row.actual_end_time ?? undefined,
    eventNumber: row.event_number ?? undefined,
    displayOrder: row.display_order ?? undefined,
    category: row.category ?? undefined,
    imageUrl: row.image_url ?? undefined,
    autoCompleteStaleClasses: row.auto_complete_stale_classes ?? undefined,
    timezone: row.timezone ?? undefined,
    registryId: row.registry_id ?? undefined,
    ...statusBeforeCloseFromRow(row),
    deletedAt: row.deleted_at ?? undefined,

    // Map additional fields (from any as they might be missing in older types)
    trial_date: row.date,
    trial_number: row.trial_number ?? undefined,
  };
}

export class ReplicatedTrialsTable extends ReplicatedTable<ReplicatedTrial> {
  /** Most recent mutation ID from a create/update operation */
  private _lastMutationId: string | null = null;

  /** Trials this device deleted and has queued (MYK9-762). */
  readonly pendingDeletes = new PendingDeletes('trials');

  constructor() {
    super('trials', { logger });
  }

  override setMutationManager(manager: MutationManager): void {
    super.setMutationManager(manager);
    this.pendingDeletes.attach(manager);
  }

  /** Get the mutation ID from the last create/update operation */
  get lastMutationId(): string | null {
    return this._lastMutationId;
  }

  /** Map UI trial status to DB CHECK constraint values.
   *  Allowed: 'upcoming', 'in_progress', 'completed', 'cancelled' (migration 071). */
  private mapTrialStatusToDb(uiStatus: string | undefined): string {
    switch (uiStatus) {
      case 'In Progress':
      case 'in_progress':
        return 'in_progress';
      case 'Completed':
      case 'completed':
        return 'completed';
      case 'Cancelled':
      case 'cancelled':
        return 'cancelled';
      case 'Scheduled':
      case 'Upcoming':
      case 'upcoming':
      default:
        return 'upcoming';
    }
  }

  /**
   * Convert app-level Trial to Supabase row format (snake_case).
   * Strips sync metadata fields (_version, _lastModified, etc.)
   */
  private toSupabaseRow(trial: ReplicatedTrial): Record<string, unknown> {
    return {
      id: trial.id,
      show_id: trial.showId ?? null,
      name: trial.name,
      date: trial.date,
      trial_number: trial.trialNumber ?? null,
      status: this.mapTrialStatusToDb(trial.status),
      max_entries_per_dog: trial.maxEntriesPerDog ?? null,
      max_total_entries: trial.maxTotalEntries ?? null,
      max_entries_per_handler: trial.maxEntriesPerHandler ?? null,
      trial_type: trial.trialType ?? null,
      planned_start_time: trial.plannedStartTime ?? null,
      actual_start_time: trial.actualStartTime ?? null,
      actual_end_time: trial.actualEndTime ?? null,
      event_number: trial.eventNumber ?? null,
      display_order: trial.displayOrder ?? null,
      category: trial.category ?? null,
      image_url: trial.imageUrl ?? null,
      // MYK9-1514: only sent once set, so a trial nobody touched never writes a column an
      // older database may not have yet.
      ...(trial.autoCompleteStaleClasses !== undefined && {
        auto_complete_stale_classes: trial.autoCompleteStaleClasses,
      }),
      // MYK9-1945: only sent once set (null clears it on reopen), like the column above.
      ...(trial.statusBeforeClose !== undefined && {
        status_before_close: trial.statusBeforeClose,
      }),
      // Registry (migration 192) — the write side of the registry column. Default to 'AKC'
      // (the DB default) when unset so this never writes NULL into the NOT-NULL column.
      registry_id: trial.registryId ?? 'AKC',
      // Timezone (MYK9-831) — the write side of the offline-first sync path.
      // Default to the column's own default when unset for the same reason.
      timezone: trial.timezone ?? 'America/New_York',
      updated_at: new Date().toISOString(),
    };
  }

  protected override rebuildUpdatePayload(trial: ReplicatedTrial): Record<string, unknown> {
    // Resend after an OCC token advance: rebuilt from local data, which cannot know the original
    // mutation's `updates`. Strip every server-owned column; the mutation queue restores only the
    // keys the original payload carried on purpose (MYK9-2450, as classes do).
    const payload = this.toSupabaseRow(trial);
    for (const [dbKey] of SERVER_OWNED_TRIAL_COLUMNS) delete payload[dbKey];
    return payload;
  }

  protected override getLegacyOmittedKeysServerWins(): readonly string[] {
    return LEGACY_OMITTED_TRIAL_KEYS_SERVER_WINS;
  }

  /**
   * Reads rows by id the way `sync` does, so a full-row UPDATE rejected for a
   * stale OCC token can re-fetch its row and rebase or surface (MYK9-771).
   */
  protected override getRowRefetchAdapter(): RowRefetchAdapter<TrialRow, ReplicatedTrial> {
    return {
      fetchRowsById: async ids => {
        const { data, error } = await supabase.from('trials').select('*').in('id', ids);
        if (error) throw new Error(`Supabase query failed: ${error.message}`);
        return data ?? [];
      },
      getRemoteId: remote => String(remote.id),
      toLocalRow: rowToTrial,
      rebuildUpdatePayload: trial => this.rebuildUpdatePayload(trial),
    };
  }

  async sync(syncScopeId: string, options?: Partial<SyncOptions>): Promise<SyncResult> {
    logger.log(`[${this.getTableName()}] Starting sync`);

    // Rows with a queued DELETE, read after each fetch so a full fetch cannot
    // bring back a trial this device deleted before the DELETE uploads.
    let queuedDeleteIds = new Set<string>();
    const skippedTombstoneIds = new Set<string>();
    // MYK9-2913: an unscoped pass leaves completed shows out (null when it leaves nothing out).
    const past = await getPastShowsFilter(syncScopeId);
    // A show that left the exclusion has old timestamps: one full sync backfills its trials.
    const backfill = !syncScopeId && exclusionShrank(this.getTableName(), past?.showIds);

    const adapter: SyncReplicatedTableAdapter<TrialRow, ReplicatedTrial> = {
      ...this.getRowRefetchAdapter(),
      // A trial deleted here but not yet uploaded is still on the server; it
      // must not read as a missing row (MYK9-762).
      getPendingDeleteIds: ({ scope }) =>
        this.pendingDeletes.coveredIds(scope.value, past?.showIds),
      countsTowardRemoteCoverage: remote => !remote.deleted_at,
      getRemoteRowCount: async ({ scope, signal }) => {
        try {
          // MYK9-3244 spike: a cold unscoped pass counts together with the classes pass.
          if (
            features.classBundle &&
            !scope.value &&
            !(await this.getSyncMetadata(''))?.lastFullSyncAt
          ) {
            const bundled = await bundledUnscopedCount('trials', past?.showIds, signal);
            if (bundled !== null) return bundled;
          }
          let query = asBackgroundRead(
            supabase.from('trials').select('id', { count: 'exact', head: true })
          ).is('deleted_at', null);

          if (scope.value) {
            query = query.eq('show_id', scope.value);
          }
          query = excludeIds(query, 'show_id', past?.showIds);

          const { count, error } = await query;
          if (error) {
            logger.warn(
              `[${this.getTableName()}] Trials coverage count unavailable; continuing sync`,
              'replication',
              { message: error.message }
            );
            return undefined;
          }

          return count ?? 0;
        } catch (error) {
          logger.warn(
            `[${this.getTableName()}] Trials coverage count unavailable; continuing sync`,
            'replication',
            { message: error instanceof Error ? error.message : String(error) }
          );
          return undefined;
        }
      },
      fetchRemoteRows: async ({ scope, since, cache, signal, forceFullSync }) => {
        // MYK9-3244 spike: a cold unscoped full fetch reads together with the classes pass.
        const bundled =
          features.classBundle && !scope.value && forceFullSync && since <= 0
            ? await bundledUnscopedRows('trials', past?.showIds, signal)
            : null;
        const rows = (bundled?.rows ?? await fetchKeysetPages({
          background: true,
          base: () => supabase.from('trials').select('*'),
          since,
          signal,
          scope: query =>
            excludeIds(
              scope.value ? query.eq('show_id', scope.value) : query,
              'show_id',
              past?.showIds
            ),
        })) as unknown as TrialRow[];

        // Tombstones are positive server evidence, including when the last active
        // trial was deleted. The atomic engine helper protects dirty rows AND
        // concurrent queued writes; never use an unconditional local delete.
        const tombstones = rows.filter(row => row.deleted_at);
        await cache.deleteIfClean(
          tombstones.map(row => String(row.id)),
          new Map(
            tombstones
              .filter(row => typeof row.version === 'number')
              .map(row => [String(row.id), row.version])
          )
        );
        for (const row of tombstones) {
          // Only dirty retained rows enter OCC reconciliation. Clean rows kept
          // by the atomic version/queue guard must not be overwritten below.
          if (!(await this.getReplicatedRow(String(row.id)))?.isDirty) {
            skippedTombstoneIds.add(String(row.id));
          }
        }
        queuedDeleteIds = await this.pendingDeletes.allIds();
        return rows;
      },
      shouldSkipRemoteRow: (remote, { local }) =>
        queuedDeleteIds.has(String(remote.id)) ||
        Boolean(remote.deleted_at && (!local || skippedTombstoneIds.has(String(remote.id)))),
      getRemoteUpdatedAt: remote => parseUpdatedAtMs(remote.updated_at),
      filterLocalRows: (rows, scope) =>
        rows.filter(
          r =>
            !r.deletedAt &&
            (!scope.value || r.showId === scope.value) &&
            !(r.showId && past?.showIds.has(r.showId))
        ),
      localScopeIndex: 'show',
      resolveConflict: (_local, remote) => remote,
      // Retain cleanup for legacy hard deletes (MYK9-762). The
      // fetch is filtered by show exactly as filterLocalRows is, so a full
      // fetch returns every trial of the scope; the engine keeps other shows'
      // trials and skips the cleanup after a fetch short of the server count.
      cleanupStaleRowsOnFullSync: true,
    };

    const result = await syncReplicatedTable(
      this,
      adapter,
      { value: syncScopeId },
      {
        forceFullSync: options?.forceFullSync === true || backfill,
        incrementalBufferMs: REPLICATION_INCREMENTAL_BUFFER_MS,
        ...(options?.signal ? { signal: options.signal } : {}),
        ...(options?.changeProbe ? { changeProbe: options.changeProbe } : {}),
      }
    );

    if (result.success && !syncScopeId) commitExclusion(this.getTableName(), past?.showIds);

    if (!result.success && result.error && !isAbortSyncError(result.error)) {
      logger.error(`[${this.getTableName()}] Sync failed:`, result.error);
      return { ...result, error: getSyncErrorMessage(result.error) };
    }

    return result;
  }

  protected resolveConflict(_local: ReplicatedTrial, remote: ReplicatedTrial): ReplicatedTrial {
    return remote;
  }

  /**
   * Get trials by show ID, through the show index (MYK9-792)
   */
  async getTrialsByShow(showId: string): Promise<ReplicatedTrial[]> {
    return (await this.getByShowOrThrow(showId))
      .filter(trial => !trial.deletedAt)
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }

  /**
   * Get trial by ID
   */
  async getTrialById(trialId: string): Promise<ReplicatedTrial | null> {
    const trial = await this.get(trialId);
    return trial?.deletedAt ? null : trial;
  }

  /**
   * Get trials by date
   */
  async getTrialsByDate(date: string): Promise<ReplicatedTrial[]> {
    const allTrials = await this.getAllOrThrow();
    return allTrials.filter(trial => !trial.deletedAt && trial.date === date);
  }

  /**
   * Create a new trial locally (queued for sync)
   * @param trial - Trial data (must include id)
   * @param showMutationId - Optional mutation ID of the parent show (for dependency tracking)
   * The mutation ID is available via `lastMutationId` for dependency tracking.
   */
  async createTrial(trial: ReplicatedTrial, showMutationId?: string): Promise<ReplicatedTrial> {
    const newTrial: ReplicatedTrial = {
      ...trial,
      _version: 1,
      _lastModified: new Date(),
      _syncStatus: 'pending',
      _localOnly: true,
    };

    const { mutationId } = await this.writeAndQueue(trial.id, newTrial, {
      operation: 'INSERT',
      payload: this.toSupabaseRow(newTrial),
      dependsOn: showMutationId ? [showMutationId] : undefined,
    });
    this._lastMutationId = mutationId;
    logger.log(`[${this.getTableName()}] Created new trial ${trial.id}`);
    return newTrial;
  }

  /**
   * Update trial (marks as dirty for sync)
   *
   * @param dependsOn mutation ids this update must upload AFTER. MYK9-490: when a show's
   *   organization changes, every trial's `registry_id` follows — and the server now refuses
   *   (SQLSTATE MK490) a trial whose registry disagrees with its show's organization. Without
   *   a dependency the two are independent queue entries, and `MutationUploadRunner` uploads
   *   an independent mutation even while an earlier one is held back (backoff, an unresolved
   *   conflict, a containment window). The trial update would then land first, be refused, and
   *   be refused again on every retry until the show update finally went through. Naming the
   *   show mutation here makes the runner hold these until it lands. Mirrors `createTrial`.
   * @returns mutation ID if queued, null if no MutationManager
   */
  async updateTrial(
    trialId: string,
    updates: Partial<ReplicatedTrial>,
    dependsOn?: string[]
  ): Promise<string | null> {
    const currentTrial = await this.get(trialId);
    if (!currentTrial) {
      throw new Error(`Trial ${trialId} not found`);
    }

    const updatedTrial: ReplicatedTrial = {
      ...currentTrial,
      ...updates,
      _lastModified: new Date(),
      _syncStatus: 'pending',
    };

    // MYK9-2636 (was MYK9-2450's deny-list): the merge above carries this device's cached
    // status, actual times and close record. The core sends only what this edit changes, so a
    // stale copy cannot reopen a trial another device closed, or wipe what close recorded.
    const { mutationId } = await this.writeAndQueueUpdate(
      trialId,
      {
        before: currentTrial,
        updates,
        after: updatedTrial,
        toRow: trial => this.toSupabaseRow(trial),
      },
      { dependsOn: dependsOn && dependsOn.length > 0 ? dependsOn : undefined }
    );
    this._lastMutationId = mutationId;
    logger.log(`[${this.getTableName()}] Updated trial ${trialId}`);
    return mutationId;
  }
}

// Singleton export
export const replicatedTrialsTable = new ReplicatedTrialsTable();
