import { Link } from 'react-router-dom';

import { getWaitlistJudgeDayHref } from '@/components/entries/management/entryManagementViews';
import { cn } from '@/lib/utils';

import type { JudgeDayLoad } from './judgeWorkload';

/** "121 of 125 entries", or just the count when the limit cannot be read. */
export function loadText({ entries, limit }: JudgeDayLoad): string {
  const noun = entries === 1 ? 'entry' : 'entries';
  return limit === null ? `${entries} ${noun}` : `${entries} of ${limit} entries`;
}

/**
 * One judge-day against its limit (MYK9-3662): the figure, "Full" at the limit, a thin bar, and
 * the dogs waiting, which opens the Waitlist page on that judge and day.
 */
export function JudgeDayFigure({
  showId,
  judgeId,
  date,
  label,
  load,
  linkWaiting,
  className,
}: {
  showId: string;
  judgeId: string | null;
  date: string;
  /** "Sat" in a collapsed header, "Sat, March 6" as a day heading. */
  label: string;
  load: JudgeDayLoad;
  /** Only managers can open the Waitlist page. */
  linkWaiting: boolean;
  className?: string | undefined;
}) {
  const heading = className !== undefined;
  return (
    <div className={cn('text-xs text-muted-foreground', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        {heading && <span className="font-semibold text-foreground">{label}</span>}
        <span className="flex min-w-0 flex-wrap items-center gap-x-1">
          <span>
            {heading ? '' : `${label} `}
            {loadText(load)}
            {load.full && <span className="font-semibold text-warning"> · Full</span>}
          </span>
        </span>
        {load.waiting > 0 && judgeId && linkWaiting && (
          <Link
            to={getWaitlistJudgeDayHref(showId, judgeId, date)}
            aria-label={`${load.waiting} waiting, ${label}: open the waitlist`}
            className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4"
          >
            {load.waiting} waiting
          </Link>
        )}
      </div>
      {load.limit !== null && load.limit > 0 && (
        <div aria-hidden="true" className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className={cn('h-full rounded-full', load.full ? 'bg-warning' : 'bg-success')}
            style={{ width: `${Math.min(100, (load.entries / load.limit) * 100)}%` }}
          />
        </div>
      )}
    </div>
  );
}
