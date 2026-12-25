import { StatusChange } from '@/components/common/StatusChange';
import { checkInDogAriaLabel, checkInDogLabel } from './checkInResultLines';
import { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { CheckInStatus } from '@myk9/core';
import { Button } from '@/components/ui/button';
import { ArmbandBadge } from '@/components/common/ArmbandBadge';
import { StatusPickerDialog } from '@/components/common/StatusPickerDialog';
import { StatusBadge } from '@/components/status';
import { cn } from '@/lib/utils';
import type { CheckInDeskDog } from './checkInDeskModel';
import { ARRIVED } from './checkInDeskDay';
import { deskClassLine } from './deskClassLine';
import { deskPutBackReason, flaggedPullLabel, isFlaggedPull } from './deskStatus';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import {
  DESK_CHECK_IN_STATUSES,
  DESK_STATUS_LABELS,
  type PeopleRosterClassRow,
} from './peopleRoster';

interface CheckInDeskDogCardProps {
  dog: CheckInDeskDog;
  personName: string;
  /** The chosen day's runs; the dog's others wait behind "View all days". Absent shows every run. */
  shownRowIds?: ReadonlySet<string>;
  /** False while another day is on screen: one-tap check-in is for today only. */
  allowCheckIn?: boolean;
  busyIds: ReadonlySet<string>;
  /** A failed write for one of this dog's classes, shown on the card where the secretary is. */
  error: string | null;
  onCheckIn: (dog: CheckInDeskDog) => void;
  onSetStatus: (row: PeopleRosterClassRow, status: CheckInStatus) => void;
  /** Put back a pulled class (MYK9-1749); asks first. */
  onUnpull: (row: PeopleRosterClassRow) => void;
  /** The flagged pull being cleared, if any. */
  clearingId: string | null;
  /** Clear a flagged pull back to the check-in it overwrote (MYK9-1753). */
  onClearFlag: (row: PeopleRosterClassRow) => void;
}

/**
 * One dog on the Check-in desk (MYK9-1736): the armband badge the entry cards use, one tap to
 * check the dog in to everything waiting today, and a tappable status per class for the
 * exceptions (a ring conflict, an undo).
 * INTENT: checking a dog in is one tap. Per-class changes are there, never in the way.
 */
export function CheckInDeskDogCard({
  dog,
  personName,
  shownRowIds,
  allowCheckIn = true,
  busyIds,
  error,
  onCheckIn,
  onSetStatus,
  onUnpull,
  clearingId,
  onClearFlag,
}: CheckInDeskDogCardProps) {
  const isOnline = useIsOnline();
  const [pickerId, setPickerId] = useState<string | null>(null);
  // The class as it is now, not as it was when the picker opened: if ringside has moved it on,
  // the picker closes rather than offer to write over the run.
  const pickerRow = dog.rows.find(row => row.entryId === pickerId && row.deskStatusEditable);
  // Forget the closed picker too, so it never reopens on its own if the class comes back.
  if (pickerId && !pickerRow) setPickerId(null);
  const [allDays, setAllDays] = useState(false);
  const shownRows =
    !shownRowIds || allDays ? dog.rows : dog.rows.filter(row => shownRowIds.has(row.id));
  const hiddenCount = dog.rows.length - shownRows.length;
  const busy = dog.rows.some(row => busyIds.has(row.entryId));
  // Judged over the classes the desk handles today: another day's class or a real Pull never
  // keeps the confirmation away. A flagged pull or a Conflict does, since it needs the secretary.
  const deskRows = dog.rows.filter(row => row.deskStatusEditable && !row.dayLabel);
  // A dog with classes on other days: the tap covers today only. The button always says "today"
  // and how many runs (MYK9-2963); other days' lines are marked (MYK9-2960).
  const multiDay = dog.rows.some(row => row.dayLabel);
  const allCheckedIn = deskRows.length > 0 && deskRows.every(row => ARRIVED.has(row.checkInStatus));

  return (
    <article
      aria-label={dog.dogName}
      className={cn('rounded-lg border bg-card p-3', allCheckedIn && 'bg-muted/50')}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <ArmbandBadge armband={dog.armband} className="h-12 min-w-12 text-lg" />
        {/* The name keeps room (basis-32) so a long action wraps below it on a phone instead of crushing the name (MYK9-3104). */}
        <p className="min-w-0 flex-1 basis-32 break-words font-semibold">{dog.dogName}</p>
        {allowCheckIn && dog.pendingEntryIds.length > 0 ? (
          <Button
            type="button"
            data-checkin-primary
            size="sm"
            className="h-auto min-h-12 shrink-0 whitespace-normal px-4 py-2 max-sm:w-full max-sm:px-2"
            disabled={busy}
            aria-label={checkInDogAriaLabel(dog.dogName, dog.pendingEntryIds.length)}
            onClick={() => onCheckIn(dog)}
          >
            {busy ? 'Checking in...' : checkInDogLabel(dog.pendingEntryIds.length)}
          </Button>
        ) : allowCheckIn && allCheckedIn ? (
          <span className="flex shrink-0 items-center gap-1 text-sm font-medium text-success">
            <Check className="h-4 w-4" aria-hidden="true" />
            Checked in
          </span>
        ) : null}
      </div>
      <ul className="mt-2 space-y-1 sm:pl-[3.75rem]">
        {shownRows.map(row => {
          const putBackReason = deskPutBackReason(row, isOnline);
          const badge = (
            <StatusChange value={row.statusLabel}>
              <StatusBadge
                family="entry"
                status={row.statusValue}
                label={row.statusLabel}
                className="shrink-0 text-xs"
              />
            </StatusChange>
          );
          return (
            <li
              key={row.id}
              className="flex flex-wrap items-center justify-between gap-x-2 border-t pt-1 text-sm first:border-t-0 first:pt-0"
            >
              <span className="min-w-0 flex-1 basis-48 text-muted-foreground">
                {multiDay && row.isToday && (
                  <span className="mr-1.5 rounded bg-primary/10 px-1.5 py-0.5 text-xs font-semibold text-primary">
                    Today
                  </span>
                )}
                {deskClassLine(row)}
              </span>
              {row.deskStatusEditable || row.deskCanUnpull ? (
                <button
                  type="button"
                  disabled={busyIds.has(row.entryId) || (row.deskCanUnpull && !isOnline)}
                  aria-label={
                    row.deskCanUnpull
                      ? `Put ${dog.dogName} back in ${row.className}`
                      : `Change status for ${dog.dogName}, ${deskClassLine(row)}: ${row.statusLabel}`
                  }
                  onClick={() => (row.deskCanUnpull ? onUnpull(row) : setPickerId(row.entryId))}
                  className="flex min-h-11 shrink-0 items-center gap-0.5 rounded-md px-1 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  {badge}
                  <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                </button>
              ) : (
                badge
              )}
              {(putBackReason ?? row.lockedReason) && (
                <span className="basis-full text-xs text-muted-foreground">
                  {putBackReason ?? row.lockedReason}
                </span>
              )}
              {isFlaggedPull(row) && (
                <div className="flex basis-full flex-wrap items-center gap-2 pb-1">
                  <span className="min-w-0 flex-1 basis-48 text-xs text-muted-foreground">
                    {flaggedPullLabel(row.sourceClass.checkInPulledBy)} Confirm it to pull the
                    entry, or clear it.
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-11"
                    disabled={busyIds.has(row.entryId) || clearingId !== null}
                    aria-label={`Clear the pull flag for ${dog.dogName}, ${row.className}`}
                    onClick={() => onClearFlag(row)}
                  >
                    {clearingId === row.entryId ? 'Clearing...' : 'Clear'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="min-h-11"
                    disabled={busyIds.has(row.entryId) || clearingId !== null}
                    aria-label={`Confirm the pull for ${dog.dogName}, ${row.className}`}
                    onClick={() => onSetStatus(row, 'pulled')}
                  >
                    Confirm Pull
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {shownRows.length === 0 && (
        <p className="mt-2 text-sm text-muted-foreground">No runs on this day.</p>
      )}
      {(hiddenCount > 0 || allDays) && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-1 min-h-11"
          aria-expanded={allDays}
          onClick={() => setAllDays(value => !value)}
        >
          {allDays ? 'Show this day only' : `View all days (+${hiddenCount})`}
        </Button>
      )}
      {error && (
        <p
          role="alert"
          className="mt-2 rounded-md border border-destructive/30 bg-destructive/5 px-2 py-1.5 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {pickerRow && (
        <StatusPickerDialog
          open
          onOpenChange={open => {
            if (!open) setPickerId(null);
          }}
          entry={{
            entryId: pickerRow.entryId,
            armband: dog.armband ?? '',
            dogName: dog.dogName,
            handlerName: `${personName} · ${deskClassLine(pickerRow)}`,
          }}
          currentStatus={pickerRow.checkInStatus}
          onStatusChange={(_, status) => onSetStatus(pickerRow, status)}
          isStaff
          allowedStatuses={DESK_CHECK_IN_STATUSES}
          labels={DESK_STATUS_LABELS}
        />
      )}
    </article>
  );
}
