/**
 * One dog-in-one-class row of "Your dogs today" (MYK9-1046).
 */
import { AlertTriangle, CheckCircle2, ChevronRight, Clock3, Info, MapPin } from 'lucide-react';
import { ArmbandBadge } from '@/components/common/ArmbandBadge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ResultsPublicPrompt } from '@/components/preferences/ResultsPublicPrompt';
import { ResultBadge } from '@/components/common/ResultBadge';
import { getStatusDescriptor, StatusBadge } from '@/components/status';
import { checkInStateLabel } from '@myk9/ui';
import { formatRunQueueState, runQueueStateNote } from '@myk9/ringside/run-queue';
import {
  deriveAtShowNextAction,
  deriveAtShowQueueLine,
  type AtShowEntryDetail,
} from './myAtShowEntryDetails.helpers';
import type { QueuePlace } from '@/hooks/queries/useMyEntryQueuePlaces';
import { Link } from 'react-router-dom';
import {
  formatDogsAhead,
  formatPlaceUpdatedAt,
  formatRingConflictNotice,
} from './myEntriesTodayCopy';

// The shared check-in state word (MYK9-2093), the one My Shows and Ringside show; a state
// without one (completed) falls back to the staff-grade label. The dialog's first-person
// choices ("I am here") are buttons, not state names, and are not used here.
function getExhibitorStatusLabel(detail: AtShowEntryDetail): string {
  return (
    checkInStateLabel(detail.checkInStatus) ??
    getStatusDescriptor('entry', detail.checkInStatus).label
  );
}

