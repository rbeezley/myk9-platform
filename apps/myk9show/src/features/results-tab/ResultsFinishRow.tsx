import { useEffect, useId, useMemo, useRef, type ReactNode } from 'react';
import { Printer } from 'lucide-react';
import { useLocation } from 'react-router-dom';

import { calculateResultsRowsLeft } from '@/features/show-closeout/fromResultsRows';
import {
  deskPaymentTallyCount,
  useShowDeskPaymentTally,
} from '@/features/payments/deskPayments/useShowDeskPaymentTally';
import { useResultsSentCheck } from '@/features/show-closeout/useResultsSentCheck';
import { readHandlerClashes } from '@/features/show-closeout/handlerClash';
import { buildFinishList, type FinishListItem } from '@/features/show-closeout/finishList';
import type { CloseoutFlaggedPulls } from '@/features/show-closeout/useCloseoutFlaggedPulls';
import { FlaggedPullsOffDesk } from '@/features/show-closeout/FlaggedPullsOffDesk';
import type { PaymentDueRead } from '@/features/show-closeout/paymentDue';
import { FINISH_LIST_ANCHOR } from '@/features/show-map/cockpit/cockpitRoutes';
import type { SecretaryEntry } from '@/services/database/entries';
import { cn } from '@/lib/utils';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { useNow } from '@/hooks/useNow';
import { useTrialStore } from '@/store/trialStore';
import type { SyncableTrial } from '@/store/trial-store-types';
import { AfterShowPacketControl } from './AfterShowPacketControl';
import type { ResultsClassRow } from './buildResultsClassRows';
import { finishSubline, layoutFinishList, wrapUpNote } from './finishLayout';
import { FinishAdvice, FinishLine, FinishListGroup, FinishNextStep } from './FinishListLines';
import { readFinishStage } from './finishStage';
import { FinishClosedCard, FinishNotStarted } from './FinishStatusCard';
import { useClearToPostClassIds } from './useClearToPostClassIds';
import { useFinishIncidents } from './useFinishIncidents';
import { useHoldUnsendableResults } from './useHoldUnsendableResults';

interface ResultsFinishRowProps {
  showId: string;
  trials: readonly SyncableTrial[];
  /** Every class in the show, so the list counts what the Results tab itself counts. */
  rows: readonly ResultsClassRow[];
  /** The show's entries, for dogs that share a handler in a class (MYK9-2031). */
  entries: readonly SecretaryEntry[];
  /** False while the entries read is stale (a refresh failed): the line then says nothing. */
  entriesTrusted: boolean;
  /**
   * Unconfirmed pull flags, from `useCloseoutFlaggedPulls` over the tab's own entries read: the
   * same hook the close step derives its flags from, so the two cannot count them differently
   * (MYK9-2180).
   */
  flaggedPulls: CloseoutFlaggedPulls;
  /** Entry forms with payment due, from the same entries read (MYK9-2552). Absent: not listed. */
  paymentDue?: PaymentDueRead;
  /** False = the entries read failed or is stale: the refund line reads unknown (MYK9-2427). */
  entriesReadable?: boolean;
  /** The close step has completed the show (MYK9-3591). */
  closed?: boolean;
  /** A show that is not published cannot be closed yet. */
  unpublished?: boolean;
  /** The show's status is not read. */
  statusUnknown?: boolean;
  /** When it did, from the show's close record; absent for a show closed before it was kept. */
  closedAt?: string | null | undefined;
  /** Opens the after-show packet for a trial (MYK9-1924 phase 2a); absent = no packet button. */
  onOpenAfterShow?: (trialId: string) => void;
  /**
   * The judge-day rows (MYK9-2693 D10); present = the show has them. They render once, as the
   * right-hand column on wide screens (MYK9-3249, the `#judge-days` anchor); every registry's
   * initials step links to that block.
   */
  /** A secondary action beside the "Finish the show" heading, such as Show Stats (MYK9-3249). */
  headerAction?: ReactNode;
  /** "Email judges their scores" (MYK9-3702), above Wrap up. */
  judgeRecords?: ReactNode;
  judgeDays?:
    | {
        /** Each class's judge-day key, so a step counts judge-days over the classes it lists. */
        dayKeyByClassId: ReadonlyMap<string, string>;
        rows: ReactNode;
      }
    | undefined;
}

/**
 * "Finish the show" (MYK9-1945): everything left after the last class, in order, each line a link
 * to the place that does it. A line with nothing left shows a tick. The lines are
 * `calculateWhatIsLeft`'s (the same function the filter counts, Show Desk and the close step
 * read); a line that opens the class list filters it to exactly the classes the line counted.
 */
