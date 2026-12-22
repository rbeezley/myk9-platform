/**
 * Check-in inside the Today panel (MYK9-3294 phase 4, part 2).
 *
 * INTENT: single write path. Every control here calls the page's day check-in, the same
 * sequential loop over `updateEntryCheckIn` the dog card's day button uses, and every gate comes
 * from the same `todayCheckIn` / row-state rules. "Try again" writes only the classes the failed
 * attempt covered that are still open, never classes the exhibitor did not choose.
 *
 * (Named TodayCheckInControls, not TodayCheckIn: `todayCheckIn.ts` sits beside it, and the two
 * names collide on case-insensitive filesystems.)
 *
 * @module MyEntriesPage/modules/TodayCheckInControls
 */

import { ClipboardCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { classRowStatusText } from './classRowStatusText';
import {
  joinNames,
  todayClassLabel,
  type TodayDog,
  type TodayRun,
  type TodayShow,
} from './myShowsToday';
import { retryClasses, type TodayCheckInState } from './useTodayCheckIn';

/** The class's own control: Check in when it is open, else the row's state word. */
export function RunCheckInControl({
  run,
  dog,
  state,
  label = 'Check in',
}: {
  run: TodayRun;
  dog: TodayDog | undefined;
  state: TodayCheckInState;
  label?: string;
}) {
  if (run.rowKind === 'check-in-available' && dog) {
    return (
      <Button
        type="button"
        variant="outline"
        size="touch"
        disabled={state.busy.size > 0}
        aria-label={
          label === 'Check in'
            ? `Check in ${run.dogName} for ${run.className}`
            : `${label}: ${run.dogName}, ${run.className}`
        }
        onClick={() => void state.run([{ dog, classes: [run.cls] }])}
        className="h-auto shrink-0 whitespace-normal py-2"
      >
        {label}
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
 * True when the dog's day button would check in exactly this one class, so a second
 * "Check in for this class" button beside Next up would do the same thing twice.
 */
export function dayButtonCoversOnly(run: TodayRun, show: TodayShow | undefined): boolean {
  if (run.rowKind !== 'check-in-available') return false;
  const dog = show?.dogs.find(candidate => candidate.key === run.dogKey);
  return dog?.targets.length === 1 && dog.targets[0]?.id === run.cls.id;
}

const wideButton = 'h-auto max-w-full whitespace-normal py-2 text-left [overflow-wrap:anywhere]';

function DogCheckIn({ dog, state }: { dog: TodayDog; state: TodayCheckInState }) {
  const busy = state.busy.size > 0;
  const retry = retryClasses(dog, state);
  const didFail = retry.length > 0;
  const retryNames = joinNames(retry.map(cls => todayClassLabel(cls, dog.dog)));
  if (!didFail && dog.targets.length === 0 && !dog.confirmation) return null;
  return (
    <div className="space-y-2">
      {didFail && (
        <p role="status" className="text-sm font-semibold text-foreground">
          {dog.dogName}: {dog.confirmation ?? 'no classes checked in yet'}. {retryNames} did not go
          through.
        </p>
      )}
      {!didFail && dog.confirmation && (
        <p role="status" className="text-sm font-semibold text-foreground">
          {dog.dogName}: {dog.confirmation}
        </p>
      )}
      {didFail ? (
        <Button
          type="button"
          size="touch"
          disabled={busy}
          onClick={() => void state.run([{ dog, classes: retry }])}
          className={wideButton}
        >
          <ClipboardCheck className="mr-1.5 h-5 w-5 shrink-0" aria-hidden="true" />
          Try again for {dog.dogName}: {retryNames}
        </Button>
      ) : (
        dog.targets.length > 0 && (
          <Button
            type="button"
            size="touch"
            disabled={busy}
            onClick={() => void state.run([{ dog, classes: dog.targets }])}
            className={wideButton}
          >
            <ClipboardCheck className="mr-1.5 h-5 w-5 shrink-0" aria-hidden="true" />
            {dog.label}
          </Button>
        )
      )}
    </div>
  );
}

/**
 * One show's day check-in: each dog's own button and how far its last attempt got, and, when
 * more than one dog still has classes open, one button for all of them.
 */
export function DayCheckInActions({
  show,
  multi,
  state,
}: {
  show: TodayShow;
  multi: boolean;
  state: TodayCheckInState;
}) {
  const shown = show.dogs.filter(
    dog => dog.targets.length > 0 || dog.confirmation || retryClasses(dog, state).length > 0
  );
  if (shown.length === 0) return null;
  const open = show.dogs.filter(dog => dog.targets.length > 0);
  return (
    <div
      role="group"
      aria-label={`Check in at ${show.showName}`}
      className="space-y-3 rounded-md bg-background px-3 py-3"
    >
      {multi && <p className="break-words font-semibold text-foreground">{show.showName}</p>}
      {shown.map(dog => (
        <DogCheckIn key={dog.key} dog={dog} state={state} />
      ))}
      {open.length > 1 && (
        <Button
          type="button"
          variant="outline"
          size="touch"
          disabled={state.busy.size > 0}
          onClick={() => void state.run(open.map(dog => ({ dog, classes: dog.targets })))}
          className={wideButton}
        >
          Check in all dogs at {show.showName} ({joinNames(open.map(dog => dog.dogName))})
        </Button>
      )}
    </div>
  );
}
