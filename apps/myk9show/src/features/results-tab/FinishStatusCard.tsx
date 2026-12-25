import { CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import type { FinishListItem } from '@/features/show-closeout/finishList';
import { formatShortDay } from '@/features/show-closeout/submissionTimes';
import { getResultsStepHref } from '@/features/results-tab/resultsTabRoutes';
import { useGlobalSyncStatus } from '@/hooks/useGlobalSyncStatus';
import { cn } from '@/lib/utils';
import type { SyncableTrial } from '@/store/trial-store-types';

import { AfterShowPacketControl } from './AfterShowPacketControl';
import { itemCount } from './finishLayout';

/** Before the first dog is scored there is nothing to finish, and Finish says so. */
export function FinishNotStarted() {
  return (
    <div className="rounded-lg border bg-muted/40 px-4 py-3">
      <p className="font-semibold">Nothing to finish yet</p>
      <p className="text-sm text-muted-foreground">
        Judge initials, posting and results appear here once classes start.
      </p>
    </div>
  );
}

/**
 * Changes this device has not sent, so "closed" is not read as "everyone has it". Refused changes
 * will not send on their own, and an unread queue is not an empty one.
 */
function UnsentNote() {
  const { queueSize, queueKnown, refusedCount, isOnline } = useGlobalSyncStatus();
  const changes = (count: number) => `${count} ${count === 1 ? 'change' : 'changes'}`;
  const waiting = queueSize - refusedCount;
  const notes = !queueKnown
    ? ['Unsent changes on this device not checked.']
    : [
        refusedCount > 0
          ? `${changes(refusedCount)} on this device could not be sent and ${refusedCount === 1 ? 'needs' : 'need'} your attention.`
          : null,
        waiting > 0
          ? isOnline
            ? `${changes(waiting)} on this device not sent yet.`
            : `Closed on this device. ${changes(waiting)} will send when you are back online.`
          : null,
      ].filter(Boolean);
  if (notes.length === 0) return null;
  return (
    <p role="status" className="mt-1 text-sm font-medium">
      {notes.join(' ')}
    </p>
  );
}

/**
 * The closed show (MYK9-3591): when it closed, what is still open, and the way to the paperwork,
 * the submission records and Reopen (which stays on the close step). Green only when nothing is
 * left.
 */
export function FinishClosedCard({
  showId,
  closedAt,
  submissionLines,
  openCount,
  trials,
  onOpenAfterShow,
}: {
  showId: string;
  closedAt: string | null | undefined;
  /** Finished submission lines, with when each went. */
  submissionLines: readonly FinishListItem[];
  /** Lines still open or unchecked. */
  openCount: number;
  trials: readonly SyncableTrial[];
  onOpenAfterShow?: ((trialId: string) => void) | undefined;
}) {
  const closed = closedAt ? new Date(closedAt) : null;
  const when = closed
    ? `${formatShortDay(closed)} at ${closed.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
    : null;
  const facts = [
    when,
    ...submissionLines.map(line => [line.label, line.note].filter(Boolean).join(' · ')),
  ].filter(Boolean);
  return (
    <div
      data-testid="finish-closed"
      className={cn(
        'flex items-start gap-3 rounded-lg border px-4 py-3',
        openCount > 0 ? 'bg-card' : 'border-success/40 bg-success/10'
      )}
    >
      <CheckCircle2 className="h-6 w-6 flex-none text-success" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Show closed</p>
        {facts.length > 0 && <p className="text-sm text-muted-foreground">{facts.join(' · ')}</p>}
        <UnsentNote />
        {openCount > 0 && (
          <p className="mt-1 text-sm">
            {itemCount(openCount)} {openCount === 1 ? 'is' : 'are'} still open, listed below.
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-2">
          {onOpenAfterShow && <AfterShowPacketControl trials={trials} onOpen={onOpenAfterShow} />}
          <Button asChild variant="outline" className="min-h-11">
            <Link to={getResultsStepHref(showId, 'submit')}>Submission records</Link>
          </Button>
          <Button asChild variant="ghost" className="min-h-11">
            <Link to={getResultsStepHref(showId, 'close')}>Reopen show</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
