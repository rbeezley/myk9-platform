/**
 * The class's one Time Limit card (MYK9-2362, MYK9-2429): the saved max time (per area where
 * asked), else the rule's fixed time, else "Not set" with the judge's allowed range. Ringside's
 * Requirements, Show Desk's class panel and Class details all render this card, so no page shows
 * the rulebook's range where a time was saved.
 */
import { Clock } from 'lucide-react';
import { hasNoThirtySecondWarning } from '@/components/classes/hasNoThirtySecondWarning';
import { RequirementCard } from '@/components/classes/RequirementCard';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import { formatTimeLimitSetAt } from '@/features/show-map/cockpit/timeLimitSetAt';
import { classRequirementsFromClass, classTimeDisplay } from './classRequirementsFromClass';

export function ClassTimeCard({
  cls,
  registry,
  perAreaTimes,
  onSetMaxTime,
  timeZone,
}: {
  /** The live replicated class; null when the read found none. */
  cls: ReplicatedClass | null;
  registry: string;
  perAreaTimes: boolean;
  /** Makes the card a button; omitted where Set Max Time is not offered. */
  onSetMaxTime?: (() => void) | undefined;
  /** The show's zone: when given, the card says when the max time was set (MYK9-2120). */
  timeZone?: string | undefined;
}) {
  const requirements = cls ? classRequirementsFromClass(cls, registry) : null;
  const time = classTimeDisplay(cls, perAreaTimes, registry);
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
