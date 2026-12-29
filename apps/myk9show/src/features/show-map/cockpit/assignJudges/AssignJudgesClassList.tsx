import { Checkbox } from '@/components/ui/checkbox';
import { formatTrialDayHeading } from '../cockpitClock';
import { isJudgeLocked } from '../judgeView/useScheduleJudgeAssign';

import type { AssignableClass, AssignableTrial } from './useAssignJudgesData';

function lockLabel(cls: AssignableClass): string | null {
  if (!isJudgeLocked(cls)) return null;
  if (cls.lifecycle === 'cancelled') return 'Cancelled';
  return cls.lifecycle === null ? 'Status not loaded' : 'Started';
}

/** The show's classes by trial, each with its judge or "No judge", to tick. */
export function AssignJudgesClassList({
  trials,
  ticked,
  onTick,
}: {
  trials: readonly AssignableTrial[];
  ticked: ReadonlySet<string>;
  onTick: (classIds: readonly string[], checked: boolean) => void;
}) {
  return trials.map((trial, index) => {
    const open = trial.classes.filter(cls => !isJudgeLocked(cls)).map(cls => cls.id);
    // The store's trial number may already read "Trial 1".
    const number = (trial.number || String(index + 1)).replace(/^trial\s*/i, '');
    const heading = `Trial ${number} · ${formatTrialDayHeading(trial.date)}`;
    return (
      <section key={trial.id} aria-label={heading} className="overflow-hidden rounded-xl border">
        <label className="flex min-h-12 items-center gap-3 border-b bg-muted px-4 py-2 font-semibold">
          <Checkbox
            checked={open.length > 0 && open.every(id => ticked.has(id))}
            disabled={open.length === 0}
            onCheckedChange={checked => onTick(open, checked === true)}
            aria-label={`Select all in ${heading}`}
          />
          <span className="flex-1">{heading}</span>
          <span className="text-sm font-medium text-muted-foreground">Select all</span>
        </label>
        {trial.classes.map(cls => {
          const locked = lockLabel(cls);
          return (
            <label
              key={cls.id}
              className="flex min-h-12 items-center gap-3 border-b px-4 py-2 last:border-b-0"
            >
              <Checkbox
                checked={!locked && ticked.has(cls.id)}
                disabled={locked !== null}
                onCheckedChange={checked => onTick([cls.id], checked === true)}
                aria-label={cls.name}
              />
              <span className="min-w-0 flex-1 break-words font-medium">
                {cls.name}
                {locked && (
                  <span className="block text-sm font-normal text-muted-foreground">
                    {locked}: judge cannot change
                  </span>
                )}
              </span>
              {cls.judgeId || cls.judgeName ? (
                <span className="text-right text-sm text-muted-foreground">
                  {cls.judgeName || 'Judge assigned'}
                </span>
              ) : (
                <span className="shrink-0 rounded-full border border-warning bg-warning/15 px-2.5 py-0.5 text-sm font-semibold">
                  No judge
                </span>
              )}
            </label>
          );
        })}
      </section>
    );
  });
}
