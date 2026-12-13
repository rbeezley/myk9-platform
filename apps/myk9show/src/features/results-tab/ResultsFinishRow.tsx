import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { ArrowRight, Circle, CheckCircle2, Info, Minus, Printer } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';

import { calculateResultsRowsLeft } from '@/features/show-closeout/fromResultsRows';
import { useResultsSentCheck } from '@/features/show-closeout/useResultsSentCheck';
import { readHandlerClashes } from '@/features/show-closeout/handlerClash';
import { buildFinishList } from '@/features/show-closeout/finishList';
import type { CloseoutFlaggedPulls } from '@/features/show-closeout/useCloseoutFlaggedPulls';
import { FlaggedPullsOffDesk } from '@/features/show-closeout/FlaggedPullsOffDesk';
import type { PaymentDueRead } from '@/features/show-closeout/paymentDue';
import { FINISH_LIST_ANCHOR } from '@/features/show-map/cockpit/cockpitRoutes';
import type { SecretaryEntry } from '@/services/database/entries';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useTrialStore } from '@/store/trialStore';
import type { SyncableTrial } from '@/store/trial-store-types';
import { trialLabelOf, type ResultsClassRow } from './buildResultsClassRows';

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
   * The judge-day rows (MYK9-2693 D10); present = the show has them. They render once, under the
   * first initials step (the `#judge-days` anchor); other registries' steps link to that block.
   */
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
  const firstJudgeStep = items.find(candidate => candidate.isJudgeSignOff);
  // MYK9-2961: one row is the next thing to do, even when its action is inline (off-desk pull flags have no link). Its arrow, when it has one, is the one terracotta action; the other
  // open rows keep a grey arrow, so the eye lands on a single place (the Show Desk pattern).
  const nextItem = items.find(candidate => candidate.state === 'open');
  const ref = useRef<HTMLElement>(null);
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === `#${FINISH_LIST_ANCHOR}`) ref.current?.scrollIntoView?.({ block: 'start' });
  }, [hash]);
  return (
    <section
      id={FINISH_LIST_ANCHOR}
      ref={ref}
      aria-label="Finish the show"
      className="space-y-2 rounded-lg border bg-card p-3"
    >
      <h2 className="text-sm font-semibold">Finish the show</h2>
      <ul className="divide-y">
        {items.map(item => {
          const isNext = item === nextItem;
          const text = (
            <span
              className={cn(
                'flex items-center gap-2',
                // Done reads as finished, unavailable as unknown or informational: both recede.
                (item.state === 'done' || item.state === 'unknown' || item.state === 'info') &&
                  'text-muted-foreground',
                isNext && 'font-medium'
              )}
            >
              {item.state === 'done' && (
                <CheckCircle2 className="h-4 w-4 flex-none text-emerald-600" aria-label="Done" />
              )}
              {item.state === 'open' && (
                <Circle className="h-4 w-4 flex-none text-muted-foreground" aria-hidden="true" />
              )}
              {item.state === 'unknown' && (
                <Minus className="h-4 w-4 flex-none text-muted-foreground" aria-hidden="true" />
              )}
              {item.state === 'info' && (
                <Info className="h-4 w-4 flex-none text-muted-foreground" aria-hidden="true" />
              )}
              <span>
                {item.label}
                {item.deadlineText && (
                  <span className="block text-xs text-muted-foreground">{item.deadlineText}</span>
                )}
                {item.note && (
                  <span className="block text-xs text-muted-foreground">{item.note}</span>
                )}
              </span>
            </span>
          );
          return (
            <li key={item.key} data-state={item.state}>
              {item.href === null ? (
                <div className="flex min-h-11 items-center justify-between gap-3 rounded-md py-1 text-sm">
                  {text}
                </div>
              ) : (
                <Link
                  to={item.href}
                  className="flex min-h-11 items-center justify-between gap-3 rounded-md py-1 text-sm hover:bg-muted/50"
                >
                  {text}
                  <ArrowRight
                    className={cn(
                      'h-4 w-4 flex-none',
                      isNext ? 'text-primary' : 'text-muted-foreground'
                    )}
                    aria-hidden="true"
                  />
                </Link>
              )}
              {item.isJudgeSignOff && item === firstJudgeStep && judgeDays?.rows}
              {item.key === 'flagged-pulls' && <FlaggedPullsOffDesk flags={flaggedPulls} />}
            </li>
          );
        })}
      </ul>
      {onOpenAfterShow && (
        <div className="flex flex-wrap gap-2 pt-1">
          {trials.map(trial => (
            <Button
              key={trial.id}
              type="button"
              variant="outline"
              className="min-h-11 gap-2"
              onClick={() => onOpenAfterShow(trial.id)}
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              {trials.length > 1
                ? `After-show packet: ${trialLabelOf(trial)}`
                : 'After-show packet'}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}
