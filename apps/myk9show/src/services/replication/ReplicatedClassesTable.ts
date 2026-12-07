/**
 * ReplicatedClassesTable - Offline-first class data replication for myK9Show
 *
 * Manages class data with offline support using @myk9/replication.
 * Classes are competition categories within a trial.
 */

import {
  ReplicatedTable,
  databaseManager,
  syncReplicatedTable,
  parseUpdatedAtMs,
  REPLICATION_INCREMENTAL_BUFFER_MS_HIGH_CHURN,
  REPLICATION_STORES,
  type DirtyRowComparePolicy,
  type MutationManager,
  type ReplicatedRow,
  type RowRefetchAdapter,
  type SyncReplicatedTableAdapter,
  type SyncOptions,
  type SyncResult,
} from '@myk9/replication';
import { logger } from '@myk9/core';
import { supabase } from '@/services/database/supabaseClient';
import { fetchKeysetPages } from './keysetPager';
import { getSyncErrorMessage, isAbortSyncError } from './syncErrorUtils';
import { createInFlightSharer, type ShareRead } from '@/services/database/_shared/shareInFlight';
import { readPersistedAuthUserId } from '@/services/database/persistedAuthUserId';
import {
  HideCountLookupFailedError,
  affectsClassEnrichment,
  invalidateClassEnrichment,
  resolveClassEnrichment,
} from './classEnrichmentCache';
import type { ClassEnrichment } from './classEnrichmentCache';
import {
  clearHideCountsOwed,
  markHideCountsOwed,
  OWED_CLASS_FETCH_CHUNK,
  owedHideCountClassIds,
  settleHideCountsOwed,
} from './hideCountsOwed';
import type { JudgeNameParts } from '@/services/database/_shared/judgeNamesByClass';
import { resolveClassJudgeFields } from '@/services/database/_shared/classJudgeFields';
import { CLASS_AUTHENTICATED_COLUMN_SELECT } from '@/services/database/classes/reads';
import type { Database } from '@/types/supabase';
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

/**
 * Database row type from Supabase schema
 */
type ClassRow = Database['public']['Tables']['classes']['Row'];

/**
 * App-level Class type with camelCase fields and sync metadata
 */
export interface ReplicatedClass {
  id: string;
  trialId?: string | undefined;
  templateId?: string | undefined;
  name: string;
  description?: string | undefined;
  entryFee?: number | undefined;
  jumpHeights?: string[] | undefined;
  maxEntries?: number | undefined;
  /** `classes.allow_waitlist`: null follows the show's "Allow wait lists" (MYK9-1019). */
  allowsWaitlist?: boolean | null | undefined;
  maxDogsPerHandler?: number | undefined;
  level?: string | undefined;
  breedRestrictions?: string[] | undefined;
  ageMin?: number | undefined;
  ageMax?: number | undefined;
  heightMin?: number | undefined;
  heightMax?: number | undefined;
  handlerAgeMin?: number | undefined;
  handlerAgeMax?: number | undefined;
  startTime?: string | undefined;
  revisedExpectedStart?: string | null | undefined;
  /** MYK9-1513: briefing | break | offline_scoring while in_progress, else null. */
  ringPhase?: string | null | undefined;
  /** MYK9-1513: the briefing time or "Break until" time (time of day) for a briefing/break phase. */
  ringPhaseTime?: string | null | undefined;
  /** MYK9-1945: the status the close step overwrote with completed; set by close, cleared by reopen. */
  statusBeforeClose?: string | null | undefined;
  /** MYK9-1969: true = judged on paper, false = on devices, null = follows the show's switch. */
  scoresOnPaper?: boolean | null | undefined;
  estimatedDuration?: number | undefined;

