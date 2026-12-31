// Class Data Mappers - Phase 2.5: Class Store Integration
// Handles type conversion between classStore types and database types,
// and replication-to-DB-row mapping for offline-first reads.

import { formatClockTime, parseStoredClockTime } from '@myk9/core';
import { mapFields } from './mapperUtils';
import { pickConfirmedAssignment } from '@/services/database/_shared/classJudgeFields';
import { resolveClassSection } from '@/services/entryDisplay/entryDisplaySelectors';
import type {
  DbClass,
  DbClassInsert,
  DbClassUpdate,
  DbEntry,
  DbEntryUpdate,
} from '@/types/database-mappings';
import { formatTimeLimitSeconds, mapTimeLimitUpdates } from './classTimeLimits';
import type {
  ClassInput,
  EntryInput,
  SyncableClassData,
  SyncableEntryData,
} from '@/store/classStore';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import type { ReplicatedDog } from '@/services/replication/ReplicatedDogsTable';

// ===== JOINED DATA TYPES =====

/** Shape of a trial object when joined via Supabase select */
interface JoinedTrial {
  name?: string | null;
  date?: string | null;
  trial_number?: string | null;
}

/** Shape of a dog object when joined via Supabase select */
interface JoinedDog {
  name?: string | null;
  call_name?: string | null;
}

/** Shape of a result object when joined via Supabase select */
interface JoinedResult {
  score?: string | null;
  time_seconds?: number | null;
  placement?: string | null;
}

/** DbClass with optional joined relations from Supabase queries */
export interface DbClassWithRelations extends Omit<DbClass, 'num_hides'> {
  /**
   * Optional because `authenticated` cannot SELECT it (20260731160000, MYK9-127):
   * no ordinary class read returns it, and officials fetch it separately via
   * `get_show_class_hide_counts(show_id)`. The generated `DbClass` still types it
   * as required because the column exists — this interface describes what a query
   * actually comes back with.
   */
  num_hides?: number | null;
  trial?: JoinedTrial | null;
  entry?: unknown[];
}

/** DbEntry shape used by legacy class-store compatibility mappers. */
export interface DbEntryWithRelations extends Partial<DbEntry> {
  id: string;
  dog?: JoinedDog | null;
  class?: unknown;
  result?: JoinedResult | null;
}

// ===== TYPE HELPERS =====

/** Safely extract a JoinedTrial from an unknown value */
function extractTrial(value: JoinedTrial | null | undefined): JoinedTrial | null {
  if (value == null || typeof value !== 'object') return null;
  return value;
}

/** Safely extract a JoinedDog from an unknown value */
function extractDog(value: JoinedDog | null | undefined): JoinedDog | null {
  if (value == null || typeof value !== 'object') return null;
  return value;
}

/** Safely extract a JoinedResult from an unknown value */
function extractResult(value: JoinedResult | null | undefined): JoinedResult | null {
  if (value == null || typeof value !== 'object') return null;
  return value;
}

const VALID_CLASS_STATUSES = new Set<ClassInput['status']>([
  'Scheduled',
  'In Progress',
  'Completed',
  'Cancelled',
  'Upcoming',
]);

