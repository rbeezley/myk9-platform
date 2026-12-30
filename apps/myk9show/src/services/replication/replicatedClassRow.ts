/**
 * The replicated class row: its app shape, the mapping from the database row, and the
 * merge policy the sync applies to it (MYK9-2423 split from ReplicatedClassesTable.ts).
 */

import { type DirtyRowComparePolicy } from '@myk9/replication';
import type { JudgeNameParts } from '@/services/database/_shared/judgeNamesByClass';
import { resolveClassJudgeFields } from '@/services/database/_shared/classJudgeFields';
import { CLASS_AUTHENTICATED_COLUMN_SELECT } from '@/services/database/classes/reads';
import type { Database } from '@/types/supabase';
import type { TimeLimitRule } from './resolveClassTimeLimitRules';

/**
 * Database row type from Supabase schema
 */
export type ClassRow = Database['public']['Tables']['classes']['Row'];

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
  /** MYK9-3294: where the class runs, as the secretary posted it ("Ring 2", "Gym"); null until posted. */
  ring?: string | null | undefined;
  /** MYK9-3769: `classes.judging_seconds_per_dog`; undefined = synced before the column. */
  judgingSecondsPerDog?: number | null | undefined;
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
    // undefined = synced before the ring column existed; null = not posted (MYK9-3294).
    ring: row.ring,
    judgingSecondsPerDog: dbRow.judging_seconds_per_dog as number | null | undefined,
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
export function ringPhaseToRow(cls: Pick<ReplicatedClass, 'ringPhase' | 'ringPhaseTime'>) {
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
export const SERVER_OWNED_CLASS_COLUMNS: ReadonlyArray<readonly [string, keyof ReplicatedClass]> = [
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

/**
 * MYK9-3796: the server moves an unstarted class to `in_progress` (`derived`) as the first
 * score lands, and a pull there collided with the judge's queued "Mark class complete". That
 * is scoring progress, not a person's choice, so the device's completion stands, as it already
 * does for a class that was in progress when the device last saw it. A status a person set
 * (`manual`) still asks, and so does a class the server says was reopened after completing.
 */
const completionOutranksScoringProgress: DirtyRowComparePolicy['resolveCollision'] = (
  field,
  { base, local, remote }
) => {
  const status = (row: Record<string, unknown>) => foldClassStatus(String(row.classStatus ?? ''));
  return field === 'classStatus' &&
    status(local) === 'completed' &&
    status(remote) === 'in_progress' &&
    remote.statusSource === 'derived' &&
    (remote.reopenedAfterCloseoutAt ?? null) === (base.reopenedAfterCloseoutAt ?? null)
    ? 'device'
    : undefined;
};

export const CLASS_DIRTY_ROW_COMPARE_POLICY: DirtyRowComparePolicy = {
  normalizeValue: (field, value) =>
    field === 'classStatus' && typeof value === 'string' ? foldClassStatus(value) : value,
  normalizeRemoteComparison: notServerChangedJudge,
  serverWinsFields: ['actual_end_time'],
  resolveCollision: completionOutranksScoringProgress,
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

export const LEGACY_OMITTED_CLASS_KEYS_SERVER_WINS: readonly string[] =
  SERVER_OWNED_CLASS_COLUMNS.map(([dbKey]) => dbKey);

// Carry visibility enrichment fields through fetchRemoteRows → toLocalRow.
// toLocalRow is synchronous so the async resolveVisibilityForClassRows call
// must happen inside fetchRemoteRows, which returns an enriched row type.
export type EnrichedClassRow = ClassRow & {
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
export const classReplicationSelect = () =>
  `${CLASS_AUTHENTICATED_COLUMN_SELECT}, judge_assignments!judge_assignments_class_id_fkey(id, person_id, status)`;

export const TIME_LIMIT_KEYS = [
  'timeLimitSeconds',
  'timeLimitArea2Seconds',
  'timeLimitArea3Seconds',
] as const;
