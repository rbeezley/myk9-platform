import { useState } from 'react';

import { InlineChoiceCard, type InlineChoice } from '@/components/common/InlineChoiceCard';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { ArmbandBadge } from '@/components/common/ArmbandBadge';

import type { SecretaryCockpitClassEntry } from './cockpitClassEntries';
import type { ClassCheckIn } from './useClassCheckIn';

const NAMES_SHOWN = 5;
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
}: {
  entries: readonly SecretaryCockpitClassEntry[];
  classId: string;
  checkInDeskHref?: string | undefined;
  checkIn: ClassCheckIn;
}) {
  const isOnline = useIsOnline();
  const [picking, setPicking] = useState(false);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  // Put away for the page's life, by class: coming back to the class does not ask again.
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [stored, setStored] = useState<Stored | null>(null);
  const [busy, setBusy] = useState(false);
  if (stored && stored.classId !== classId) setStored(null);

  const waiting = entries.filter(entry => entry.notCheckedIn && entry.deskEditable);
  const locked = entries.filter(entry => entry.notCheckedIn && !entry.deskEditable).length;
  const showQuestion = waiting.length > 0 && !dismissed.has(classId);
  const here = stored && stored.classId === classId ? stored : null;

  async function write(entryIds: readonly string[], noticeFor: (count: number) => string) {
    if (entryIds.length === 0 || busy) return;
    setBusy(true);
    const applied = await checkIn.setMany(entryIds, 'checked-in', noticeFor(entryIds.length));
    setBusy(false);
    setPicking(false);
    setTicked(new Set());
    setStored(applied.length > 0 ? { classId, entryIds: applied } : null);
  }

  async function undo() {
    if (!here || busy) return;
    // Only a dog still checked in and still changeable: one that has since gone in the ring or
    // been scored keeps its status.
    const stillOurs = entries
      .filter(
        entry =>
          here.entryIds.includes(entry.entryId) &&
          entry.checkInValue === 'checked-in' &&
          entry.deskEditable
      )
      .map(entry => entry.entryId);
    setBusy(true);
    await checkIn.setMany(
      stillOurs,
      'no-status',
      `Put ${dogs(stillOurs.length)} back to not checked in.`
    );
    setBusy(false);
    setStored(null);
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
        testId="class-check-in-choice"
        heading={heading}
        detail={detail}
        choices={choices}
        onDismiss={() => setDismissed(current => new Set(current).add(classId))}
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
