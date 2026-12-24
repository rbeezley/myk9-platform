import { ChevronDown } from 'lucide-react';
import { formatRingLabel } from '@/utils/ringLabel';
import { shortDogNames } from './dogNames';
import { ScheduleClassRow } from './ScheduleClassRow';
import type { ScheduleElement } from './scheduleModel';
import type { ScheduleNames } from './scheduleNames';
import type { JudgePlacement } from '@/features/_shared/judgePlacement';

interface ScheduleElementCardProps {
  showId: string;
  element: ScheduleElement;
  judges: JudgePlacement;
  names: ScheduleNames;
  dogNamesByClassId: ReadonlyMap<string, readonly string[]>;
  defaultOpen: boolean;
}

export function ScheduleElementCard({
  showId,
  element,
  judges,
  names,
  dogNamesByClassId,
  defaultOpen,
}: ScheduleElementCardProps) {
  const myDogs = [...new Set(element.classes.flatMap(c => dogNamesByClassId.get(c.id) ?? []))];
  const summary = [
    element.ring && formatRingLabel(element.ring),
    judges.elementLines.get(element.element),
    element.firstTime && `from ${element.firstTime}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const showTime = element.classes.some(c => c.time);

  return (
    <details open={defaultOpen} className="group rounded-xl border border-border bg-card px-4">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <span className="min-w-0">
          <h3 className="font-semibold">{element.element}</h3>
          <span className="block text-sm text-muted-foreground">
            {summary}
            {myDogs.length > 0 && (
              <span className="group-open:hidden">
                {summary && ' · '}
                {shortDogNames(myDogs).join(', ')}
              </span>
            )}
          </span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180"
        />
      </summary>
      <ul className="divide-y divide-border border-t border-border">
        {element.classes.map(cls => {
          const judge = judges.classes.get(cls.id);
          return (
            <ScheduleClassRow
              key={cls.id}
              showId={showId}
              cls={cls}
              title={names.level(cls)}
              details={[
                !element.ring && cls.ring ? formatRingLabel(cls.ring) : null,
                judge?.onRow ? judge.text : null,
              ]}
              dogNames={dogNamesByClassId.get(cls.id) ?? []}
              showTime={showTime}
            />
          );
        })}
      </ul>
    </details>
  );
}
