import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { getEntryListHref } from '@/components/entries/management/entryManagementViews';
import type { EntriesRefresh } from '@/components/entries/management/checkInDesk/entriesRefresh';

import { dayOfDogLabel } from '../dayOfMessages';
import type { HeldClassEntry } from './cockpitClassEntries';
import { useMarkEntryAbsent } from './useMarkEntryAbsent';

/**
 * INTENT (MYK9-3732): a dog held for a registration number is off the run list, so the class panel
 * names it. It still owes a result: until the number is added or the dog is marked absent, the
 * server cannot complete the class or place the others.
 */
export function HeldEntriesNotice({
  showId,
  classId,
  className,
  held,
  allHeld,
  canManageShow,
  onRefreshEntries,
}: {
  showId: string;
  classId: string;
  className: string;
  held: readonly HeldClassEntry[];
  /** No other entry is on the run list. */
  allHeld: boolean;
  canManageShow: boolean;
  onRefreshEntries?: EntriesRefresh | undefined;
}) {
  const markAbsent = useMarkEntryAbsent({ classId, className, onRefreshEntries });
  const waiting = held.filter(entry => entry.holdsClassOpen);
  const waitingCount = waiting.length;
  const absent = held.filter(entry => entry.markedAbsent);
  if (waitingCount === 0 && absent.length === 0) return null;

  const one = waitingCount === 1;
  const canAbsent = canManageShow && waiting.some(entry => !entry.awaitingApproval);
  const message = allHeld
    ? one
      ? 'The 1 entry is waiting for a registration number.'
      : `All ${waitingCount} entries are waiting for a registration number.`
    : `${waitingCount} ${one ? 'entry is' : 'entries are'} waiting for a registration number. ` +
      `The class cannot finish until you add ${one ? 'it' : 'them'}` +
      `${canAbsent ? ' or mark the dog absent' : ''}.`;

  return (
    <div
      className="mb-2 rounded-lg border border-dashed px-4 py-3 text-sm"
      data-testid={allHeld ? 'class-entries-empty' : 'class-entries-held'}
    >
      {waitingCount > 0 && (
        <p>
          {message}{' '}
          <Link
            to={getEntryListHref(showId, 'registration-needed')}
            className="inline-flex min-h-11 items-center font-medium underline"
          >
            {one ? 'Add the number' : 'Add the numbers'}
          </Link>
        </p>
      )}
      <ul>
        {waiting.map(entry => (
          <li key={entry.entryId} className="flex items-center justify-between gap-3">
            <span className="min-w-0 font-medium">{dayOfDogLabel(entry)}</span>
            {canManageShow && !entry.awaitingApproval && (
              <Button
                type="button"
                variant="outline"
                size="touch"
                aria-label={`Mark ${dayOfDogLabel(entry)} absent`}
                onClick={() => markAbsent.request(entry)}
              >
                Mark absent
              </Button>
            )}
          </li>
        ))}
        {absent.map(entry => (
          <li key={entry.entryId} className="text-muted-foreground">
            {dayOfDogLabel(entry)} was marked absent without a registration number.
          </li>
        ))}
      </ul>
    </div>
  );
}