export function MyEntryRow({
  showId,
  showResultsPrompt = false,
  detail,
  place,
  placeUpdatedAt,
  conflictLabel,
  onOpenClass,
  onCheckIn,
  checkInPending,
}: {
  showId: string;
  /** This row is the list's one place to ask the results-public question (MYK9-1944). */
  showResultsPrompt?: boolean | undefined;
  detail: AtShowEntryDetail;
  /** The server-counted place in line, when known (`useMyEntryQueuePlaces`). */
  place: QueuePlace | undefined;
  /** When that place was counted (null = unconfirmed, so no number is shown). */
  placeUpdatedAt: number | null;
  /** Ring-conflict label for this entry (`useMyRingConflicts`), when it has one. */
  conflictLabel: string | undefined;
  onOpenClass: (classId: string) => void;
  onCheckIn: (detail: AtShowEntryDetail) => void;
  checkInPending: boolean;
}) {
  const action = deriveAtShowNextAction(detail);
  // A place with no confirmed timestamp is a number with no freshness: show none.
  const queueLine = deriveAtShowQueueLine(detail, placeUpdatedAt === null ? undefined : place);
  const paperNote = queueLine?.kind === 'pending' ? null : runQueueStateNote(queueLine);
  // MYK9-3068: a finished run shrinks to dog, class and result so upcoming runs stay prominent.
  const compact = detail.isScored || detail.isSettled === true;

  return (
    <li
      className={cn(
        'flex min-h-12 flex-col gap-3 rounded-xl border bg-card px-4 py-3 shadow-sm',
        compact && 'gap-1 bg-muted/40 py-2 shadow-none'
      )}
      data-testid={`at-show-my-entry-${detail.entryId}`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-lg font-bold">{detail.dogName}</span>
            {detail.armband && (
              <ArmbandBadge
                armband={detail.armband}
                srLabel
                className="h-6 min-w-6 shrink-0 rounded-md text-xs"
              />
            )}
          </div>
          {detail.isCancelled && !detail.isScored ? (
            // MYK9-1847: the class badge the class list uses, in place of a check-in state that can
            // no longer change.
            <StatusBadge family="class" status="cancelled" className="shrink-0 text-xs" />
          ) : (
            <StatusBadge
              family="entry"
              status={detail.checkInStatus}
              label={getExhibitorStatusLabel(detail)}
              className="shrink-0 text-xs"
            />
          )}
        </div>
        {/* MYK9-3036: the class and the place in line lead the card, so the class name is its
            own line and wraps instead of being cut off behind the trial and date. */}
        <div
          className="mt-1 break-words text-xl font-extrabold leading-tight"
          data-testid="at-show-class-name"
        >
          {detail.className ?? 'Running order not posted yet'}
        </div>
        {detail.trialLabel && (
          <div className="mt-0.5 text-sm text-muted-foreground">{detail.trialLabel}</div>
        )}
        {!compact && !detail.isCancelled && detail.ringLabel && (
          <div className="mt-0.5 flex items-center gap-1 text-xs font-medium text-muted-foreground">
            <MapPin className="h-3.5 w-3.5" aria-hidden />
            {detail.ringLabel}
          </div>
        )}
        {!compact && detail.expectedStartLabel && (
          <div className="mt-0.5 flex items-center gap-1 text-xs font-medium text-muted-foreground">
            <Clock3 className="h-3.5 w-3.5" aria-hidden />
            {detail.isRevisedStart ? 'Expected' : 'Scheduled'} {detail.expectedStartLabel}
          </div>
        )}
        {queueLine && (
          <div className="mt-3" data-testid="at-show-my-entry-place">
            {queueLine.kind === 'waiting' ? (
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 rounded-lg bg-muted px-3.5 py-2.5">
                <span className="whitespace-nowrap text-2xl font-extrabold leading-tight tabular-nums">
                  {formatDogsAhead(queueLine.place)}
                </span>
                {placeUpdatedAt !== null && (
                  <span className="text-xs font-normal text-muted-foreground">
                    {formatPlaceUpdatedAt(placeUpdatedAt, detail.trialTimezone)}
                  </span>
                )}
              </div>
            ) : (
              <div className="text-base font-semibold">
                {queueLine.kind === 'pending'
                  ? 'Position pending: running order not posted yet'
                  : formatRunQueueState(queueLine)}
              </div>
            )}
            {paperNote && (
              <div className="mt-1 text-sm font-normal text-muted-foreground">{paperNote}</div>
            )}
          </div>
        )}
        {conflictLabel && (
          <div
            className="mt-1 flex items-start gap-1 text-sm text-warning"
            data-testid="at-show-my-entry-conflict"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>{formatRingConflictNotice(conflictLabel)}</span>
          </div>
        )}
        {detail.resultStatus && (
          <div
            className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm"
            role="group"
            aria-label="Result"
          >
            {detail.resultLine ? (
              <span className="font-medium tabular-nums" data-testid="own-result-line">
                {detail.resultLine}
              </span>
            ) : (
              <ResultBadge resultStatus={detail.resultStatus} />
            )}
            {detail.resultStatus === 'qualified' &&
              detail.resultFaults != null &&
              detail.resultFaults > 0 && (
                <span className="font-semibold text-warning">
                  {detail.resultFaults === 1 ? '1 fault' : `${detail.resultFaults} faults`}
                </span>
              )}
            {detail.isPreliminary && <span className="text-muted-foreground">preliminary</span>}
          </div>
        )}
        {showResultsPrompt && detail.releasedPlacement != null && detail.className && (
          <ResultsPublicPrompt
            showId={showId}
            dogName={detail.dogName}
            className={detail.className}
            placement={detail.releasedPlacement}
            handlerId={detail.handlerId}
            ownerId={detail.dogOwnerId}
            coOwnerId={detail.dogCoOwnerId}
            isReleased
            isPreliminary={detail.isPreliminary}
          />
        )}
        {detail.isResultWithheld && (
          <div
            className="mt-1 text-sm text-muted-foreground"
            data-testid="at-show-my-entry-withheld"
          >
            Results not posted yet
          </div>
        )}
        {action.kind === 'self-checkin-disabled' && (
          <div className="mt-1 flex items-start gap-1 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            Self check-in is off for this class. Please check in at the secretary table.
          </div>
        )}
        {action.kind === 'self-checkin-unknown' && (
          <div className="mt-1 flex items-start gap-1 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            Check-in isn't available right now. Ask at the show desk.
          </div>
        )}
      </div>

      {action.kind === 'check-in' && (
        <Button
          type="button"
          size="sm"
          className="min-h-12 w-full gap-1.5"
          disabled={checkInPending}
          aria-label={`Check in ${detail.dogName}${detail.className ? `, ${detail.className}` : ''}`}
          onClick={() => onCheckIn(detail)}
        >
          <CheckCircle2 className="h-4 w-4" aria-hidden />
          Check in
        </Button>
      )}
      {action.kind === 'wait-running-order' && (
        <span className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground">
          <Clock3 className="h-4 w-4" aria-hidden />
          Not posted yet
        </span>
      )}
      {(action.kind === 'view-class' || action.kind === 'scored') && detail.classId && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-12 w-full gap-1"
          aria-label={`View class${detail.className ? ` ${detail.className}` : ''} for ${detail.dogName}`}
          onClick={() => detail.classId && onOpenClass(detail.classId)}
        >
          View class
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Button>
      )}
      {queueLine?.kind === 'waiting' && (
        // MYK9-3025: a link only. Whether and when an alert is sent depends on the
        // account's switch, threshold and delivery channels, which this row does not read.
        <Link
          className="-mt-1 self-center text-sm text-muted-foreground underline"
          to="/account?section=notifications"
        >
          Alert settings
        </Link>
      )}
    </li>
  );
}