  // Scent Work specific fields (camelCase)
  element?: string | undefined;
  section?: string | undefined;
  areaCount?: number | undefined;
  timeLimitSeconds?: number | undefined;
  timeLimitArea2Seconds?: number | undefined;
  timeLimitArea3Seconds?: number | undefined;
  /** MYK9-2120: when a time limit last changed; stamped by the server, read-only here. */
  timeLimitSetAt?: string | null | undefined;
  judgeName?: string | undefined;
  judgeId?: string | undefined;
  judgeFirstName?: string | undefined;
  judgeLastName?: string | undefined;
  /**
   * MYK9-494: whether the `get_show_judges` enrichment actually ran for this row's show.
   * `false` means the judge fields above are "unknown", NOT "no judge" — see resolveConflict.
   */
  judgeResolved?: boolean | undefined;
  classStatus?: string | undefined;
  /**
   * Resolved visibility-cascade values, denormalized at sync time so the
   * at-show surface works offline (Phase 1h). `visibilityPreset` is displayed
   * in the ClassDetailsPopover; `selfCheckinEnabled` is ALSO consumed by the
   * ringside SortableEntryCard self-check-in gate (`classInfo.selfCheckin`) — so
   * this is enforcement-relevant, not purely cosmetic. It is eventually
   * consistent: refreshed whenever the class row syncs, but a settings-only edit
   * (no class-row change) won't reflect until the next full sync. Acceptable
   * because /at-show is staff-only (STAFF_ROLES), and staff bypass the
   * self-check-in gate via `canCheckInDogs`; exhibitor-facing self-check-in
   * enforcement stays on the live online hook. Replicating the raw cascade
   * tables (real-time offline) is the deferred alternative.
   */
  selfCheckinEnabled?: boolean | undefined;
  visibilityPreset?: string | undefined;
  totalEntriesCount?: number | undefined;
  /** Count of checked-in entries; drives judge check-in progress offline. */
  checkedInCount?: number | undefined;
  /** Count of judged entries; drives the judge dashboard's live progress overlay. */
  scoredCount?: number | undefined;
  classOrder?: number | undefined;
  /** Secretary-controlled display order within a trial (per-column Kanban reorder). */
  displayOrder?: number | undefined;
  isCompleted?: boolean | undefined;

  /**
   * Class-status override marker (migration 20260712180000). `'derived'` = the
   * server derivation owns `status`; `'manual'` = a secretary Mark Complete/Started
   * pinned it, and the server derivation must not overwrite it. Written in the same
   * offline-first replicated payload as the manual status change.
   */
  statusSource?: string | undefined;
  /**
   * Server-stamped when a late expected entry reopens a closed class. Drives the
   * show-map class-level attention reason. Written back via toSupabaseRow ONLY when
   * a mutation explicitly sets it — a secretary Mark Complete clears it (null); an
   * unrelated edit leaves it out (MYK9-2636), so it never echoes the stale server
   * value. Also cleared server-side on legitimate completion.
   */
  reopenedAfterCloseoutAt?: string | null | undefined;

  // Pipeline workflow flags (secretary review/publish flow)
  isScoringFinalized?: boolean | undefined;
  isResultsReviewed?: boolean | undefined;
  resultsReleasedAt?: string | null | undefined;
  results_released_at?: string | null | undefined;
  resultsReleasedBy?: string | null | undefined;
  results_released_by?: string | null | undefined;
  /**
   * MYK9-1030: the judge's end-of-day sign-off on the marked catalog. Written ONLY through the
   * sign-off RPCs (`setJudgeSignOff`), never by `toSupabaseRow`, so an unrelated class edit can
   * never echo a stale value back. `judgeSignedOffBy` is the auth uid of whoever recorded it.
   */
  judgeSignedOffAt?: string | null | undefined;
  judgeSignedOffBy?: string | null | undefined;
  /**
   * MYK9-1031: the secretary's "scores match the paper" check (`classes.results_verified_at` /
   * `_by`). Read-only here: it is saved by calling the RPCs directly while online and reaches this
   * replica only by the ordinary class sync, never by `toSupabaseRow` and never queued.
   */
  resultsVerifiedAt?: string | null | undefined;
  resultsVerifiedBy?: string | null | undefined;

