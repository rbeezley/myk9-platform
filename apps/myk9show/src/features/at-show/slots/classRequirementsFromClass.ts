/**
 * Class requirements for ringside, offline (MYK9-1100): from the class's rule as
 * cached on it at sync (resolveClassTimeLimitRules), falling back to the values
 * copied onto the class when it was created for a rule cached before that.
 */
import { formatTimeLimitSeconds } from '@myk9/core';
import { formatIntRange, type ClassRequirements } from '@/hooks/queries/useClassRequirements';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import {
  classAreaTimeSeconds,
  classMaxTimeSeconds,
  classTimerMode,
  ruleFixedSeconds,
} from '@/pages/scoring/classScoringRules';
import { isRuleCurrent } from '@/services/replication/resolveClassTimeLimitRules';

function ruleTime(cls: ReplicatedClass): Pick<ClassRequirements, 'time_limit_text' | 'time_type'> {
  const rule = cls.timeLimitRule;
  if (!isRuleCurrent(rule, cls)) return { time_limit_text: '', time_type: null };
  if (rule.fixed)
    return { time_limit_text: formatTimeLimitSeconds(rule.fixed), time_type: 'fixed' };
  if (rule.min && rule.max) {
    return {
      time_limit_text: `${formatTimeLimitSeconds(rule.min)}–${formatTimeLimitSeconds(rule.max)}`,
      time_type: 'range',
    };
  }
  return { time_limit_text: '', time_type: null };
}

export function classRequirementsFromClass(
  cls: ReplicatedClass,
  organization: string
): ClassRequirements {
  // The rule's own values (cached at sync) where present; the values copied onto
  // the class when it was created otherwise.
  const rule = isRuleCurrent(cls.timeLimitRule, cls) ? cls.timeLimitRule.display : undefined;
  const classHides = cls.hideCount != null ? String(cls.hideCount) : '';
  const classDistractions = cls.distractionCount != null ? String(cls.distractionCount) : '';
  return {
    organization,
    element: cls.element ?? '',
    level: cls.level ?? '',
    hides: rule ? formatIntRange(rule.hideFixed, rule.hideMin, rule.hideMax) : classHides,
    distractions: rule
      ? formatIntRange(null, rule.distractionMin, rule.distractionMax)
      : classDistractions,
    ...ruleTime(cls),
    area_count: rule?.areaCount ?? cls.areaCount ?? 1,
    hides_known: rule?.hidesKnown ?? cls.hidesKnown ?? true,
    has_blank: rule?.hasBlank ?? false,
    timer_mode: classTimerMode(cls) ?? 'single',
    odors: rule?.odors ?? [],
    // Only what the cached rule says: an older cache shows no note until the next
    // sync refreshes it, rather than guessing a timer's fallback.
    thirty_second_warning: isRuleCurrent(cls.timeLimitRule, cls)
      ? cls.timeLimitRule.thirtySecondWarning
      : undefined,
  };
}

/**
 * The class's max time(s): "2:00", "Area 1 2:00 · Area 2 2:30", or "Not set".
 * Under a rulebook-fixed time each area shows the shorter of it and its saved time; otherwise
 * each area shows its own saved time, falling back to area 1's, as the scoresheet does; an area with none says "Not set" without hiding the others.
 */
export function setMaxTimeText(cls: ReplicatedClass | null, perArea: boolean): string {
  const effective = cls ? classAreaTimeSeconds(cls) : undefined;
  const times = [effective?.area1, effective?.area2, effective?.area3];
  const areas = perArea ? Math.min(3, Math.max(1, cls?.areaCount ?? 1)) : 1;
  const fixed = cls ? classMaxTimeSeconds(cls) : 0;
  const shown = times.slice(0, areas).map(t => t || times[0] || fixed || undefined);
  if (!shown.some(Boolean)) return 'Not set';
  const label = (t: number | undefined) => (t ? formatTimeLimitSeconds(t) : 'Not set');
  if (areas === 1) return label(shown[0]);
  return shown.map((t, i) => `Area ${i + 1} ${label(t)}`).join(' · ');
}

export interface ClassTimeDisplay {
  /** What the card and the header both show: the saved time, the rule's fixed time, or "Not set". */
  value: string;
  /** True only when the judge or secretary saved a time (the "set at" note belongs to that). */
  saved: boolean;
  /** The rule's allowed range, only while the class is Not set and its rule gives a range. */
  range: string | null;
}

/**
 * The one time a class runs with (MYK9-2362): the saved time wins, then a rule that fixes the
 * time, otherwise "Not set" with the rule's allowed range. The Requirements card and the
 * Show Desk header both read this, so they cannot disagree.
 */
export function classTimeDisplay(
  cls: ReplicatedClass | null,
  perArea: boolean,
  registry: string
): ClassTimeDisplay {
  const value = setMaxTimeText(cls, perArea);
  // A time the rulebook fixes is the rule's, unless a shorter one was saved under it (MYK9-2864).
  const fixed = cls ? ruleFixedSeconds(cls) : undefined;
  if (cls && fixed) {
    const { area1, area2, area3 } = classAreaTimeSeconds(cls);
    const shortened = [area1, area2, area3].some(t => !!t && t < fixed);
    return { value, saved: shortened, range: null };
  }
  if (cls?.timeLimitSeconds || cls?.timeLimitArea2Seconds || cls?.timeLimitArea3Seconds) {
    return { value, saved: true, range: null };
  }
  if (value !== 'Not set' || (cls && ruleFixedSeconds(cls)))
    return { value, saved: false, range: null };
  const rule = cls ? classRequirementsFromClass(cls, registry) : null;
  const range = rule?.time_type === 'range' && rule.time_limit_text ? rule.time_limit_text : null;
  return { value: 'Not set', saved: false, range };
}
