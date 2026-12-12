import { useState } from 'react';

import { InlineChoiceCard, type InlineChoice } from '@/components/common/InlineChoiceCard';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { ArmbandBadge } from '@/components/common/ArmbandBadge';

import type { SecretaryCockpitClassEntry } from './cockpitClassEntries';
import { readStoredCheckInFacts, type StoredCheckInFacts } from '@/services/show-day/checkInStatus';
import { deskStatusEditableFor } from '@/components/entries/management/checkInDesk/deskEditable';
import { mapEntryStatus } from '@/services/entryDisplay/entryStatusUiAdapter';
import { mapClassEntryStatus } from '@/utils/entryManagementUtils';

import { useCheckInDismissalStore } from './checkInDismissalStore';
import { waitingForCheckIn } from './CheckInFoldButton';
import type { ClassCheckIn } from './useClassCheckIn';

const NAMES_SHOWN = 5;

/**
 * Whether Undo may put this dog back: it is still checked in, and the Check-in desk would still let
 * its status change. A score does not touch the check-in status, so a dog scored since is kept.
 */
function canUndoCheckIn(stored: StoredCheckInFacts | null): boolean {
  if (!stored || stored.checkInStatus !== 'checked-in') return false;
  return deskStatusEditableFor({
    entryStatus: mapEntryStatus(stored.entryStatus),
    classStatus: mapClassEntryStatus(stored.entryStatus),
    checkInStatus: stored.checkInStatus,
    isScored: stored.isScored,
  });
}
const LIST_SCROLLS_AT = 'max-h-80 overflow-y-auto';

function dogs(count: number): string {
  return `${count} ${count === 1 ? 'dog' : 'dogs'}`;
}

function namesLine(waiting: readonly SecretaryCockpitClassEntry[]): string {
  const names = waiting.slice(0, NAMES_SHOWN).map(entry => entry.dogName);
  const more = waiting.length - names.length;
  return more > 0 ? `${names.join(', ')} and ${more} more.` : `${names.join(', ')}.`;
}

/**
 * What the last write stored, kept with the class it was for: Undo is offered until the secretary
 * moves to another class or writes again from this card (MYK9-2829).
 */
interface Stored {
  classId: string;
  entryIds: readonly string[];
}

/**
 * The Needs attention question for a class that has not started: dogs are not checked in. It
 * answers it in place with the Check-in desk's own write (`useClassCheckIn`), where the Check-in
 * cell and the desk already write the same status. Nothing here decides who may be changed:
 * `deskEditable` did, in `cockpitClassEntries`.
 */
