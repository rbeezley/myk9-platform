/**
 * The class's one Time Limit card (MYK9-2362, MYK9-2429): the saved max time (per area where
 * asked), else the rule's fixed time, else "Not set" with the judge's allowed range. Ringside's
 * Requirements, Show Desk's class panel and Class details all render this card, so no page shows
 * the rulebook's range where a time was saved.
 */
import { Clock } from 'lucide-react';
import { hasNoThirtySecondWarning } from '@/components/classes/hasNoThirtySecondWarning';
import { RequirementCard } from '@/components/classes/RequirementCard';
import type { ClassRequirements } from '@/hooks/queries/useClassRequirements';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import { isRuleCurrent } from '@/services/replication/resolveClassTimeLimitRules';
import { formatTimeLimitSetAt } from '@/features/show-map/cockpit/timeLimitSetAt';
import {
  classRequirementsFromClass,
  classTimeDisplay,
  type ClassTimeDisplay,
} from './classRequirementsFromClass';

/**
 * The time shown when the class's cached rule is missing or stale (a level edit not yet synced):
 * a saved time still wins; otherwise the fetched rule's fixed time, or "Not set" with its range.
 */
function timeWithFetchedRule(time: ClassTimeDisplay, rules: ClassRequirements): ClassTimeDisplay {
  if (time.saved || !rules.time_limit_text) return time;
  if (rules.time_type === 'fixed')
    return { value: rules.time_limit_text, saved: false, range: null };
  if (rules.time_type === 'range')
    return { value: 'Not set', saved: false, range: rules.time_limit_text };
  return time;
}

export function ClassTimeCard({
  cls,
  registry,
  perAreaTimes,
  onSetMaxTime,
  timeZone,
  fetchedRules,
}: {
  /** The live replicated class; null when the read found none. */
  cls: ReplicatedClass | null;
  registry: string;
  perAreaTimes: boolean;
  /** Makes the card a button; omitted where Set Max Time is not offered. */
  onSetMaxTime?: (() => void) | undefined;
  /** The show's zone: when given, the card says when the max time was set (MYK9-2120). */
  timeZone?: string | undefined;
  /** The rule fetched for the class's element and level, used when the cached rule is not current. */
  fetchedRules?: ClassRequirements | null | undefined;
}) {
  const ruleCached = !!cls && isRuleCurrent(cls.timeLimitRule, cls);
  const fallback = !ruleCached && fetchedRules ? fetchedRules : null;
  const requirements = fallback ?? (cls ? classRequirementsFromClass(cls, registry) : null);
  const shown = classTimeDisplay(cls, perAreaTimes, registry);
  const time = fallback ? timeWithFetchedRule(shown, fallback) : shown;
  const setAt = timeZone && time.saved ? formatTimeLimitSetAt(cls?.timeLimitSetAt, timeZone) : null;
  const subtitle = [
    setAt,
    time.range ? `Judge sets within ${time.range}` : null,
    requirements && hasNoThirtySecondWarning(requirements) ? 'No 30-second warning' : null,
    onSetMaxTime ? 'Tap to set' : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const card = (
    <RequirementCard
      icon={<Clock className="h-4 w-4" />}
      colorClass="bg-blue-500/15 text-blue-500"
      label="Time Limit"
      value={time.value}
      subtitle={subtitle || undefined}
    />
  );
  if (!onSetMaxTime) return card;
  return (
    <button
      type="button"
      className="block w-full text-left"
      onClick={onSetMaxTime}
      aria-label="Set Max Time"
    >
      {card}
    </button>
  );
}
