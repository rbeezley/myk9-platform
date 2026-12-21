/**
 * Check-in inside the Today panel (MYK9-3294 phase 4, part 2).
 *
 * INTENT: single write path. Every control here calls the page's day check-in, the same
 * sequential loop over `updateEntryCheckIn` the dog card's day button uses, and every gate comes
 * from the same `todayCheckIn` / row-state rules. A half-finished batch leaves each class showing
 * its own real state, and tapping again re-derives the targets, so only the classes still open
 * are retried.
 *
 * @module MyEntriesPage/modules/TodayCheckIn
 */

import { ClipboardCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { classRowStatusText } from './classRowStatusText';
import { joinNames, type TodayDog, type TodayRun, type TodayShow } from './myShowsToday';
import type { TodayCheckInState } from './useTodayCheckIn';

/** The class's own control: Check in when it is open, else the row's state word. */
export function RunCheckInControl({
  run,
  dog,
  state,
}: {
  run: TodayRun;
  dog: TodayDog | undefined;
  state: TodayCheckInState;
}) {
  if (run.rowKind === 'check-in-available' && dog) {
    return (
      <Button
        type="button"
        variant="outline"
        size="touch"
        disabled={state.busy.has(dog.key)}
        aria-label={`Check in ${run.dogName} for ${run.className}`}
        onClick={() => void state.run([{ dog, classes: [run.cls] }])}
        className="shrink-0"
      >
        Check in
      </Button>
    );
  }
  const word = classRowStatusText(run.rowKind);
  if (!word) return null;
  return (
    <span className="shrink-0 text-sm font-semibold text-foreground">
      {word.charAt(0).toUpperCase() + word.slice(1)}
    </span>
  );
}

/**
 * The next run's dog: its day check-in, the line that says how far a half-finished batch got,
 * and, when other dogs at the same show still have classes open, one button for all of them.
 */
export function DayCheckInActions({
  show,
  dogKey,
  state,
}: {
  show: TodayShow | undefined;
  dogKey: string;
  state: TodayCheckInState;
}) {
  const dog = show?.dogs.find(candidate => candidate.key === dogKey);
  if (!show || !dog) return null;
  const open = show.dogs.filter(candidate => candidate.targets.length > 0);
  const busy = state.busy.size > 0;
  const didFail = state.failed.has(dog.key) && dog.targets.length > 0;
  return (
    <div className="mt-3 space-y-2">
      {didFail && (
        <p role="status" className="text-sm font-semibold text-foreground">
          {dog.dogName}: {dog.confirmation ?? 'no classes checked in yet'}. The rest did not go
          through.
        </p>
      )}
      {!didFail && dog.confirmation && (
        <p role="status" className="text-sm font-semibold text-foreground">
          {dog.dogName}: {dog.confirmation}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {dog.targets.length > 0 && (
          <Button
            type="button"
            size="touch"
            disabled={busy}
            onClick={() => void state.run([{ dog, classes: dog.targets }])}
            className="h-auto max-w-full whitespace-normal py-2 text-left [overflow-wrap:anywhere]"
          >
            <ClipboardCheck className="mr-1.5 h-5 w-5 shrink-0" aria-hidden="true" />
            {didFail ? `Try again for ${dog.dogName}` : dog.label}
          </Button>
        )}
        {open.length > 1 && (
          <Button
            type="button"
            variant="outline"
            size="touch"
            disabled={busy}
            onClick={() =>
              void state.run(
                open.map(candidate => ({ dog: candidate, classes: candidate.targets }))
              )
            }
            className="h-auto max-w-full whitespace-normal py-2 text-left [overflow-wrap:anywhere]"
          >
            Check in all dogs at {show.showName} ({joinNames(open.map(c => c.dogName))})
          </Button>
        )}
      </div>
    </div>
  );
}