export function ClassCheckInChoice({
  entries,
  classId,
  checkInDeskHref,
  checkIn,
  folded = false,
}: {
  entries: readonly SecretaryCockpitClassEntry[];
  classId: string;
  checkInDeskHref?: string | undefined;
  checkIn: ClassCheckIn;
  /** Asked from the class header's button instead; a result or failure still shows here. */
  folded?: boolean;
}) {
  const dismissed = useCheckInDismissalStore(state => state.dismissed);
  const dismiss = useCheckInDismissalStore(state => state.dismiss);
  const isOnline = useIsOnline();
  const [picking, setPicking] = useState(false);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [stored, setStored] = useState<Stored | null>(null);
  const [busy, setBusy] = useState(false);
  // The panel is reused across classes: what is open or undoable belongs to one class.
  const [openFor, setOpenFor] = useState(classId);
  if (openFor !== classId) {
    setOpenFor(classId);
    setPicking(false);
    setTicked(new Set());
  }
  if (stored && stored.classId !== classId) setStored(null);

  const waiting = waitingForCheckIn(entries);
  const locked = entries.filter(entry => entry.notCheckedIn && !entry.deskEditable).length;
  const showQuestion = waiting.length > 0 && !dismissed.has(classId) && !folded;
  const here = stored && stored.classId === classId ? stored : null;

  async function write(entryIds: readonly string[], noticeFor: (count: number) => string) {
    // A dog whose own status write is still in flight is left to it, not written over.
    const ids = entryIds.filter(id => !checkIn.isBusy(id));
    if (ids.length === 0 || busy) return;
    setBusy(true);
    const applied = await checkIn.setMany(ids, 'checked-in', noticeFor(ids.length));
    setBusy(false);
    setPicking(false);
    setTicked(new Set());
    setStored(applied.length > 0 ? { classId, entryIds: applied } : null);
  }

  async function undo() {
    if (!here || busy) return;
    setBusy(true);
    // What each dog holds in the replica right now, not what the screen last showed: the entries
    // re-read lags the write, and another steward may have set a newer status. Only a dog still
    // checked in goes back. A dog that cannot be read stays offered, so Undo can be tried again.
    const reads = await Promise.allSettled(here.entryIds.map(id => readStoredCheckInFacts(id)));
    const undoable: string[] = [];
    const unread: string[] = [];
    here.entryIds.forEach((id, index) => {
      const read = reads[index]!;
      if (read.status === 'rejected') unread.push(id);
      else if (canUndoCheckIn(read.value) && !checkIn.isBusy(id)) undoable.push(id);
    });
    if (undoable.length === 0) {
      setBusy(false);
      setStored(unread.length > 0 ? { classId, entryIds: unread } : null);
      return;
    }
    const putBack = await checkIn.setMany(
      undoable,
      'no-status',
      `Put ${dogs(undoable.length)} back to not checked in.`
    );
    setBusy(false);
    // What did not go back stays offered, so a failure can be tried again.
    const left = [...unread, ...undoable.filter(id => !putBack.includes(id))];
    setStored(left.length > 0 ? { classId, entryIds: left } : null);
  }

  const result = here && (
    <div
      className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm"
      data-testid="class-check-in-result"
    >
      <span className="min-w-0 flex-1">
        <span className="font-semibold">{dogs(here.entryIds.length)} checked in.</span>{' '}
        {!isOnline && (
          <span className="text-muted-foreground">
            Saved on this device. It sends itself when you&rsquo;re back online.
          </span>
        )}
      </span>
      <Button
        type="button"
        variant="outline"
        className="min-h-11 px-4"
        onClick={undo}
        disabled={busy}
      >
        Undo
      </Button>
    </div>
  );
  const failure = checkIn.bulkError && (
    <p
      role="alert"
      className="mb-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
    >
      {checkIn.bulkError}
    </p>
  );
  if (!showQuestion) {
    return (
      <>
        {failure}
        {result}
      </>
    );
  }

  const choices: InlineChoice[] = [
    { id: 'pick', label: "Pick who's here", onSelect: () => setPicking(true), disabled: busy },
    {
      id: 'all',
      label: waiting.length === 1 ? 'Check in this dog' : `All ${waiting.length} are here`,
      onSelect: () =>
        void write(
          waiting.map(entry => entry.entryId),
          count => `Checked in ${dogs(count)}.`
        ),
      disabled: busy,
    },
    ...(checkInDeskHref
      ? [{ id: 'desk', label: 'Open Check-in desk', href: checkInDeskHref }]
      : []),
  ];
  const heading =
    waiting.length === 1 ? "1 dog isn't checked in" : `${waiting.length} dogs aren't checked in`;
  const detail = [namesLine(waiting), locked > 0 ? `${locked} can't be changed here.` : null]
    .filter(Boolean)
    .join(' ');
  const tickedIds = waiting.filter(entry => ticked.has(entry.entryId)).map(entry => entry.entryId);
  const toggle = (id: string) =>
    setTicked(current => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <>
      {failure}
      {result}
      <InlineChoiceCard
        quiet
        testId="class-check-in-choice"
        heading={heading}
        detail={detail}
        choices={choices}
        onDismiss={() => dismiss(classId)}
      >
        {picking && (
          <div className="space-y-2" data-testid="class-check-in-pick">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Tick the dogs that are here</p>
              <Button
                type="button"
                variant="link"
                className="min-h-11"
                onClick={() => setTicked(new Set(waiting.map(entry => entry.entryId)))}
              >
                Tick all {waiting.length}
              </Button>
            </div>
            <ul className={LIST_SCROLLS_AT}>
              {waiting.map(entry => (
                <li key={entry.entryId} className="border-t first:border-t-0">
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1">
                    <Checkbox
                      checked={ticked.has(entry.entryId)}
                      onCheckedChange={() => toggle(entry.entryId)}
                      aria-label={entry.dogName}
                      className="h-5 w-5"
                    />
                    <ArmbandBadge armband={entry.armband} className="h-7 min-w-7 text-xs" />
                    <span className="font-medium">{entry.dogName}</span>
                    {entry.handler && (
                      <span className="text-sm text-muted-foreground">{entry.handler}</span>
                    )}
                  </label>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                className="min-h-11 px-4"
                disabled={tickedIds.length === 0 || busy}
                onClick={() => void write(tickedIds, count => `Checked in ${dogs(count)}.`)}
              >
                {tickedIds.length === 0 ? 'Check in' : `Check in ${dogs(tickedIds.length)}`}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 px-4"
                onClick={() => setPicking(false)}
              >
                Back
              </Button>
            </div>
          </div>
        )}
      </InlineChoiceCard>
    </>
  );
}
