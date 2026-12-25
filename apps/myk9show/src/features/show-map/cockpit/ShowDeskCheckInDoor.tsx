import { useMemo } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { pluralize } from '@/utils/pluralize';
import { useShowDeskScheduleRead } from '@/pages/secretary/useShowDeskScheduleRead';
import { getCheckInDeskHref } from '@/components/entries/management/checkInDesk/checkInDeskRoutes';
import {
  buildCheckInDeskClasses,
  buildCheckInDeskPeople,
} from '@/components/entries/management/checkInDesk/checkInDeskModel';
import {
  buildDeskDays,
  tallyDay,
  type DeskTally,
} from '@/components/entries/management/checkInDesk/checkInDeskDay';
import type { EntryManagementEntry } from '@/types/entry-management-types';

/**
 * Today's check-in progress for the Show Desk door, or null when the show does not run today.
 * The same classes, people and tally the desk itself draws, so the two cannot disagree.
 */
export function useCheckInDoor(
  showId: string,
  entries: ReadonlyMap<string, EntryManagementEntry> | undefined,
  now: Date
): DeskTally | null {
  const { trials, trialClasses } = useShowDeskScheduleRead();
  return useMemo(() => {
    const classes = buildCheckInDeskClasses(
      trials.filter(trial => trial.showId === showId),
      trialClasses
    );
    const days = buildDeskDays(classes, now);
    if (!days.today) return null;
    const people = buildCheckInDeskPeople([...(entries?.values() ?? [])], classes, now);
    return tallyDay(people, days, days.today);
  }, [entries, now, showId, trialClasses, trials]);
}

/**
 * "Open check-in desk" in the schedule's own heading row on show days (MYK9-3588): in reach without
 * another banner, and the schedule stays where it was.
 */
export function ShowDeskCheckInDoor({ showId, tally }: { showId: string; tally: DeskTally }) {
  return (
    <Button asChild className="h-auto min-h-11 gap-2 px-4 py-1.5">
      <Link to={getCheckInDeskHref({ showId })}>
        <ClipboardCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
        <span className="text-left leading-tight">
          <span className="block font-semibold">Open check-in desk</span>
          {tally.total > 0 && (
            <span className="block text-xs tabular-nums">
              {tally.in} of {tally.total} {pluralize(tally.total, 'dog')} checked in
            </span>
          )}
        </span>
      </Link>
    </Button>
  );
}
