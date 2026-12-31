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

import { Check, ClipboardCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { classRowStatusText } from './classRowStatusText';
import {
  joinNames,
  todayClassLabel,
  type TodayDog,
  type TodayRun,
  type TodayShow,
} from './myShowsToday';
import { retryClasses, type TodayCheckInState } from './useTodayCheckIn';

/**
 * INTENT: one lock for every check-in control in Today. Self check-in is online only, so offline
 * every button is greyed and nothing is sent; while a check-in saves, no second one starts.
 */
function useCheckInLocked(state: TodayCheckInState): boolean {
  const isOnline = useIsOnline();
  return state.busy.size > 0 || !isOnline;
}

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
  const locked = useCheckInLocked(state);
  if (run.rowKind === 'check-in-available' && dog) {
    return (
      <Button
        type="button"
        variant="outline"
        size="touch"
        disabled={locked}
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

/** A dog's line above the row: how far its last attempt got, or what is still open. */
function DogStatus({ dog, state }: { dog: TodayDog; state: TodayCheckInState }) {
  const retry = retryClasses(dog, state);
  if (retry.length > 0) {
    const retryNames = joinNames(retry.map(cls => todayClassLabel(cls, dog.dog)));
    return (
      <p role="status" className="text-sm font-semibold text-foreground">
        {dog.dogName}: {dog.confirmation ?? 'no classes checked in yet'}. {retryNames} did not go
        through.
      </p>
    );
  }
  // Fully checked in reads as the row's own "Willow checked in"; only partial progress needs a line.
  if (dog.confirmation && !dog.allCheckedIn) {
    return (
      <p role="status" className="text-sm font-semibold text-foreground">
        {dog.dogName}: {dog.confirmation}
      </p>
    );
  }
  return null;
}

/** The dog's place in the row: its button, its retry, or "Willow checked in". */
function DogCheckInButton({ dog, state }: { dog: TodayDog; state: TodayCheckInState }) {
  const busy = useCheckInLocked(state);
  const retry = retryClasses(dog, state);
  if (retry.length > 0) {
    const retryNames = joinNames(retry.map(cls => todayClassLabel(cls, dog.dog)));
    return (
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
    );
  }
  if (dog.targets.length > 0) {
    return (
      <Button
        type="button"
        size="touch"
        disabled={busy}
        aria-label={dog.label}
        onClick={() => void state.run([{ dog, classes: dog.targets }])}
        className={wideButton}
      >
        <ClipboardCheck className="mr-1.5 h-5 w-5 shrink-0" aria-hidden="true" />
        Check in {dog.dogName}
      </Button>
    );
  }
  if (dog.allCheckedIn) {
    return (
      <span className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-success/40 bg-background px-3 py-2 text-sm font-semibold text-foreground">
        <Check className="h-5 w-5 shrink-0 text-success" aria-hidden="true" />
        {dog.dogName} checked in
      </span>
    );
  }
  return null;
}

/**
 * One show's day check-in, as one row (MYK9-3433, Version D): "Check in Ranger" for each dog
 * with classes open, "Willow checked in" for each dog that is done, and, when more than one dog
 * still has classes open, one button for all of them. Offline the buttons are greyed: self
 * check-in is online only, so nothing would be sent.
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
  const isOnline = useIsOnline();
  const locked = useCheckInLocked(state);
  const shown = show.dogs.filter(
    dog => dog.targets.length > 0 || dog.allCheckedIn || retryClasses(dog, state).length > 0
  );
  const withStatus = show.dogs.filter(dog => dog.confirmation && !dog.allCheckedIn);
  if (shown.length === 0 && withStatus.length === 0) return null;
  const open = show.dogs.filter(dog => dog.targets.length > 0);
  const waiting = show.dogs.filter(
    dog => dog.targets.length > 0 || retryClasses(dog, state).length > 0
  );
  return (
    <div
      role="group"
      aria-label={`Check in at ${show.showName}`}
      className="space-y-2 rounded-md bg-background px-3 py-3"
    >
      {multi && <p className="break-words font-semibold text-foreground">{show.showName}</p>}
      {show.dogs.map(dog => (
        <DogStatus key={dog.key} dog={dog} state={state} />
      ))}
      <div className="flex flex-wrap gap-2">
        {shown.map(dog => (
          <DogCheckInButton key={dog.key} dog={dog} state={state} />
        ))}
      </div>
      {!isOnline && waiting.length > 0 && (
        <p className="text-sm font-semibold text-foreground">
          {joinNames(waiting.map(dog => `${dog.dogName}'s`))} check-in needs a signal. Nothing has
          been sent. Try again when you're connected, or check in at the desk.
        </p>
      )}
      {open.length > 1 && (
        <Button
          type="button"
          variant="outline"
          size="touch"
          disabled={locked}
          onClick={() => void state.run(open.map(dog => ({ dog, classes: dog.targets })))}
          className={wideButton}
        >
          Check in all dogs at {show.showName} ({joinNames(open.map(dog => dog.dogName))})
        </Button>
      )}
    </div>
  );
}
