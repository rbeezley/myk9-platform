import { Check } from 'lucide-react';

import { cn } from '@/lib/utils';
import type { ClassChecklistState } from './classChecklist';
import type { StepPhase, StepSegmentGroup } from './classStepSegmentModel';

function segmentTone(state: ClassChecklistState, phase: StepPhase): string {
  if (state === 'done') return 'bg-success';
  if (state === 'reprint') return 'bg-warning';
  if (state === 'unknown') return 'bg-muted-foreground/25';
  return phase === 'current' ? 'bg-primary' : 'bg-border';
}

const LABEL_TONE: Record<StepPhase, string> = {
  current: 'font-semibold text-primary',
  done: 'text-foreground',
  later: 'text-muted-foreground',
};

/**
 * The checklist at a glance (MYK9-2968): one segment per checklist item, colored by its state,
 * with each step's words under the segments it covers. Print paperwork spans two segments under a
 * bracket. Hidden from screen readers: the summary line beside it says the same thing in words,
 * and the step list holds every step. A phone shows the segments only; the summary line names the
 * next step there.
 */
export function ClassStepSegments({
  groups,
  total,
  inline = false,
}: {
  groups: readonly StepSegmentGroup[];
  total: number;
  /** The segments alone, small, inside the laptop's one-line next step (MYK9-2968). */
  inline?: boolean;
}) {
  const columns = { gridTemplateColumns: `repeat(${Math.max(total, 1)}, minmax(0, 1fr))` };
  return (
    <div
      aria-hidden="true"
      data-testid="class-checklist-bar"
      className={inline ? 'w-24 shrink-0' : 'mt-2'}
    >
      <div className="grid gap-1" style={columns}>
        {groups.flatMap(group =>
          group.states.map((state, index) => (
            <span
              key={`${group.id}-${index}`}
              data-state={state}
              className={cn('h-1.5 rounded-full', segmentTone(state, group.phase))}
            />
          ))
        )}
      </div>
      <div className={cn('mt-1.5 hidden gap-1', !inline && 'sm:grid')} style={columns}>
        {groups.map(group => (
          <span
            key={group.id}
            data-phase={group.phase}
            style={{ gridColumn: `span ${Math.max(group.states.length, 1)}` }}
            className={cn('min-w-0 break-words text-xs leading-snug', LABEL_TONE[group.phase])}
          >
            {/* A bracket over a step that covers more than one segment: a line with short ends.
                Every label keeps the bracket's room, so all the labels start on one line. */}
            <span
              className={cn(
                'mb-1 block h-1.5',
                group.states.length > 1 &&
                  'rounded-t-sm border-x border-t border-muted-foreground/40'
              )}
            />
            {group.phase === 'done' && (
              <Check className="mr-0.5 inline h-3.5 w-3.5 align-[-2px] text-success" />
            )}
            {group.label}
          </span>
        ))}
      </div>
    </div>
  );
}