  // Scoring rule fields (from sport template, baked in at class creation)
  timerMode?: string | undefined;
  hidesKnown?: boolean | undefined;
  distractionCount?: number | undefined;
  /**
   * `classes.num_hides` — the scent-work hide count. Undefined means "not pinned
   * by the rule" (the judge sets it at the ring); it is NOT a synonym for 1, the
   * column's DB default, which is why toSupabaseRow writes an explicit null.
   * Replication derives public fixed totals from `sport_class_rules`; protected
   * judge-set totals arrive only through the authorized show-scoped RPC.
   */
  hideCount?: number | undefined;
  /**
   * Local-only: the max-time rule the judge may choose within, resolved at sync
   * from sport_class_rules (MYK9-1086), tagged with the element/level it was
   * resolved for so a stale one is detectable. Never uploaded.
   */
  timeLimitRule?: TimeLimitRule | undefined;

  // Scent Work specific fields (snake_case for Compatibility with older hooks)
  trial_id?: string | undefined;
  area_count?: number | undefined;
  time_limit_seconds?: number | undefined;
  time_limit_area2_seconds?: number | undefined;
  time_limit_area3_seconds?: number | undefined;

  // Timing fields (used for class completion tracking)
  actual_start_time?: string | undefined;
  actual_end_time?: string | undefined;
  deletedAt?: string | undefined;

  // Sync metadata
  _version?: number | undefined;
  _lastModified?: Date | undefined;
  _lastModifiedBy?: string | undefined;
  _syncStatus?: 'synced' | 'pending' | 'error' | 'conflict' | undefined;
  _localOnly?: boolean | undefined;
}

/**
 * Convert database row to app Class type.
 * Exported for unit tests of the DB→domain field mapping.
 */
