import { getWaitlistJudgeDayHref } from '@/components/entries/management/entryManagementViews';

import { cn } from '@/lib/utils';

import { EntryLimitBar } from '../EntryLimitBar';

import type { JudgeDayLoad } from './judgeWorkload';

/** One judge-day against its limit (MYK9-3662). "N waiting" opens the Waitlist page on it. */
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
  /** "Sat" in a collapsed header, "Sat, March 6" as a day heading (which passes a className). */
  label: string;
  load: JudgeDayLoad;
  /** Only managers can open the Waitlist page. */
  linkWaiting: boolean;
  className?: string | undefined;
}) {
  const heading = className !== undefined;
  if (load.entries === null) {
    return (
      <p className={cn('text-xs text-muted-foreground', className)}>{label}: entries not loaded</p>
    );
  }
  return (
    <EntryLimitBar
      entries={load.entries}
      limit={load.limit}
      waiting={load.waiting}
      waitingHref={judgeId && linkWaiting ? getWaitlistJudgeDayHref(showId, judgeId, date) : null}
      name={label}
      heading={heading ? label : undefined}
      prefix={heading ? undefined : label}
      className={className}
    />
  );
}
