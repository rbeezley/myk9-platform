import { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { useShowDeskScheduleRead } from '@/pages/secretary/useShowDeskScheduleRead';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { EntryFormsViewSwitch } from '../EntryFormsViewSwitch';
import { CheckInDeskBoard } from './CheckInDeskBoard';
import { buildCheckInDeskClasses, buildCheckInDeskPeople } from './checkInDeskModel';
import { useMinuteClock } from './useMinuteClock';
import type { EntriesRefresh } from './entriesRefresh';

interface CheckInDeskProps {
  showId: string;
  entries: readonly EntryManagementEntry[];
  /** Entries are still loading, or the read failed (unknown, not empty). */
  loading: boolean;
  unknown: boolean;
  onRetry: () => void;
  /** Re-reads the page's entries after a write, handed the ids whose writes were stored. */
  onRefreshEntries?: EntriesRefresh;
  /** Fixed clock for tests; the desk otherwise ticks once a minute. */
  currentDate?: Date | null;
}

/**
 * Entry Forms' "Check-in desk" (MYK9-1689, split pane MYK9-3588): everyone entered on the show in
 * one column, the exhibitor at the table beside it with a card per dog. One tap checks a dog in to
 * everything waiting today; a class's status opens the picker for the exceptions (Conflict, undo).
 */
export function CheckInDesk({
  showId,
  entries,
  loading,
  unknown,
  onRetry,
  onRefreshEntries,
  currentDate,
}: CheckInDeskProps) {
  const now = useMinuteClock(currentDate);
  const { trials, trialClasses, readPending, readFailed, retry } = useShowDeskScheduleRead();
  const classes = useMemo(
    () =>
      buildCheckInDeskClasses(
        trials.filter(trial => trial.showId === showId),
        trialClasses
      ),
    [showId, trialClasses, trials]
  );
  const people = useMemo(
    () => buildCheckInDeskPeople(entries, classes, now),
    [classes, now, entries]
  );
  const viewSwitch = <EntryFormsViewSwitch showId={showId} current="check-in" />;

  if (loading || (readPending && trials.length === 0)) {
    return (
      <div className="space-y-3">
        {viewSwitch}
        <div className="py-6 text-sm text-muted-foreground">Loading exhibitors...</div>
      </div>
    );
  }
  // The board stays mounted under a failed re-read, so the search, the chosen exhibitor, a pending
  // Undo and an open pull question are all still there when it recovers.
  const failed = unknown || readFailed;
  return (
    <>
      {failed && (
        <div className="space-y-3">
          {viewSwitch}
          <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
            <p className="font-medium text-destructive">Couldn't load exhibitors.</p>
            <p className="mt-1 text-muted-foreground">
              We could not load the exhibitor list. Retry, or carry on from the class schedule.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => {
                if (unknown) onRetry();
                if (readFailed) void retry();
              }}
            >
              Try again
            </Button>
          </div>
        </div>
      )}
      <div hidden={failed}>
        <CheckInDeskBoard
          showId={showId}
          entries={entries}
          classes={classes}
          people={people}
          now={now}
          onRefreshEntries={onRefreshEntries}
        />
      </div>
    </>
  );
}
