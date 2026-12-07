/**
 * Scoring rules for a replicated class, with the parts of its rule cached at sync
 * (MYK9-1102: the 30-second warning). Every scoresheet route builds its rules here,
 * so one class times the same way on the ringside and the secretary's sheets.
 */
import { buildResolvedClassRules, type ResolvedClassRules } from '@myk9/scoring-ui';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import { isRuleCurrent } from '@/services/replication/resolveClassTimeLimitRules';

/**
 * The class's timer mode (MYK9-2016): the current rule's, else the one copied onto the
 * class. The one place the scoresheet and the class info panel both read it.
 */
export function classTimerMode(cls: ReplicatedClass): string | undefined {
  const display = isRuleCurrent(cls.timeLimitRule, cls) ? cls.timeLimitRule.display : undefined;
  return display?.timerMode ?? cls.timerMode;
}

/** The current rule's fixed time in seconds (AKC Container Novice 2:00), else undefined. */
export function ruleFixedSeconds(cls: ReplicatedClass): number | undefined {
  return isRuleCurrent(cls.timeLimitRule, cls) ? cls.timeLimitRule.fixed || undefined : undefined;
}

/**
 * The one max time a class runs with (MYK9-2362, MYK9-2864): the rule's fixed time when the
 * rulebook fixes it (an older saved time, say from before the class changed level, never beats
 * it), else the saved time, else 0 (no limit; a range rule leaves it to the judge). The
 * scoresheet timer, its notice, the Requirements card and the Show Desk header all read this.
 */
export function classMaxTimeSeconds(cls: ReplicatedClass): number {
  return ruleFixedSeconds(cls) || cls.timeLimitSeconds || 0;
}

/**
 * Each area's max time as the class runs with it (MYK9-2864): a rulebook-fixed time governs
 * every area, otherwise the saved per-area times as they stand (undefined where none is saved).
 */
export function classAreaTimeSeconds(cls: ReplicatedClass): {
  area1: number | undefined;
  area2: number | undefined;
  area3: number | undefined;
} {
  const fixed = ruleFixedSeconds(cls);
  if (fixed) return { area1: fixed, area2: fixed, area3: fixed };
  return {
    area1: cls.timeLimitSeconds ?? cls.time_limit_seconds ?? undefined,
    area2: cls.timeLimitArea2Seconds ?? cls.time_limit_area2_seconds ?? undefined,
    area3: cls.timeLimitArea3Seconds ?? cls.time_limit_area3_seconds ?? undefined,
  };
}

export function classScoringRules(cls: ReplicatedClass): ResolvedClassRules {
  const rule = isRuleCurrent(cls.timeLimitRule, cls) ? cls.timeLimitRule : undefined;
  const fixed = ruleFixedSeconds(cls);
  return buildResolvedClassRules({
    ...cls,
    timeLimitSeconds: classMaxTimeSeconds(cls),
    // A rulebook-fixed time governs every area over any saved per-area time (MYK9-2864).
    ...(fixed ? { timeLimitArea2Seconds: fixed, timeLimitArea3Seconds: fixed } : {}),
    timerMode: classTimerMode(cls),
    thirtySecondWarning: rule?.thirtySecondWarning,
  });
}