const DB_CLASS_STATUS_TO_UI: Record<string, ClassInput['status']> = {
  scheduled: 'Scheduled',
  upcoming: 'Upcoming',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

/** Map a database status string to a valid ClassInput status */
function mapClassStatus(status: string | null): ClassInput['status'] {
  if (status && VALID_CLASS_STATUSES.has(status as ClassInput['status'])) {
    return status as ClassInput['status'];
  }
  const normalizedStatus = status?.trim().toLowerCase();
  if (normalizedStatus && normalizedStatus in DB_CLASS_STATUS_TO_UI) {
    return DB_CLASS_STATUS_TO_UI[normalizedStatus]!;
  }
  return 'Scheduled';
}

// ===== CLASS MAPPERS =====

/**
 * Convert ClassInput to database insert format
 */
export const mapClassInputToInsert = (classData: ClassInput): DbClassInsert => {
  return {
    // Trial reference
    trial_id: classData.trialId,

    // Core class information
    name: classData.className || 'Unnamed Class',
    level: classData.level || null,
    description: classData.element ? `${classData.element} ${classData.level}` : null,
    element: classData.element || null,
    section: classData.section || null,
    status: classData.status || 'Scheduled',
    class_number: classData.classNumber || null,

    // Entry configuration
    entry_fee: classData.entryFee || null,
    max_entries: classData.maxEntries || null,

    // Timing and scheduling. Start times are set in the schedule's start-time editor, never
    // derived from class order (MYK9-1405).
    start_time: null,
    estimated_duration: null,

    // Height restrictions
    jump_heights: classData.requiresJumpHeight ? ['12"', '16"', '20"', '24"'] : null,
    height_min: null,
    height_max: null,

    // Age restrictions
    age_min: null,
    age_max: null,
    handler_age_min: null,
    handler_age_max: null,

    // Rules and restrictions. allow_waitlist is left to the column (NULL): a new class
    // follows the show's "Allow wait lists" (MYK9-1019).
    breed_restrictions: null,
    max_dogs_per_handler: null,
  };
};

/**
 * Convert partial ClassInput to database update format
 */
export const mapClassInputToUpdate = (updates: Partial<ClassInput>): DbClassUpdate => {
  const updateData: DbClassUpdate = {};

  if (updates.className !== undefined) {
    updateData.name = updates.className;
  }
  // MYK9-3756: a level-less class (AKC Detective) is NULL, never ''. Its rulebook rule is looked
  // up with a NULL-safe match, which '' misses.
  if (updates.level !== undefined) {
    updateData.level = updates.level || null;
  }
  if (updates.status !== undefined) {
    // Map UI status (title case) to DB status (lowercase with underscores)
    const statusMap: Record<string, string> = {
      Scheduled: 'upcoming',
      Upcoming: 'upcoming',
      'In Progress': 'in_progress',
      Completed: 'completed',
      Cancelled: 'cancelled',
    };
    updateData.status = statusMap[updates.status] || updates.status;
  }
  // MYK9-1931: 0 is "no fee of its own" (the show's fee is charged), stored as NULL.
  if (updates.entryFee !== undefined) {
    updateData.entry_fee = updates.entryFee > 0 ? updates.entryFee : null;
  }
  // null clears the class limit (no class cap); undefined leaves it untouched.
  if (updates.maxEntries !== undefined) {
    updateData.max_entries = updates.maxEntries;
  }
  if (updates.allowsWaitlist !== undefined) {
    updateData.allow_waitlist = updates.allowsWaitlist;
  }
  // MYK9-3769: seconds a dog; null clears the class's own time.
  if (updates.judgingSecondsPerDog !== undefined) {
    updateData.judging_seconds_per_dog = updates.judgingSecondsPerDog;
  }
  // MYK9-3294: blank clears the posted ring.
  if (updates.ring !== undefined) {
    updateData.ring = updates.ring?.trim() || null;
  }
  if (updates.requiresJumpHeight !== undefined) {
    updateData.jump_heights = updates.requiresJumpHeight ? ['12"', '16"', '20"', '24"'] : null;
  }
  if (updates.element !== undefined) {
    updateData.element = updates.element || null;
  }
  if (updates.element !== undefined || updates.level !== undefined) {
    const element = updates.element || '';
    const level = updates.level || '';
    updateData.description = element && level ? `${element} ${level}` : null;
  }
  if (updates.section !== undefined) {
    updateData.section = updates.section || null;
  }

  return { ...updateData, ...mapTimeLimitUpdates(updates) };
};

function formatClassStartTime(value: string | null): string {
  const minutes = parseStoredClockTime(value);
  return minutes === null ? '' : formatClockTime(minutes);
}

/**
 * Convert database class to SyncableClassData format
 */
export const mapDatabaseToClass = (dbClass: DbClassWithRelations): SyncableClassData => {
  const trial = extractTrial(dbClass.trial);

  // Extract judge from joined judge_assignments data
  const judgeAssignments = (dbClass as unknown as Record<string, unknown>).judge_assignments as
    | Array<{
        id?: string | null;
        person_id: string;
        status?: string | null;
        people: { first_name: string; last_name: string } | null;
      }>
    | undefined;
  // Only a CONFIRMED assignment names a judge (as `resolveClassJudgeFields` does), so a declined
  // or invited person never becomes the class's judge. A row whose read did not select `status`
  // keeps the first assignment, as before.
  const firstJudge = judgeAssignments?.some(item => item.status != null)
    ? pickConfirmedAssignment(judgeAssignments)
    : judgeAssignments?.[0];
  const assignmentJudgeName = firstJudge?.people
    ? `${firstJudge.people.first_name} ${firstJudge.people.last_name}`.trim()
    : undefined;

  return {
    id: dbClass.id,
    trialId: dbClass.trial_id,
    trial: trial?.name || 'Unknown Trial',
    trialDate: trial?.date || new Date().toISOString().split('T')[0],
    trialNumber: trial?.trial_number || 'TBD',
    // Class order is not stored on this row; start_time is a time of day, not an order (MYK9-1405).
    classOrder: '',
    startTime: formatClassStartTime(dbClass.start_time),
    revisedExpectedStart: dbClass.revised_expected_start ?? null,
    // undefined = the read did not carry the ring; null = not posted (MYK9-3294).
    ring: dbClass.ring,
    judgingSecondsPerDog: dbClass.judging_seconds_per_dog,
    scoresOnPaper: dbClass.scores_on_paper ?? null,
    timeLimitSeconds: dbClass.time_limit_seconds ?? null,
    timeLimitArea2Seconds: dbClass.time_limit_area2_seconds ?? null,
    timeLimitArea3Seconds: dbClass.time_limit_area3_seconds ?? null,
    numAreas: dbClass.num_areas ?? null,
    status: mapClassStatus(dbClass.status),
    is_scoring_finalized: dbClass.is_scoring_finalized ?? null,
    scored_count: dbClass.scored_count ?? null,
    reopened_after_closeout_at: dbClass.reopened_after_closeout_at ?? null,
    judge: assignmentJudgeName || '',
    judgeId: firstJudge?.person_id || '',

    // Class details
    className: dbClass.name,
    classNumber: dbClass.class_number ?? dbClass.id.substring(0, 8),
    element: dbClass.element ?? extractElement(dbClass.description),
    level: dbClass.level ?? '',
    // Section defaulting (NULL -> '' so single-section classes never grow a
    // phantom "A") is centralized in the entry-display selector.
    section: resolveClassSection(dbClass.section),

    // Entry configuration
    entryFee: dbClass.entry_fee ?? 0,
    // Honest about "no limit": a null column is absent here, never a made-up 40 that the next
    // save of the class editor would write back as a real limit.
    maxEntries: dbClass.max_entries ?? undefined,
    // Absent (a read that does not select the column, e.g. the public one) stays undefined so
    // the editor treats the switch as not loaded; a null column means the class follows the
    // show's "Allow wait lists" (MYK9-1019) and stays null.
    allowsWaitlist: dbClass.allow_waitlist,
    requiresJumpHeight: Array.isArray(dbClass.jump_heights) && dbClass.jump_heights.length > 0,

    // Scent work specific fields (legacy compatibility)
    hidesUsed: '',
    distractionsUsed: '',
    itemsUsed: '',
    timeLimit1: formatTimeLimitSeconds(dbClass.time_limit_seconds),
    timeLimit2: formatTimeLimitSeconds(dbClass.time_limit_area2_seconds),
    timeLimit3: formatTimeLimitSeconds(dbClass.time_limit_area3_seconds),
    photoUrl: '',

    // Display order (secretary drag-reorder; maps to classes.display_order)
    displayOrder: dbClass.display_order ?? undefined,

    // Custom fields
    customFields: {},

    // Results release timestamp
    results_released_at: dbClass.results_released_at ?? null,
    judge_signed_off_at: dbClass.judge_signed_off_at ?? null,

    // Sync metadata
    _version: 1,
    _lastModified: new Date(dbClass.updated_at || dbClass.created_at || new Date().toISOString()),
    _lastModifiedBy: 'system',
    _syncStatus: 'synced',
    _localOnly: false,
  };
};

/**
 * Convert array of database classes to SyncableClassData array
 */
export const mapDatabaseClassesArray = (dbClasses: DbClassWithRelations[]): SyncableClassData[] => {
  return dbClasses.map(mapDatabaseToClass);
};

// ===== ENTRY MAPPERS =====

/**
 * Convert partial EntryInput to database update format
 */
export const mapEntryInputToUpdate = (updates: Partial<EntryInput>): DbEntryUpdate => {
  const updateData: DbEntryUpdate = {};

  if (updates.armband !== undefined) {
    updateData.armband = updates.armband;
  }
  if (updates.handler !== undefined) {
    updateData.handler = updates.handler;
  }
  if (updates.status !== undefined) {
    updateData.entry_status = mapEntryStatus(updates.status);
  }

  return updateData;
};

/**
 * Convert database entry to SyncableEntryData format
 */
export const mapDatabaseToEntry = (dbEntry: DbEntryWithRelations): SyncableEntryData => {
  const dog = extractDog(dbEntry.dog);
  const result = extractResult(dbEntry.result);

  return {
    id: dbEntry.id,
    armband: dbEntry.armband || '',
    handler: dbEntry.handler || 'Unknown',
    dog: dog?.call_name || dog?.name || 'Unknown Dog',
    status: mapDatabaseEntryStatus(dbEntry.entry_status ?? null),
    score: result?.score || '',
    time: result?.time_seconds?.toString() || '',
    placement: result?.placement || '',
    classId: dbEntry.class_id || '',
    isScored: dbEntry.is_scored ?? undefined,
    resultStatus: dbEntry.result_status ?? undefined,
    entryStatus: dbEntry.entry_status ?? undefined,
    checkInStatus: dbEntry.check_in_status ?? undefined,
    deletedAt: dbEntry.deleted_at,

    // Sync metadata
    _version: 1,
    _lastModified: new Date(dbEntry.updated_at || dbEntry.created_at || new Date().toISOString()),
    _lastModifiedBy: 'system',
    _syncStatus: 'synced',
    _localOnly: false,
  };
};

/**
 * Convert array of database entries to SyncableEntryData array
 */
export const mapDatabaseEntriesArray = (dbEntries: DbEntryWithRelations[]): SyncableEntryData[] => {
  return dbEntries.map(mapDatabaseToEntry);
};

// ===== HELPER FUNCTIONS =====

/**
 * Extract element from description
 */
const extractElement = (description: string | null): string => {
  if (!description) return '';
  const parts = description.split(' ');
  return parts[0] || '';
};

/**
 * Map entry status from classStore format to database format
 */
const mapEntryStatus = (status: string): string => {
  const statusMap: Record<string, string> = {
    Qualified: 'qualified',
    'Not Qualified': 'not_qualified',
    Absent: 'absent',
    Excused: 'excused',
    Disqualified: 'disqualified',
    Withdrawn: 'withdrawn',
  };
  return statusMap[status] || 'pending';
};

/**
 * Map entry status from database format to classStore format
 */
const mapDatabaseEntryStatus = (
  status: string | null
):
  | 'Qualified'
  | 'Not Qualified'
  | 'Absent'
  | 'Excused'
  | 'Disqualified'
  | 'Withdrawn'
  | 'Eliminated' => {
  if (!status) return 'Not Qualified';

  const statusMap: Record<
    string,
    | 'Qualified'
    | 'Not Qualified'
    | 'Absent'
    | 'Excused'
    | 'Disqualified'
    | 'Withdrawn'
    | 'Eliminated'
  > = {
    qualified: 'Qualified',
    not_qualified: 'Not Qualified',
    absent: 'Absent',
    excused: 'Excused',
    disqualified: 'Disqualified',
    withdrawn: 'Withdrawn',
    pending: 'Not Qualified',
  };
  return statusMap[status] || 'Not Qualified';
};

// ---------------------------------------------------------------------------
// Replication mappers — convert camelCase replicated types to snake_case DB
// row shapes so downstream consumers (stores, UI) see the same shape as
// PostgREST responses.
// ---------------------------------------------------------------------------

/**
 * Convert a ReplicatedClass to the snake_case DB row shape that consumers
 * expect from PostgREST `select('*')`.
 *
 * Optionally attach joined `trial`, `entries`, and `judge_assignments` when
 * the corresponding replicated data is provided.
 */
export const mapReplicatedClassToDbRow = (
  cls: ReplicatedClass,
  options?: {
    trial?: {
      id: string;
      name: string;
      date: string;
      trialNumber?: string;
      status?: string;
    } | null;
    entryCount?: number;
    judgeAssignments?: Array<{
      person_id: string;
      status?: string;
      people: { first_name: string; last_name: string };
    }>;
    entries?: Array<Record<string, unknown>>;
  }
): Record<string, unknown> => {
  const row: Record<string, unknown> = {
    ...mapFields(cls as unknown as Record<string, unknown>, {
      id: 'id',
      trial_id: 'trialId',
      name: 'name',
      description: 'description',
      entry_fee: 'entryFee',
      jump_heights: 'jumpHeights',
      max_entries: 'maxEntries',
      allow_waitlist: 'allowsWaitlist',
      max_dogs_per_handler: 'maxDogsPerHandler',
      level: 'level',
      breed_restrictions: 'breedRestrictions',
      age_min: 'ageMin',
      age_max: 'ageMax',
      height_min: 'heightMin',
      height_max: 'heightMax',
      handler_age_min: 'handlerAgeMin',
      handler_age_max: 'handlerAgeMax',
      start_time: 'startTime',
      revised_expected_start: 'revisedExpectedStart',
      estimated_duration: 'estimatedDuration',
      element: 'element',
      section: 'section',
      // Trial-day timing. Omitting these made the reports/packet path read
      // undefined on the replication-backed (normal authenticated/offline)
      // route while working from a PostgREST row (MYK9-198).
      time_limit_seconds: 'timeLimitSeconds',
      time_limit_area2_seconds: 'timeLimitArea2Seconds',
      time_limit_area3_seconds: 'timeLimitArea3Seconds',
      num_areas: 'areaCount',
      // MYK9-3835: the UKC Trial Report's start and conclusion times come from these.
      actual_start_time: 'actual_start_time',
      actual_end_time: 'actual_end_time',
      status: 'classStatus',
      class_order: 'classOrder',
      display_order: 'displayOrder',
    }),
    // MYK9-2108: the Reports scoresheet prints Hides and Distractions from these; omitting them
    // dropped both lines on every replica-backed print. Read-only: callers never write this row back.
    num_hides: cls.hideCount ?? null,
    distraction_count: cls.distractionCount ?? null,
    is_completed: cls.isCompleted ?? false,
    is_scoring_finalized: cls.isScoringFinalized ?? false,
    is_results_reviewed: cls.isResultsReviewed ?? false,
    // The release and sign-off stamps live on the replica row; omitting them here made every
    // replication-backed read report a released class as unreleased (MYK9-1031).
    results_released_at: cls.results_released_at ?? cls.resultsReleasedAt ?? null,
    results_released_by: cls.results_released_by ?? cls.resultsReleasedBy ?? null,
    judge_signed_off_at: cls.judgeSignedOffAt ?? null,
    judge_signed_off_by: cls.judgeSignedOffBy ?? null,
    // MYK9-1031: the paper check. The fingerprint column is the server's private copy; the
    // replica never holds it.
    results_verified_at: cls.resultsVerifiedAt ?? null,
    results_verified_by: cls.resultsVerifiedBy ?? null,
    results_verified_fingerprint: null,
    // MYK9-3728: 'manual' = the server never completes this class from its scores.
    status_source: cls.statusSource ?? null,
    // MYK9-2116: false means the judge fields are "unknown", not "no judge" (see ReplicatedClass).
    // Paperwork withholds a verdict for such a class rather than flap once the judge loads.
    ...(cls.judgeResolved !== undefined ? { judge_resolved: cls.judgeResolved } : {}),
    ring_phase: cls.ringPhase ?? null,
    ring_phase_time: cls.ringPhaseTime ?? null,
    scores_on_paper: cls.scoresOnPaper ?? null,
    // MYK9-3294: a row synced before the ring column existed has no ring; keep it absent so the
    // editor hides the field instead of offering "not posted" as fact.
    ...(cls.ring !== undefined ? { ring: cls.ring } : {}),
    // MYK9-3769: absent the same way, so Edit class hides a time it has not read.
    ...(cls.judgingSecondsPerDog !== undefined
      ? { judging_seconds_per_dog: cls.judgingSecondsPerDog }
      : {}),
    deleted_at: null,
  };

  // Attach trial sub-object when provided
  if (options?.trial) {
    row.trial = {
      id: options.trial.id,
      name: options.trial.name,
      date: options.trial.date,
      trial_number: options.trial.trialNumber ?? null,
      status: options.trial.status ?? null,
    };
  } else {
    row.trial = null;
  }

  // Attach entries array (id-only for count) when entryCount is provided
  if (options?.entryCount !== undefined) {
    row.entries = Array.from({ length: options.entryCount }, (_, i) => ({ id: `entry-${i}` }));
  }

  // Attach full entries when provided (for getClassById detail shape)
  if (options?.entries) {
    row.entries = options.entries;
  }

  // Attach judge_assignments. Caller-supplied wins (PostgREST round-trip case
  // where the joined data is already in hand). Otherwise synthesize from the
  // denormalized judgeId + judgeName fields the replication layer stores —
  // without this, downstream readers (`mapDatabaseToClass`) see no judge
  // even though the replicated row knows the answer.
  if (options?.judgeAssignments) {
    row.judge_assignments = options.judgeAssignments;
  } else if (cls.judgeId) {
    // The replica only ever holds the CONFIRMED judge (`resolveClassJudgeFields` in `rowToClass`),
    // so the synthesized assignment says so; `resolveClassJudgeFields` on this row then yields the
    // same judge id the Show Map uses. A missing name must not drop the judge (MYK9-1036).
    const [first, ...rest] = (cls.judgeName ?? '').trim().split(' ');
    row.judge_assignments = [
      {
        person_id: cls.judgeId,
        status: 'confirmed',
        people: { first_name: first ?? '', last_name: rest.join(' ') },
      },
    ];
  }

  return row;
};

/**
 * Map a ReplicatedEntry to the snake_case entry sub-object shape returned
 * by PostgREST when selecting entries with dog join in getClassById.
 */
export const mapReplicatedEntryToDetailRow = (
  entry: ReplicatedEntry,
  dog?: ReplicatedDog | null
): Record<string, unknown> => {
  const entryRow: Record<string, unknown> = mapFields(entry as unknown as Record<string, unknown>, {
    id: 'id',
    entry_status: 'entryStatus',
    points_earned: 'totalPoints',
    search_time_seconds: 'searchTimeSeconds',
    final_placement: 'finalPlacement',
  });

  if (dog) {
    entryRow.dog = {
      id: dog.id,
      name: dog.name,
      breed: dog.breed,
      owner: null, // people table not replicated — omit deep owner detail
    };
  } else {
    entryRow.dog = {
      id: entry.dogId ?? null,
      name: entry.dogCallName ?? 'Unknown',
      breed: entry.dogBreed ?? '',
      owner: null,
    };
  }

  return entryRow;
};
