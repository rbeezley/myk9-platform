/**
 * Builds the classes row a write sends from the app-level class (MYK9-2423 split from
 * ReplicatedClassesTable.ts).
 */
import { ringPhaseToRow, type ReplicatedClass } from './replicatedClassRow';

/** Map UI class status to DB CHECK constraint values */
export function mapClassStatusToDb(uiStatus: string | undefined): string {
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
export function classToSupabaseRow(cls: ReplicatedClass): Record<string, unknown> {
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
    // MYK9-3756: blank means no level (AKC Detective); the rule lookups match NULL, not ''.
    level: cls.level || null,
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
    status: mapClassStatusToDb(cls.classStatus),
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
