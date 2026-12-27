import { Link } from 'react-router-dom';

import { cn } from '@/lib/utils';

/** "121 of 125 entries", or just the count when there is no limit to show. */
export function entryCountText(entries: number, limit: number | null): string {
  const noun = entries === 1 ? 'entry' : 'entries';
  return limit === null ? `${entries} ${noun}` : `${entries} of ${limit} entries`;
}

/**
 * Entries against a limit, wherever Show Desk has one: the figure, "Full" at the limit, a thin
 * bar, and the dogs waiting (MYK9-3662, shared with the trial limit of MYK9-3672).
 */
export function EntryLimitBar({
  entries,
  limit,
  waiting,
  waitingHref,
  name,
  heading,
  prefix,
  className,
}: {
  entries: number;
  /** Null when there is no limit to show: the count stands alone, with no bar. */
  limit: number | null;
  waiting: number;
  /** Where "N waiting" goes; null hides it (only managers can open the Waitlist page). */
  waitingHref: string | null;
  /** Names what is waiting, for screen readers: "Sat, March 6". */
  name: string;
  /** A title on the figure's line. */
  heading?: string | undefined;
  /** Words before the figure: "Sat". */
  prefix?: string | undefined;
  className?: string | undefined;
}) {
  const full = limit !== null && entries >= limit;
  return (
    <div className={cn('text-xs text-muted-foreground', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        {heading && <span className="font-semibold text-foreground">{heading}</span>}
        <span>
          {prefix ? `${prefix} ` : ''}
          {entryCountText(entries, limit)}
          {full && <span className="font-semibold text-warning"> · Full</span>}
        </span>
        {waiting > 0 && waitingHref && (
          <Link
            to={waitingHref}
            aria-label={`${waiting} waiting, ${name}: open the waitlist`}
            className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4"
          >
            {waiting} waiting
          </Link>
        )}
      </div>
      {limit !== null && limit > 0 && (
        <div aria-hidden="true" className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className={cn('h-full rounded-full', full ? 'bg-warning' : 'bg-success')}
            style={{ width: `${Math.min(100, (entries / limit) * 100)}%` }}
          />
        </div>
      )}
    </div>
  );
}