export function rowToClass(row: ClassRow): ReplicatedClass {
  // Cast to Record for accessing fields not in the Supabase schema type
  const dbRow = row as ClassRow & Record<string, unknown>;
  // MYK9-494: assignment graph + get_show_judges enrichment; `classes.judge_name` is gone.
  const judge = resolveClassJudgeFields({
    judge_assignments: dbRow.judge_assignments,
    _judge: dbRow._judge as JudgeNameParts | null | undefined,
    _judgeResolved: dbRow._judgeResolved as boolean | undefined,
  });
  return {
    id: String(row.id),
    trialId: row.trial_id ?? undefined,
    templateId: (dbRow.template_id as string | undefined) ?? undefined,
    name: row.name,
    description: row.description ?? undefined,
    entryFee: row.entry_fee ?? undefined,
    jumpHeights: row.jump_heights ?? undefined,
    maxEntries: row.max_entries ?? undefined,
    allowsWaitlist: row.allow_waitlist,
    maxDogsPerHandler: row.max_dogs_per_handler ?? undefined,
    level: row.level ?? undefined,
    breedRestrictions: row.breed_restrictions ?? undefined,
    ageMin: row.age_min ?? undefined,
    ageMax: row.age_max ?? undefined,
    heightMin: row.height_min ?? undefined,
    heightMax: row.height_max ?? undefined,
    handlerAgeMin: row.handler_age_min ?? undefined,
    handlerAgeMax: row.handler_age_max ?? undefined,
    startTime: row.start_time ?? undefined,
    revisedExpectedStart: (dbRow.revised_expected_start as string | null | undefined) ?? null,
    ...ringPhaseFromRow(dbRow),
    statusBeforeClose: (dbRow.status_before_close as string | null | undefined) ?? null,
    scoresOnPaper: (dbRow.scores_on_paper as boolean | null | undefined) ?? null,
    estimatedDuration: row.estimated_duration ?? undefined,

    // CamelCase fields
    element: (dbRow.element as string | undefined) ?? undefined,
    section: (dbRow.section as string | undefined) ?? undefined,
    // The column is `num_areas`; `area_count` has never existed on
    // public.classes. Reading the wrong name left areaCount permanently
    // undefined, which also made toDbRow write `num_areas: null` back on every
    // class update (MYK9-198).
    areaCount: (dbRow.num_areas as number | undefined) ?? undefined,
    timeLimitSeconds: (dbRow.time_limit_seconds as number | undefined) ?? undefined,
    timeLimitArea2Seconds: (dbRow.time_limit_area2_seconds as number | undefined) ?? undefined,
    timeLimitArea3Seconds: (dbRow.time_limit_area3_seconds as number | undefined) ?? undefined,
    timeLimitSetAt: (dbRow.time_limit_set_at as string | null | undefined) ?? null,
    judgeName: judge.name,
    judgeId: judge.personId,
    judgeFirstName: judge.firstName,
    judgeLastName: judge.lastName,
    judgeResolved: judge.resolved,
    classStatus: (dbRow.class_status as string | undefined) ?? row.status ?? undefined,
    statusSource: (dbRow.status_source as string | undefined) ?? undefined,
    reopenedAfterCloseoutAt:
      (dbRow.reopened_after_closeout_at as string | null | undefined) ?? null,
    totalEntriesCount: (dbRow.total_entries_count as number | undefined) ?? undefined,
    checkedInCount: (dbRow.checked_in_count as number | undefined) ?? undefined,
    scoredCount: (dbRow.scored_count as number | undefined) ?? undefined,
    classOrder: (dbRow.class_order as number | undefined) ?? undefined,
    displayOrder: (dbRow.display_order as number | undefined) ?? undefined,
    isCompleted: (dbRow.is_completed as boolean | undefined) ?? false,

    // Pipeline workflow flags
    isScoringFinalized: row.is_scoring_finalized ?? false,
    isResultsReviewed: row.is_results_reviewed ?? false,
    resultsReleasedAt: row.results_released_at ?? null,
    results_released_at: row.results_released_at ?? null,
    resultsReleasedBy: row.results_released_by ?? null,
    results_released_by: row.results_released_by ?? null,
    judgeSignedOffAt: row.judge_signed_off_at ?? null,
    judgeSignedOffBy: row.judge_signed_off_by ?? null,
    resultsVerifiedAt: row.results_verified_at ?? null,
    resultsVerifiedBy: row.results_verified_by ?? null,

    // Scoring rule fields
    timerMode: (dbRow.timer_mode as string | undefined) ?? undefined,
    hidesKnown: (dbRow.hides_known as boolean | undefined) ?? undefined,
    distractionCount: (dbRow.distraction_count as number | undefined) ?? undefined,
    hideCount: (dbRow.num_hides as number | null | undefined) ?? undefined,

    // Snake_case fields (compatibility)
    trial_id: row.trial_id ?? undefined,
    area_count: (dbRow.area_count as number | undefined) ?? undefined,
    time_limit_seconds: (dbRow.time_limit_seconds as number | undefined) ?? undefined,
    time_limit_area2_seconds: (dbRow.time_limit_area2_seconds as number | undefined) ?? undefined,
    time_limit_area3_seconds: (dbRow.time_limit_area3_seconds as number | undefined) ?? undefined,

    // Timing fields
    actual_start_time: (dbRow.actual_start_time as string | undefined) ?? undefined,
    actual_end_time: (dbRow.actual_end_time as string | undefined) ?? undefined,
    deletedAt: row.deleted_at ?? undefined,
  };
}

/** MYK9-1513: the ring phase pair, DB → replica. */
function ringPhaseFromRow(dbRow: Record<string, unknown>) {
  return {
    ringPhase: (dbRow.ring_phase as string | null | undefined) ?? null,
    ringPhaseTime: (dbRow.ring_phase_time as string | null | undefined) ?? null,
  };
}

/** MYK9-1513: the ring phase pair, replica → DB. */
function ringPhaseToRow(cls: Pick<ReplicatedClass, 'ringPhase' | 'ringPhaseTime'>) {
  return { ring_phase: cls.ringPhase ?? null, ring_phase_time: cls.ringPhaseTime ?? null };
}

