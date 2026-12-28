/**
 * The range a judge may set for this class's max time, checked BEFORE the time is
 * applied locally: ringside_update_class refuses anything outside it at upload,
 * and an out-of-range time applied offline would time the dogs until then.
 *
 * Works offline from the rule cached on the class at sync -- but only while that
 * rule is for the class's CURRENT element and level. Otherwise it asks the server (and saves
 * the answer on the class, MYK9-2866), and refuses rather than guesses when offline or when
 * the lookup fails.
 */
import { useEffect, useState } from 'react';
import { replicatedClassesTable } from '@/services/replication';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import { useLiveClasses } from '../useLiveClasses';
import {
  type TimeLimitRule,
  isRuleCurrent,
  resolveTimeLimitRulesForClassRows,
  timeLimitRuleRange,
} from '@/services/replication/resolveClassTimeLimitRules';

/**
 * `fixed` is set when the rulebook decides the time (UKC, ASCA Open, AKC fixed
 * elements); `judgeSet` when the judge chooses within min..max (MYK9-1101).
 */
export interface KnownMaxTimeRange {
  low: number;
  high: number;
  fixed?: number | undefined;
  judgeSet: boolean;
  /** The most all areas may add up to (ASCA two-area Interior, MYK9-3692). */
  areaTotal?: number | undefined;
}

export type MaxTimeRange = KnownMaxTimeRange | 'unknown-offline' | 'lookup-failed';

function describe(rule: TimeLimitRule): KnownMaxTimeRange {
  return {
    ...timeLimitRuleRange(rule),
    fixed: rule.fixed || undefined,
    judgeSet: !rule.fixed && !!rule.min && !!rule.max,
    areaTotal: rule.areaTotal,
  };
}

export async function maxTimeRangeForClass(classId: string): Promise<MaxTimeRange> {
  const cls = await replicatedClassesTable.get(classId);
  if (!cls) return 'lookup-failed';
  if (isRuleCurrent(cls.timeLimitRule, cls)) return describe(cls.timeLimitRule);

  if (!navigator.onLine) return 'unknown-offline';
  const rules = await resolveTimeLimitRulesForClassRows([
    {
      id: classId,
      trial_id: cls.trialId ?? null,
      element: cls.element ?? null,
      level: cls.level ?? null,
    },
  ]).catch(() => null);
  const rule = rules?.get(classId);
  if (!rule) return 'lookup-failed';
  // MYK9-2866: keep what the lookup found, so scoring and displays use it without a sync. Best
  // effort: a failed save must never turn a successful lookup into a refusal.
  await replicatedClassesTable.saveLocalTimeLimitRule(classId, rule).catch(() => false);
  return describe(rule);
}

/**
 * The class's range for the open dialog; null while it loads (MYK9-1101). Re-read
 * when the class's element, level or rule changes in the replica, so the inputs
 * shown always match what Save will check.
 */
export function useMaxTimeRange(classId: string): MaxTimeRange | null {
  const classes = useLiveClasses([classId]);
  const cls = classes?.[0];
  // Null only while the class read is pending; a missing class still resolves (to
  // 'lookup-failed') so Save never stays disabled.
  const ruleKey =
    classes === null
      ? null
      : JSON.stringify([cls?.element, cls?.level, cls?.timeLimitRule ?? null]);
  const [range, setRange] = useState<MaxTimeRange | null>(null);
  useEffect(() => {
    if (ruleKey === null) return;
    let cancelled = false;
    maxTimeRangeForClass(classId)
      .catch((): MaxTimeRange => 'lookup-failed')
      .then(result => {
        if (!cancelled) setRange(result);
      });
    return () => {
      cancelled = true;
    };
  }, [classId, ruleKey]);
  return range;
}

/**
 * True when the rulebook fixes this class's time (UKC, ASCA Open, AKC Novice), so there is
 * nothing for a judge to set (MYK9-2858). Reads only the rule cached on the class for its
 * CURRENT element and level; a stale or missing rule reads as "not fixed", which keeps Set Max
 * Time offered, and MaxTimeDialog then settles it with the full lookup.
 */
export function hasRulebookFixedTime(cls: ReplicatedClass | null | undefined): boolean {
  return !!cls && isRuleCurrent(cls.timeLimitRule, cls) && !!cls.timeLimitRule.fixed;
}

/** Whether every one of these classes has a rulebook-fixed time; false while they load. */
export function useRulebookFixedTime(classIds: string[]): boolean {
  const classes = useLiveClasses(classIds, classIds.length > 0);
  return !!classes && classes.length > 0 && classes.every(hasRulebookFixedTime);
}
