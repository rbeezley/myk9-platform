import { Link } from 'react-router-dom';
import { ClipboardCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CheckInDeskDogCard } from './CheckInDeskDogCard';
import { deskOwedHref, type DeskOwedLine } from './deskAmountOwed';
import { rowsOnDay, tallyDogs, type DeskDays, isViewingToday } from './checkInDeskDay';
import { groupCheckInDeskDogs, type CheckInDeskDog } from './checkInDeskModel';
import { checkedInAllLine, checkedInDogLine } from './checkInResultLines';
import { firstClassLine } from './firstClassForExhibitor';
import type { PeopleRosterPerson } from './peopleRoster';
import { changeDeskRowStatus } from './deskRowStatus';
import type { useCheckInDeskActions } from './useCheckInDeskActions';
import type { useDeskPull } from './useDeskPull';

interface CheckInDeskDetailProps {
  showId: string;
  person: PeopleRosterPerson;
  days: DeskDays;
  day: string | null;
  dayClassIds: ReadonlySet<string>;
  owedLines: readonly DeskOwedLine[];
  /** Dogs still waiting today across the show, for the "what is left" line (MYK9-2963). */
  dogsWaitingToday: number;
  busyIds: ReadonlySet<string>;
  errorIds: ReadonlySet<string>;
  error: string | null;
  setStatus: ReturnType<typeof useCheckInDeskActions>['setStatus'];
  /** A one-tap check-in: what changed, and whether it finishes this exhibitor. */
  onCheckIn: (subject: string, ids: readonly string[], line: string, finishes: boolean) => void;
  pull: ReturnType<typeof useDeskPull>;
}

function bulkLabel(waiting: number, dogs: number): string {
  if (waiting !== dogs) return `Check in all dogs (${waiting})`;
  return waiting === 2 ? 'Check in both dogs' : `Check in all ${waiting} dogs`;
}

/** The chosen exhibitor: what is owed, what runs first, and each dog with its armband. */
export function CheckInDeskDetail({
  showId,
  person,
  days,
  day,
  dayClassIds,
  owedLines,
  dogsWaitingToday,
  busyIds,
  errorIds,
  error,
  setStatus,
  onCheckIn,
  pull,
}: CheckInDeskDetailProps) {
  // One-tap check-in belongs to today alone: another day is looked at, not checked in.
  const viewingToday = isViewingToday(days, day);
  const dogs = groupCheckInDeskDogs(person);
  const waiting = viewingToday ? dogs.filter(dog => dog.pendingEntryIds.length > 0) : [];
  const dayRows = rowsOnDay(person.classRows, days, day);
  // The same count the list's chip shows: a waitlisted or pulled dog is not one of "both".
  const dogsOnDay = tallyDogs(dayRows).total;
  // A run with no date is never folded away: nobody could tell which day to open for it.
  const shownRowIds = new Set(dayRows.map(row => row.id));
  for (const row of person.classRows) {
    if (!days.dayOfClass.has(row.sourceClass.classId ?? row.sourceClass.id))
      shownRowIds.add(row.id);
  }
  const anyOtherDay = person.classRows.some(row => row.dayLabel);
  const anyBusy = person.classRows.some(row => busyIds.has(row.entryId));
  const firstClass = viewingToday ? firstClassLine(person.classRows, dayClassIds) : null;
  const pendingCount = dogs.reduce((total, dog) => total + dog.pendingEntryIds.length, 0);

  const checkInDog = (dog: CheckInDeskDog) =>
    onCheckIn(
      dog.dogName,
      dog.pendingEntryIds,
      checkedInDogLine(dog.dogName, dog.pendingEntryIds.length, dogsWaitingToday - 1),
      dog.pendingEntryIds.length === pendingCount
    );

  return (
    <section aria-label={person.name} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 tabIndex={-1} data-desk-heading className="break-words text-lg font-semibold">
            {person.name}
          </h3>
          {person.alternateNames.length > 0 && (
            <p className="truncate text-xs text-muted-foreground">
              Also entered as {person.alternateNames.join(', ')}
            </p>
          )}
        </div>
        {waiting.length > 1 && (
          <Button
            type="button"
            data-checkin-primary
            className="h-auto min-h-12 gap-2 whitespace-normal px-5 py-2 text-base max-sm:w-full max-sm:px-2"
            disabled={anyBusy}
            aria-label={
              anyOtherDay
                ? `${bulkLabel(waiting.length, dogsOnDay)} today, today's classes only`
                : undefined
            }
            onClick={() => {
              const ids = waiting.flatMap(dog => dog.pendingEntryIds);
              onCheckIn(
                person.name,
                ids,
                checkedInAllLine(waiting.length, ids.length, dogsWaitingToday - waiting.length),
                true
              );
            }}
          >
            <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
            {bulkLabel(waiting.length, dogsOnDay)}
            {anyOtherDay ? ' today' : ''}
          </Button>
        )}
      </div>
      {owedLines.length > 0 && (
        <div className="rounded-md border border-warning bg-warning/10 px-3">
          {owedLines.map(line => (
            <Link
              key={line.formKey}
              to={deskOwedHref(showId, line.formKey)}
              className="flex min-h-11 items-center justify-between gap-2 text-sm font-medium text-warning underline-offset-2 hover:underline"
            >
              <span>{line.label}</span>
              <span aria-hidden="true">Open entry form</span>
            </Link>
          ))}
        </div>
      )}
      {firstClass && <p className="text-sm text-muted-foreground">{firstClass}</p>}
      {dogs.map(dog => (
        <CheckInDeskDogCard
          key={dog.key}
          dog={dog}
          personName={person.name}
          shownRowIds={shownRowIds}
          allowCheckIn={viewingToday}
          busyIds={busyIds}
          error={dog.rows.some(row => errorIds.has(row.entryId)) ? error : null}
          onCheckIn={checkInDog}
          onSetStatus={(row, status) => changeDeskRowStatus(row, status, { setStatus }, pull)}
          onUnpull={pull.requestUnpull}
          clearingId={pull.clearingId}
          onClearFlag={row => void pull.clearFlag(row)}
        />
      ))}
    </section>
  );
}
