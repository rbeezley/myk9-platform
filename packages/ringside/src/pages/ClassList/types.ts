/**
 * Shared data shapes for the ClassList page surface.
 *
 * Lifted from `apps/myk9q/src/pages/ClassList/hooks/useClassListFetch.ts`
 * during PR E0 so page helpers in `@myk9/ringside` can describe their
 * inputs without importing from a non-package file.
 *
 * The host's data-fetching code (e.g. `useClassListFetch` in apps/myk9q)
 * re-exports these types — there is a single source of truth here.
 *
 * Note: at least three other files in apps/myk9q define a type also
 * named `ClassEntry` (statusUtils, classFilterUtils, useDogDetailsData)
 * with different shapes for different concerns. Those are intentionally
 * NOT consolidated here — they describe distinct views, not duplicates
 * of this fetched-class shape.
 */

/**
 * Persisted class-status values. Lifted to its own named type so the
 * Q5 DI surface (`RingsideReplication.updateClassStatus`) and this
 * data shape stay in sync — extending in one place updates both.
 */
export type ClassStatusValue =
  | 'no-status'
  | 'setup'
  | 'briefing'
  | 'break'
  | 'start_time'
  | 'in_progress'
  | 'offline-scoring'
  | 'completed';

export interface ClassEntry {
  id: string;
  element: string;
  level: string;
  section: string;
  class_name: string;
  class_order: number;
  judge_name: string;
  entry_count: number;
  completed_count: number;
  class_status: ClassStatusValue;
  is_scoring_finalized?: boolean;
  is_favorite: boolean;
  /**
   * The class's stored status is `cancelled`. Its own fact, not a ninth `class_status`
   * value: `ClassStatusValue` is the eight-value status/phase model (MYK9-1513) that
   * the Change Status dialog tiles read back.
   */
  is_cancelled?: boolean;
  /** MYK9-1970: the class is judged on paper, so a place in line is a position only. */
  scores_on_paper?: boolean;
  time_limit_seconds?: number;
  time_limit_area2_seconds?: number;
  time_limit_area3_seconds?: number;
  area_count?: number;
  start_time?: string;
  /** `classes.ring` as the secretary posted it ("Ring 2", "Gym"); absent until posted (MYK9-3294). */
  ring?: string;
  briefing_time?: string;
  break_until?: string;
  planned_start_time?: string;
  /** Secretary's revised day-of expectation (an instant). */
  revised_expected_start?: string;
  /** Recorded lifecycle timing for staff coordination. */
  actual_start_time?: string;
  actual_end_time?: string;
  last_result_at?: string;
  /** Release gate for exhibitor result display on the show-day class picker. */
  results_released_at?: string | null;
  /** `classes.judge_signed_off_at`: results read preliminary until the judge initials (MYK9-2709). */
  judge_signed_off_at?: string | null;
  pairedClassId?: string;
  self_checkin_enabled?: boolean;
  visibility_preset?: 'open' | 'standard' | 'review' | 'custom';
  dogs: {
    id: string;
    armband: number;
    call_name: string;
    breed: string;
    handler: string;
    in_ring: boolean;
    checkin_status: number;
    is_scored: boolean;
    exhibitor_order: number;
  }[];
}

export interface TrialInfo {
  trial_name: string;
  trial_date: string;
  trial_number: number;
  total_classes: number;
  pending_classes: number;
  completed_classes: number;
}

export interface ClassListData {
  trialInfo: TrialInfo | null;
  classes: ClassEntry[];
}

// ── UI/display state types (merged from apps/myk9q ClassList.types.ts in PR E1a) ──

/** Sort order for class list display */
export type SortOrder = 'class_order' | 'element_level' | 'level_element';

/** Combined filter for class list tabs */
export type CombinedFilter = 'pending' | 'in-progress' | 'favorites' | 'completed';

/** State for the print dialog (which report type and which class) */
export interface PrintDialogState {
  type: 'check-in' | 'results' | 'scoresheet' | null;
  classId: string | null;
}

/** Sort option for the FilterPanel */
export interface SortOption {
  value: SortOrder;
  label: string;
}
