/**
 * Builds a ResolvedClassRules object from a class record.
 *
 * Pure function — no DB calls, no store access. Accepts both
 * camelCase and snake_case field names so it works with both
 * myK9Show and myK9Q class records without adapters.
 *
 * Missing fields get safe defaults so classes created before the
 * rule-column migration still render correctly.
 */
import type { ClassRuleFields, ResolvedClassRules } from '../types/resolvedClassRules';

/**
 * No saved max time means NO limit (0), never an invented one: a judge-set AKC
 * class without a time used to auto-stop at a silent 3:00 (owner decision,
 * 2026-10-10). Consumers treat 0 as "no limit"; the ringside scoresheet warns.
 */
const NO_MAX_TIME_SECONDS = 0;

export function buildResolvedClassRules(classRecord: ClassRuleFields): ResolvedClassRules {
  const areaCount = classRecord.areaCount ?? classRecord.area_count ?? 1;

  const maxTimeSeconds =
    classRecord.timeLimitSeconds ?? classRecord.time_limit_seconds ?? NO_MAX_TIME_SECONDS;

  // Area 2 and 3 fall back to area 1's time: a class saved before per-area times
  // (MYK9-1098) kept one time for every area.
  const areaTimes = [
    maxTimeSeconds,
    classRecord.timeLimitArea2Seconds ?? classRecord.time_limit_area2_seconds,
    classRecord.timeLimitArea3Seconds ?? classRecord.time_limit_area3_seconds,
  ];
  const areaMaxTimeSeconds = Array.from(
    { length: areaCount },
    (_, index) => areaTimes[index] || maxTimeSeconds
  );

  const rawTimerMode = classRecord.timerMode ?? classRecord.timer_mode ?? 'single';
  const timerMode: 'single' | 'dual' = rawTimerMode === 'dual' ? 'dual' : 'single';

  const hideCount = classRecord.hideCount ?? classRecord.hide_count ?? null;

  const hidesKnown = classRecord.hidesKnown ?? classRecord.hides_known ?? true;

  const distractionCount = classRecord.distractionCount ?? classRecord.distraction_count ?? 0;

  return {
    areaCount,
    timerMode,
    maxTimeSeconds,
    areaMaxTimeSeconds,
    storedAreaMaxTimeSeconds: areaTimes.map(limit => limit || maxTimeSeconds),
    ...(classRecord.thirtySecondWarning != null && {
      thirtySecondWarning: classRecord.thirtySecondWarning,
    }),
    hideCount,
    hidesKnown,
    distractionCount,
  };
}

/** The max time for one area (0-based); 0 means no limit. */
export function maxTimeForArea(rules: ResolvedClassRules, areaIndex: number): number {
  return rules.areaMaxTimeSeconds?.[areaIndex] || rules.maxTimeSeconds;
}
