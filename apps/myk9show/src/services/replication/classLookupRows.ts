/**
 * MYK9-3244 SPIKE: the class lookup sources a class bundle carries, so the four enrichment
 * resolvers can use them instead of reading each source themselves. Every list is what the
 * resolver's own read would have returned for the bundle's classes (same RLS, same rows).
 */
import type { ClassTrialRow } from './resolveClassTrials';
import type { ShowJudgeNameRows } from '@/services/database/_shared/judgeNamesByClass';

export interface ClassLookupRows {
  trials: ClassTrialRow[];
  show_visibility_settings: Array<{ show_id: string; self_checkin_enabled: boolean | null }>;
  trial_visibility_overrides: Array<{ trial_id: string; self_checkin_enabled: boolean | null }>;
  class_visibility_overrides: Array<{ class_id: string; self_checkin_enabled: boolean | null }>;
  /** Every column either rules lookup reads, with `sport_templates.organization` embedded. */
  sport_class_rules: Array<Record<string, unknown> & { sport_templates: { organization: string } }>;
  /** `get_shows_judges` rows for `show_ids`. */
  judges: Array<ShowJudgeNameRows[number] & { show_id: string }>;
  /** `get_shows_class_hide_counts` rows for `show_ids`. */
  hide_counts: Array<{ class_id: string | null; num_hides: number | null }>;
  /** The shows the judge and hide-count RPCs answered for. */
  show_ids: string[];
}

/** True when the bundle's lookups were read for every one of these classes. */
export function lookupsCover(
  lookups: ClassLookupRows | undefined,
  classIds: ReadonlyArray<string>,
  coveredClassIds: ReadonlySet<string>
): lookups is ClassLookupRows {
  return !!lookups && classIds.every(id => coveredClassIds.has(id));
}