/**
 * DB columns whose values are server-owned/derived, paired with the camelCase
 * `ReplicatedClass` key a caller sets to change them. The server derivation owns
 * `status`; a secretary Mark Complete/Started sets `status_source='manual'`; the
 * pipeline owns `is_scoring_finalized`; the server stamps
 * `reopened_after_closeout_at`. `rowToClass` reads all four back as always-defined
 * (NOT NULL / `?? false` / `?? null`), so a full merged row re-emits stale local
 * values on every unrelated `updateClass`, clobbering server-derived state until
 * the next inbound sync heals it. Since MYK9-2636 `updateClass` sends only the columns its
 * edit changes (the replication core's `writeAndQueueUpdate`), so this list no longer guards
 * what an edit sends. It now serves the rebase path only: `rebuildUpdatePayload` leaves these
 * out so a queued deliberate change (a manual Mark Complete) keeps its queued value, and a
 * queue written before explicit keys existed drains without them.
 *
 * `ring_phase` / `ring_phase_time` (MYK9-1513) join them: the server clears the phase when
 * the class leaves in_progress (trg_classes_clear_ring_phase), so an unrelated edit must not
 * re-emit a stale local phase.
 *
 * `num_hides` joins them for the mirror-image reason: it is baked in at creation
 * from the sport rule, not server-derived, but a row cached before `hideCount`
 * existed reads back as `undefined`, and incremental sync never refetches an
 * unchanged class to heal it. Emitting `num_hides: null` on an unrelated edit or
 * its rebase would clear a correct hide count — and the write's own `updated_at`
 * bump would then propagate the loss back on the next sync. INSERTs send the whole
 * row, so a newly created class still writes its explicit null instead of silently
 * taking the column's DEFAULT 1.
 */
const SERVER_OWNED_CLASS_COLUMNS: ReadonlyArray<readonly [string, keyof ReplicatedClass]> = [
  ['status', 'classStatus'],
  ['status_source', 'statusSource'],
  ['is_scoring_finalized', 'isScoringFinalized'],
  ['reopened_after_closeout_at', 'reopenedAfterCloseoutAt'],
  ['num_hides', 'hideCount'],
  ['ring_phase', 'ringPhase'],
  ['ring_phase_time', 'ringPhaseTime'],
  // MYK9-1945: only the close/reopen step writes it, so an unrelated edit must not re-emit a stale local value.
  ['status_before_close', 'statusBeforeClose'],
  // MYK9-1970: set by the server when the Offline Scoring phase is chosen; an unrelated edit must not re-emit a stale local value.
  ['scores_on_paper', 'scoresOnPaper'],
];

/**
 * MYK9-1104: a device that marks a class complete writes `Completed` and its own
 * `actual_end_time`; the server's derived completion reads back as `completed`
 * with its own stamp. Both mean the class is complete, so the status compares in
 * the server's spelling and the stamp yields to the server's once the status
 * agrees. Any other status difference (the server reopened the class) still
 * surfaces. Only known statuses are folded; anything else compares as written.
 */
const CLASS_JUDGE_FIELDS: ReadonlySet<string> = new Set([
  'judgeId',
  'judgeName',
  'judgeFirstName',
  'judgeLastName',
  'judgeResolved',
]);

/**
 * MYK9-1327: a judge pick is written onto the local class row
 * (`setClassJudge`), while the server derives the row's judge from
 * `judge_assignments`. A pull that reaches the row before its writes upload therefore
 * shows the server mid-way (this device's own earlier pick, or a name lookup that did
 * not run), which is not a change to collide with. So the judge fields never count as
 * server-changed on a dirty row: a judge this device set stays until the row is clean,
 * and once it is, the server's judge wins as usual (resolveConflict). A judge this
 * device did NOT change is still adopted from the server by the 3-way merge, which
 * reads raw values. Compare only; stored values are untouched.
 */
