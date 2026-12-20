import { useEffect, useId, useMemo, useRef, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';

import { calculateResultsRowsLeft } from '@/features/show-closeout/fromResultsRows';
import { useResultsSentCheck } from '@/features/show-closeout/useResultsSentCheck';
import { readHandlerClashes } from '@/features/show-closeout/handlerClash';
import { buildFinishList, type FinishListItem } from '@/features/show-closeout/finishList';
import type { CloseoutFlaggedPulls } from '@/features/show-closeout/useCloseoutFlaggedPulls';
import { FlaggedPullsOffDesk } from '@/features/show-closeout/FlaggedPullsOffDesk';
import type { PaymentDueRead } from '@/features/show-closeout/paymentDue';
import { FINISH_LIST_ANCHOR } from '@/features/show-map/cockpit/cockpitRoutes';
import type { SecretaryEntry } from '@/services/database/entries';
import { cn } from '@/lib/utils';
import { useTrialStore } from '@/store/trialStore';
import type { SyncableTrial } from '@/store/trial-store-types';
import { AfterShowPacketControl } from './AfterShowPacketControl';
import type { ResultsClassRow } from './buildResultsClassRows';
import { layoutFinishList } from './finishLayout';
import { FinishListGroup, FinishNextStep } from './FinishListLines';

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
  /** Opens the after-show packet for a trial (MYK9-1924 phase 2a); absent = no packet button. */
  onOpenAfterShow?: (trialId: string) => void;
  /**
   * The judge-day rows (MYK9-2693 D10); present = the show has them. They render once, as the
   * right-hand column on wide screens (MYK9-3249, the `#judge-days` anchor); every registry's
   * initials step links to that block.
   */
  /** A secondary action beside the "Finish the show" heading, such as Show Stats (MYK9-3249). */
  headerAction?: ReactNode;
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
}: ResultsFinishRowProps) {
  // Until the schedule is confirmed the rows may be partial: not loaded reads as "checking".
  const scheduleReady = useTrialStore(
    state => state.trialsHasConfirmedSnapshot && state.trialClassesHasConfirmedSnapshot
  );
  const sent = useResultsSentCheck(showId, scheduleReady ? rows : null);
  const items = useMemo(
    () =>
      buildFinishList(
        showId,
        calculateResultsRowsLeft(rows, trials, {
          ...sent,
          handlerClashes: entriesTrusted ? readHandlerClashes(entries) : undefined,
          flaggedPulls,
          paymentDue,
          entries,
          // The entries read's own state (not the tab's other reads): a stale snapshot cannot say
          // a refund was decided or that none is waiting, so the line reads unknown.
          entriesReadable,
        }),
        { judgeDayKeys: judgeDays?.dayKeyByClassId }
      ),
    [
      entries,
      entriesTrusted,
      flaggedPulls,
      paymentDue,
      entriesReadable,
      rows,
      sent,
      showId,
      trials,
      judgeDays?.dayKeyByClassId,
    ]
  );
  // MYK9-3249: the first open line is the next step, promoted above both columns and shown once.
  // The judge-day column answers the initials line itself, so that line is not listed again.
  const layout = layoutFinishList(items, { judgeDaysShown: judgeDays !== undefined });
  const { next } = layout;
  const ref = useRef<HTMLElement>(null);
  const headingId = useId();
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === `#${FINISH_LIST_ANCHOR}`) ref.current?.scrollIntoView?.({ block: 'start' });
  }, [hash]);
  const flaggedList = (item: FinishListItem) =>
    item.key === 'flagged-pulls' ? <FlaggedPullsOffDesk flags={flaggedPulls} /> : null;
  // One reading order for narrow screens: next step, judge initials, review, wrap up, packet. On
  // wide screens the judge initials take the right column beside the other three.
  const twoColumns = judgeDays !== undefined;
  return (
    <section id={FINISH_LIST_ANCHOR} ref={ref} aria-labelledby={headingId} className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id={headingId} className="flex-1 text-lg font-semibold sm:text-xl">
          Finish the show
        </h2>
        {headerAction}
      </div>
      {next && <FinishNextStep item={next} inline={flaggedList(next)} />}
      <div
        className={cn(
          'grid gap-x-8 gap-y-5',
          twoColumns && 'lg:grid-cols-2 lg:grid-rows-[auto_auto_1fr]'
        )}
      >
        {judgeDays && (
          <div className="min-w-0 lg:col-start-2 lg:row-span-3 lg:row-start-1">
            {judgeDays.rows}
          </div>
        )}
        <FinishListGroup
          title="Review before closing"
          items={layout.review}
          renderAfter={flaggedList}
          className="min-w-0 lg:col-start-1 lg:row-start-1"
        />
        <FinishListGroup
          title="Wrap up"
          items={layout.wrapUp}
          className="min-w-0 lg:col-start-1 lg:row-start-2"
        />
        {onOpenAfterShow && trials.length > 0 && (
          <section
            aria-label="After-show packet"
            className="min-w-0 space-y-2 lg:col-start-1 lg:row-start-3"
          >
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              After-show packet
            </h3>
            <AfterShowPacketControl trials={trials} onOpen={onOpenAfterShow} />
          </section>
        )}
      </div>
    </section>
  );
}
