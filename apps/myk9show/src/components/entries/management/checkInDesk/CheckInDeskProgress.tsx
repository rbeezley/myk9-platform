import { cn } from '@/lib/utils';
import { pluralize } from '@/utils/pluralize';
import type { DeskTally } from './checkInDeskDay';

/** "42 of 68 dogs checked in", a thin bar, and what is left (MYK9-3588). */
export function CheckInDeskProgress({
  tally,
  className,
}: {
  tally: DeskTally;
  className?: string;
}) {
  if (tally.total === 0) return null;
  const left = tally.total - tally.in;
  return (
    <div
      className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 text-sm', className)}
      data-testid="check-in-progress"
    >
      <p>
        <span className="text-base font-semibold tabular-nums">
          {tally.in} of {tally.total}
        </span>{' '}
        {pluralize(tally.total, 'dog')} checked in
      </p>
      <span aria-hidden="true" className="h-2 w-32 overflow-hidden rounded-full bg-muted">
        <span
          className="block h-full rounded-full bg-success"
          style={{ width: `${(tally.in / tally.total) * 100}%` }}
        />
      </span>
      <p className="text-muted-foreground tabular-nums">
        {left === 0 ? 'All checked in' : `${left} remaining`}
      </p>
    </div>
  );
}