const notServerChangedJudge = (field: string, value: unknown): unknown =>
  CLASS_JUDGE_FIELDS.has(field) ? undefined : value;

export const CLASS_DIRTY_ROW_COMPARE_POLICY: DirtyRowComparePolicy = {
  normalizeValue: (field, value) =>
    field === 'classStatus' && typeof value === 'string' ? foldClassStatus(value) : value,
  normalizeRemoteComparison: notServerChangedJudge,
  serverWinsFields: ['actual_end_time'],
  // MYK9-2346: a trigger stamps `time_limit_set_at`; `updateTimeLimits` clears it locally while
  // the upload never carries it, so base, local and remote all differ mid-edit. Staleness, not
  // a collision: always taken from the server.
  serverOwnedFields: ['timeLimitSetAt', 'time_limit_set_at'],
  // One judge across five fields: a changed judge is kept whole, never half-replaced.
  fieldGroups: [[...CLASS_JUDGE_FIELDS]],
};

function foldClassStatus(status: string): string {
  switch (status) {
    case 'Setup':
      return 'setup';
    case 'In Progress':
      return 'in_progress';
    case 'Completed':
      return 'completed';
    case 'Cancelled':
      return 'cancelled';
    case 'Scheduled':
    case 'Upcoming':
      return 'upcoming';
    default:
      return status;
  }
}

const LEGACY_OMITTED_CLASS_KEYS_SERVER_WINS: readonly string[] = SERVER_OWNED_CLASS_COLUMNS.map(
  ([dbKey]) => dbKey
);

// Carry visibility enrichment fields through fetchRemoteRows → toLocalRow.
// toLocalRow is synchronous so the async resolveVisibilityForClassRows call
// must happen inside fetchRemoteRows, which returns an enriched row type.
type EnrichedClassRow = ClassRow & {
  _selfCheckinEnabled?: boolean | undefined;
  _visibilityPreset?: string | undefined;
  _timeLimitRule?: TimeLimitRule | undefined;
  _judge?: JudgeNameParts | null | undefined;
  _judgeResolved?: boolean | undefined;
};

// Not `*`: authenticated has no SELECT on num_hides (20260731160000), so a star
// select fails 42501 for every user. Safe public fixed counts and authorized
// official counts are enriched by enrichClassRows. A function, not a constant:
// classes/reads sits in an import cycle with this module, so its export is still
// undefined while this module first evaluates.
const classReplicationSelect = () =>
  `${CLASS_AUTHENTICATED_COLUMN_SELECT}, judge_assignments!judge_assignments_class_id_fkey(id, person_id, status)`;

const TIME_LIMIT_KEYS = [
  'timeLimitSeconds',
  'timeLimitArea2Seconds',
  'timeLimitArea3Seconds',
] as const;

export class ReplicatedClassesTable extends ReplicatedTable<ReplicatedClass> {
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

