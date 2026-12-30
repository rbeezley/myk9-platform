/**
 * One dog at one show: armband, name, a rolled-up status chip, one row per
 * class, and at most one primary action — the day-gated batch check-in.
 *
 * INTENT: single write path. Every check-in this card can issue — the day
 * button, a row's "Check in" link, and the "change" link's dialog — ends in
 * `updateEntryCheckIn(entryId, classId, status)`. The batch button is a
 * sequential LOOP over that one mutation, never a second write path: the
 * optimistic update and its revert must behave exactly as the single-class
 * path does, and a half-finished batch must leave each class showing its own
 * real state. Do not add a bulk RPC here without moving the single-class path
 * onto it too.
 *
 * @module MyEntriesPage/modules/MyShowDogCard
 */

import { classIdsHeldForChange } from './changeClassRow';
import React from 'react';
import { ArmbandBadge } from '@/components/common/ArmbandBadge';
import { ClipboardCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/status';
import type { ResultCardModel } from '@/features/result-card';
import { todayCheckIn } from './todayCheckIn';
import type { DayCheckInContext } from './dayCheckIn';
import type { MyShowClass, MyShowDog } from './groupEntriesByShow';
import { MyShowClassRow } from './MyShowClassRow';
import type { MyEntry } from './my-entries-types';
import type { JudgeByClassId } from './useMyShowJudges';
import { deriveDogChip } from './myShowDogState';
import { dogCardAnchorId } from './dogCardAnchor';
import { armbandLabel, PENDING_REVIEW_REASSURANCE } from './myShowsCopy';
import { unpaidWaitlistedIds } from './settledMoneyWord';
import { formatArmbandDisplay, UNASSIGNED_ARMBAND_DISPLAY } from '@/utils/armbandUtils';
import type { RefundNote } from './showMoneyState';
import { refundNoteText } from './refundNoteText';

export interface MyShowDogCardProps {
  dog: MyShowDog;
  allOrders: readonly MyEntry[];
  /** classId -> judge name, for the row's "Judge ..." text. */
  judgeByClassId?: JudgeByClassId | undefined;
  /** MYK9-1970: classes scored on paper. */
  paperClassIds?: ReadonlySet<string> | undefined;
  /** The show's orders, keyed by id — a dog can span several. */
  ordersById: Record<string, MyEntry>;
  checkInContext: DayCheckInContext;
  isShowCancelled: boolean;
  /** Suppress the trial number when the show only ever ran one trial. */
  showTrialNumber: boolean;
  /** The show these classes belong to; empty during the replication window. */
  showId: string;
  /** Refund recorded against this dog's order, if any. */
  refundNote?: RefundNote | undefined;
  /** classRowId -> refund note, for withdrawn or pulled rows (MYK9-2674). */
  classRefunds?: Record<string, RefundNote> | undefined;
  /** The dog's entry is still awaiting the secretary. */
  isPendingReview: boolean;
  /** The rows were never confirmed, so the card makes no claim about money (MYK9-629). */
  moneyUnknown?: boolean | undefined;
  seenResultReleaseKeys: Set<string>;
  /** See MyShowsList: dogs whose day check-in the Today panel offers. */
  dayCheckInInPanel?: ReadonlySet<string> | undefined;
  onCheckInDay: (dog: MyShowDog, classes: MyShowClass[]) => void;
  onOpenCheckIn: (order: MyEntry, cls: MyShowClass) => void;
  /** Orders the exhibitor may still edit; the door offers "Change who handles" for these. */
  editableOrderIds?: ReadonlySet<string> | undefined;
  /** Opens the entry editor (handler) for one order. */
  onEditEntry?: ((order: MyEntry) => void) | undefined;
  /** MYK9-631 AC3: withdrawing or pulling one class, from the row that owns it. */
  onLeaveClass: (dog: MyShowDog, cls: MyShowClass, classWhen: string) => void;
  /** Re-read the entries after a class change request is sent or taken back. */
  onClassChanged?: (() => void | Promise<void>) | undefined;
  onResultRevealClick?: ((model: ResultCardModel) => void) | undefined;
}

const MyShowDogCardComponent: React.FC<MyShowDogCardProps> = ({
  dog,
  allOrders,
  judgeByClassId,
  paperClassIds,
  ordersById,
  checkInContext,
  isShowCancelled,
  showTrialNumber,
  showId,
  refundNote,
  classRefunds,
  isPendingReview,
  moneyUnknown = false,
  seenResultReleaseKeys,
  dayCheckInInPanel,
  onCheckInDay,
  onOpenCheckIn,
  editableOrderIds,
  onEditEntry,
  onLeaveClass,
  onClassChanged,
  onResultRevealClick,
}) => {
  // Rows the waitlist note speaks for, read through each row's money root like
  // the show header. Unconfirmed rows make no money claim (MYK9-629).
  const showWaitlistNote = !moneyUnknown && !checkInContext.isPastShow && !isShowCancelled;
  const waitingIds = React.useMemo(
    () => (showWaitlistNote ? unpaidWaitlistedIds(allOrders) : new Set<string>()),
    [showWaitlistNote, allOrders]
  );
  const chip = deriveDogChip(dog, {
    isPastShow: checkInContext.isPastShow,
    isShowCancelled,
  });
  const { targets, classes, label, confirmation } = todayCheckIn(dog, checkInContext, allOrders);
  const dogClassIds = React.useMemo(() => classIdsHeldForChange(dog.classes), [dog.classes]);

  return (
    <div className="myk9-entries-dog-card">
      <div className="myk9-entries-dog-card-head">
        <div className="myk9-entries-dog-card-identity">
          {/* MYK9-658: where focus lands after leaving one of this card's
              classes. Programmatically focusable only, and unique per card. */}
          <span
            id={dogCardAnchorId(dog.id)}
            tabIndex={-1}
            data-dog-card-anchor=""
            className="myk9-entries-dog-card-name"
          >
            {dog.dogName}
          </span>
          {formatArmbandDisplay(dog.armband) === UNASSIGNED_ARMBAND_DISPLAY ? (
            <span className="text-sm text-muted-foreground">{armbandLabel(dog.armband)}</span>
          ) : (
            <ArmbandBadge
              armband={dog.armband}
              srLabel
              className="h-7 min-w-7 rounded-md text-xs"
            />
          )}
        </div>
        <div className="myk9-entries-dog-card-actions">
          <StatusBadge family="entry" status={chip.status} label={chip.label} />
          {confirmation && (
            <span role="status" className="text-sm font-semibold text-foreground">
              {confirmation}
            </span>
          )}
          {targets.length > 0 && !dayCheckInInPanel?.has(`${showId}:${dog.dogId}`) && (
            // The dog name and count must wrap even at phone widths (MYK9-809).
            <Button
              type="button"
              size="touch"
              onClick={() => onCheckInDay(dog, targets)}
              className="max-w-full whitespace-normal text-center [overflow-wrap:anywhere]"
            >
              <ClipboardCheck className="mr-1.5 h-5 w-5 shrink-0" />
              {label}
            </Button>
          )}
        </div>
      </div>

      <div className="myk9-entries-dog-classes">
        {classes.map(cls => (
          <MyShowClassRow
            key={cls.id}
            cls={cls}
            judgeName={cls.classId ? judgeByClassId?.[cls.classId] : undefined}
            dogName={dog.dogName}
            onPaper={cls.classId ? paperClassIds?.has(cls.classId) === true : false}
            order={ordersById[cls.orderId]}
            refundNote={classRefunds?.[cls.id]}
            waitlistNothingDue={waitingIds.has(cls.id)}
            checkInContext={checkInContext}
            showTrialNumber={showTrialNumber}
            showId={showId}
            seenResultReleaseKeys={seenResultReleaseKeys}
            onCheckInClass={one => onCheckInDay(dog, [one])}
            onOpenCheckIn={onOpenCheckIn}
            editableOrderIds={editableOrderIds}
            onEditEntry={onEditEntry}
            onLeaveClass={(one, classWhen) => onLeaveClass(dog, one, classWhen)}
            dogClassIds={dogClassIds}
            onClassChanged={onClassChanged}
            onResultRevealClick={onResultRevealClick}
          />
        ))}
      </div>

      {/* A refund is a fact about this dog, not a chip: it changes nothing the
          exhibitor has to do, and the show's money word stays "Paid". */}
      {refundNote && <p className="myk9-entries-dog-note">{refundNoteText(refundNote)}</p>}

      {isPendingReview && <p className="myk9-entries-dog-note">{PENDING_REVIEW_REASSURANCE}</p>}
    </div>
  );
};

/**
 * Memoized: a show group can hold a dozen dogs and the list re-renders on
 * every dialog open. The parent passes stable callbacks for this to bite.
 */
export const MyShowDogCard = React.memo(MyShowDogCardComponent);
MyShowDogCard.displayName = 'MyShowDogCard';