export function ResultsFinishRow({
  showId,
  trials,
  rows,
  entries,
  entriesTrusted,
  flaggedPulls,
  paymentDue,
  entriesReadable,
  onOpenAfterShow,
  headerAction,
  judgeDays,
  judgeRecords,
  closed = false,
  unpublished = false,
  statusUnknown = false,
  closedAt,
}: ResultsFinishRowProps) {
  // Until the schedule is confirmed the rows may be partial: not loaded reads as "checking".
  const scheduleReady = useTrialStore(
    state => state.trialsHasConfirmedSnapshot && state.trialClassesHasConfirmedSnapshot
  );
  const sent = useResultsSentCheck(showId, scheduleReady ? rows : null);
  const clearToPost = useClearToPostClassIds(rows);
  const incidents = useFinishIncidents(showId);
  // MYK9-2480: cash and check saved on this device and not confirmed; not read yet: no line.
  const deskTally = useShowDeskPaymentTally(showId);
  const deskPayments =
    deskTally.status === 'loading' ? undefined : deskPaymentTallyCount(deskTally);
  const now = useNow(60_000);
  const stage = readFinishStage({
    closed,
    unpublished,
    statusUnknown,
    rows,
    trials,
    entriesReadable: scheduleReady && entriesReadable !== false,
    now: new Date(now),
  });
  const items = useMemo(
    () =>
      buildFinishList(
        showId,
        calculateResultsRowsLeft(rows, trials, {
          ...sent,
          submissions: sent.submissionsStale ? null : sent.submissions,
          handlerClashes: entriesTrusted ? readHandlerClashes(entries) : undefined,
          flaggedPulls,
          paymentDue,
          deskPayments,
          entries,
          incidents: incidents.summary,
          // The entries read's own state (not the tab's other reads): a stale snapshot cannot say
          // a refund was decided or that none is waiting, so the line reads unknown.
          entriesReadable,
          clearToPost,
        }),
        {
          judgeDayKeys: judgeDays?.dayKeyByClassId,
          judgingAhead: stage.judgingAhead,
          printUnread: rows.some(row => row.paperworkAvailable === false),
          recordableClassIds: new Set(rows.filter(row => row.signOffRecordable).map(row => row.id)),
          incidentsRead: incidents.status,
          submissions: sent.submissionsStale ? null : sent.submissions,
        }
      ),
    [
      deskPayments,
      entries,
      entriesTrusted,
      flaggedPulls,
      paymentDue,
      entriesReadable,
      clearToPost,
      incidents.summary,
      incidents.status,
      stage.judgingAhead,
      rows,
      sent,
      showId,
      trials,
      judgeDays?.dayKeyByClassId,
    ]
  );
  // MYK9-3249: the first line that can be acted on is the next step, promoted above both columns and shown once.
  // The judge-day column answers the initials line itself, so that line is not listed again.
  const online = useIsOnline();
  const layoutOptions = {
    judgeDaysShown: judgeDays !== undefined,
    stage,
    // `entriesTrusted` is false after any of the tab's refreshes failed.
    stale: !online || !entriesTrusted || !scheduleReady,
  };
  const listed = useHoldUnsendableResults(
    showId,
    items,
    layoutFinishList(items, layoutOptions).next
  );
  const layout = layoutFinishList(listed, layoutOptions);
  const { next, work, advice, wrapUp } = layout;
  const packet = onOpenAfterShow && trials.length > 0 && !closed;
  const ref = useRef<HTMLElement>(null);
  const headingId = useId();
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === `#${FINISH_LIST_ANCHOR}`) ref.current?.scrollIntoView?.({ block: 'start' });
  }, [hash]);
  const flaggedList = (item: FinishListItem) =>
    item.key === 'flagged-pulls' ? <FlaggedPullsOffDesk flags={flaggedPulls} /> : null;
  // One reading order for narrow screens: next step, judge initials, the work, wrap up. On wide
  // screens the judge initials take the right column beside the other two.
  const twoColumns = judgeDays !== undefined;
  return (
    <section id={FINISH_LIST_ANCHOR} ref={ref} aria-labelledby={headingId} className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 id={headingId} className="text-lg font-semibold sm:text-xl">
            Finish the show
          </h2>
          <p className="text-sm text-muted-foreground">{finishSubline(layout, stage)}</p>
        </div>
        {headerAction}
      </div>
      {closed && (
        <FinishClosedCard
          showId={showId}
          closedAt={closedAt}
          submissionLines={listed.filter(item => item.isSubmission && item.state === 'done')}
          openCount={layout.openCount}
          unknownCount={layout.unknownCount}
          trials={trials}
          onOpenAfterShow={onOpenAfterShow}
        />
      )}
      {stage.before && <FinishNotStarted />}
      {next && <FinishNextStep item={next} inline={flaggedList(next)} />}
      <div
        className={cn(
          'grid gap-x-8 gap-y-5',
          twoColumns && 'lg:grid-cols-2 lg:grid-rows-[auto_1fr]'
        )}
      >
        {judgeDays && (
          <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            {judgeDays.rows}
          </div>
        )}
        {(work.items.length > 0 || advice.length > 0) && (
          <FinishListGroup title={work.title} className="min-w-0 lg:col-start-1 lg:row-start-1">
            <ul className="divide-y">
              {work.items.map(item => (
                <li key={item.key} data-state={item.state}>
                  <FinishLine item={item} />
                  {flaggedList(item)}
                </li>
              ))}
            </ul>
            {advice.map(item => (
              <FinishAdvice key={item.key} item={item} />
            ))}
          </FinishListGroup>
        )}
        <div className="min-w-0 space-y-5 empty:hidden lg:col-start-1 lg:row-start-2">
          {judgeRecords}
          {(wrapUp.length > 0 || packet) && (
            <FinishListGroup title="Wrap up" className="min-w-0">
              <ul className="divide-y">
                {wrapUp.map(item => (
                  <li key={item.key} data-state={item.state}>
                    <FinishLine
                      // Before the show there is nothing to send yet: the row only dates it.
                      item={stage.before && item.isSubmission ? { ...item, href: null } : item}
                      note={wrapUpNote(item, listed, layout, stage)}
                    />
                  </li>
                ))}
                {packet && (
                  <li className="flex min-h-11 flex-wrap items-center gap-3 py-2 text-sm">
                    <Printer
                      className="h-5 w-5 flex-none text-muted-foreground"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 font-medium">After-show packet</span>
                    <AfterShowPacketControl trials={trials} onOpen={onOpenAfterShow} inRow />
                  </li>
                )}
              </ul>
            </FinishListGroup>
          )}
        </div>
      </div>
    </section>
  );
}