  private async scrubCachedHideCounts(): Promise<void> {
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

  /** Map UI class status to DB CHECK constraint values */
  private mapClassStatusToDb(uiStatus: string | undefined): string {
    switch (uiStatus) {
      case 'Setup':
      case 'setup':
        return 'setup';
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
   * Convert app-level Class to Supabase row format (snake_case).
   * Strips sync metadata fields and compatibility snake_case aliases.
   */
  private toSupabaseRow(cls: ReplicatedClass): Record<string, unknown> {
    return {
      id: cls.id,
      trial_id: cls.trialId ?? null,
      name: cls.name,
      description: cls.description ?? null,
      entry_fee: cls.entryFee ?? null,
      jump_heights: cls.jumpHeights ?? null,
      max_entries: cls.maxEntries ?? null,
      allow_waitlist: cls.allowsWaitlist ?? null,
      max_dogs_per_handler: cls.maxDogsPerHandler ?? null,
      level: cls.level ?? null,
      breed_restrictions: cls.breedRestrictions ?? null,
      age_min: cls.ageMin ?? null,
      age_max: cls.ageMax ?? null,
      height_min: cls.heightMin ?? null,
      height_max: cls.heightMax ?? null,
      handler_age_min: cls.handlerAgeMin ?? null,
      handler_age_max: cls.handlerAgeMax ?? null,
      start_time: cls.startTime ?? null,
      revised_expected_start: cls.revisedExpectedStart ?? null,
      ...ringPhaseToRow(cls),
      status_before_close: cls.statusBeforeClose ?? null,
      scores_on_paper: cls.scoresOnPaper ?? null,
      estimated_duration: cls.estimatedDuration ?? null,
      element: cls.element ?? null,
      section: cls.section ?? null,
      num_areas: cls.areaCount ?? null,
      time_limit_seconds: cls.timeLimitSeconds ?? null,
      time_limit_area2_seconds: cls.timeLimitArea2Seconds ?? null,
      time_limit_area3_seconds: cls.timeLimitArea3Seconds ?? null,
      timer_mode: cls.timerMode ?? null,
      hides_known: cls.hidesKnown ?? null,
      distraction_count: cls.distractionCount ?? null,
      num_hides: cls.hideCount ?? null,
      // `status` is emitted unconditionally so INSERT paths always seed a value.
      // An UPDATE sends it only when the edit set or changed classStatus (MYK9-2636).
      status: this.mapClassStatusToDb(cls.classStatus),
      // Only write these when explicitly set — omitting avoids stale local state
      // silently reverting a finalized class during an unrelated mutation.
      // status_source rides the same payload as the manual Mark Complete/Started
      // status change so the override marker syncs offline-first.
      // reopened_after_closeout_at is server-stamped; it is emitted here only so a
      // manual Mark Complete can CLEAR it (set null); an UPDATE that did not set it
      // leaves it out (MYK9-2636).
      ...(cls.statusSource !== undefined && { status_source: cls.statusSource }),
      ...(cls.reopenedAfterCloseoutAt !== undefined && {
        reopened_after_closeout_at: cls.reopenedAfterCloseoutAt,
      }),
      ...(cls.isScoringFinalized !== undefined && { is_scoring_finalized: cls.isScoringFinalized }),
      ...(cls.isResultsReviewed !== undefined && { is_results_reviewed: cls.isResultsReviewed }),
      ...(cls.resultsReleasedAt !== undefined && { results_released_at: cls.resultsReleasedAt }),
      ...(cls.resultsReleasedBy !== undefined && { results_released_by: cls.resultsReleasedBy }),
      ...(cls.results_released_at !== undefined && {
        results_released_at: cls.results_released_at,
      }),
      ...(cls.results_released_by !== undefined && {
        results_released_by: cls.results_released_by,
      }),
      ...(cls.displayOrder !== undefined && { display_order: cls.displayOrder }),
      actual_start_time: cls.actual_start_time ?? null,
      actual_end_time: cls.actual_end_time ?? null,
      updated_at: new Date().toISOString(),
    };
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
    };
  }

  /**
   * MYK9-1170: a show syncs one trial at a time, and each trial's enrichment asks the same
   * per-show RPCs. Overlapping asks share one round trip; see `createInFlightSharer`. Both
   * RPCs answer per caller, so the key carries the signed-in account: a sync that starts after
   * an account switch never joins the previous account's read.
   */
  private readonly sharedShowReads = createInFlightSharer();
  private readonly shareShowRead: ShareRead = (key, read) =>
    this.sharedShowReads(`${readPersistedAuthUserId() ?? 'anon'}:${key}`, read);

  /** Bumped on entry and exit of `clearCachedHideCounts`, so a lookup that spans it can tell. */
  private hideCountBoundaryGeneration = 0;
  private hideCountBoundaryActive = false;

  /** Owed classes in this scope that the incremental fetch did not already return (MYK9-1458). */
  private async fetchOwedClassRows(
    fetched: ClassRow[],
    scope: { value?: string | undefined }
  ): Promise<ClassRow[]> {
    const have = new Set(fetched.map(row => String(row.id)));
    const owed = owedHideCountClassIds(scope.value).filter(id => !have.has(id));
    const rows: ClassRow[] = [];
    // Chunked so a long owed list stays under URL and row caps; best-effort so a failed retry
    // never holds the sync it rides on. Its ids simply stay owed for the next one.
    for (let start = 0; start < owed.length; start += OWED_CLASS_FETCH_CHUNK) {
      const chunk = owed.slice(start, start + OWED_CLASS_FETCH_CHUNK);
      try {
        const { data, error } = await supabase
          .from('classes')
          .select(classReplicationSelect())
          .in('id', chunk);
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
    answered?: Set<string>
  ): Promise<EnrichedClassRow[]> {
    const boundary = this.hideCountBoundaryGeneration;
    let enrichment: ClassEnrichment;
    try {
      enrichment = await resolveClassEnrichment(rows, {
        shareRead: this.shareShowRead,
        localTimeLimitRules: ids => this.cachedTimeLimitRules(ids),
        tableName: this.getTableName(),
      });
      for (const row of rows) answered?.add(String(row.id));
    } catch (error) {
      if (!(error instanceof HideCountLookupFailedError)) throw error;
      enrichment = error.enrichment;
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
    logger.log(`[${this.getTableName()}] Starting sync`);
    const answered = new Set<string>();
    const dirtyAtStart = await this.withUnsentEdits(owedHideCountClassIds(undefined));

    const adapter: SyncReplicatedTableAdapter<EnrichedClassRow, ReplicatedClass> = {
      ...this.getRowRefetchAdapter(),
      getRemoteRowCount: async ({ scope, signal }) => {
        try {
          let query = supabase.from('classes').select('id', { count: 'exact', head: true });

          if (scope.value) {
            query = query.eq('trial_id', scope.value);
          }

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
        if (forceFullSync) invalidateClassEnrichment();
        const rows = (await fetchKeysetPages({
          base: () => supabase.from('classes').select(classReplicationSelect()),
          since,
          signal,
          scope: query => (scope.value ? query.eq('trial_id', scope.value) : query),
        })) as unknown as ClassRow[];
        return this.enrichClassRows(
          [...rows, ...(await this.fetchOwedClassRows(rows, scope))],
          answered
        );
      },
      getRemoteUpdatedAt: remote => parseUpdatedAtMs(remote.updated_at),
      filterLocalRows: (rows, scope) =>
        scope.value ? rows.filter(r => r.trialId === scope.value) : rows,
      localScopeIndex: 'trial',
      resolveConflict: (local, remote) => this.resolveConflict(local, remote),
      // MYK9-2346: hard-deleted classes must leave the replica on a full sync. The engine
      // keeps dirty rows and rows with pending writes, and skips cleanup after a fetch short
      // of the server count (getRemoteRowCount above).
      cleanupStaleRowsOnFullSync: true,
    };

    const result = await syncReplicatedTable(
      this,
      adapter,
      { value: syncScopeId },
      {
        forceFullSync: options?.forceFullSync === true,
        incrementalBufferMs: REPLICATION_INCREMENTAL_BUFFER_MS_HIGH_CHURN,
        ...(options?.signal ? { signal: options.signal } : {}),
      }
    );

    if (result.success) await this.settleAppliedOwed(answered, dirtyAtStart);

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
      { rpc: payload => buildRingsideClassRpc(Object.keys(updates), payload) ?? undefined }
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
    signOff: { at: string; by: string | null } | null
  ): Promise<string | null> {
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
        rpc: signOff
          ? {
              name: 'mark_classes_judge_signed_off',
              args: { p_class_ids: [classId], p_signed_off_at: signOff.at },
            }
          : { name: 'clear_class_judge_sign_off', args: { p_class_id: classId } },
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
