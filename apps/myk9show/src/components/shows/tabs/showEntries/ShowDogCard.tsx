/**
 * One of the exhibitor's dogs at this show: portrait and name (linking to the dog page), armband,
 * state, the day's check-in and a row per class.
 *
 * @module components/shows/tabs/showEntries/ShowDogCard
 */

import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ArmbandBadge } from '@/components/common/ArmbandBadge';
import { StatusBadge } from '@/components/status';
import {
  armbandLabel,
  PENDING_REVIEW_REASSURANCE,
} from '@/pages/MyEntriesPage/modules/myShowsCopy';
import { dogCardAnchorId } from '@/pages/MyEntriesPage/modules/dogCardAnchor';
import { deriveDogChip } from '@/pages/MyEntriesPage/modules/myShowDogState';
import { todayCheckIn } from '@/pages/MyEntriesPage/modules/todayCheckIn';
import { unpaidWaitlistedIds } from '@/pages/MyEntriesPage/modules/settledMoneyWord';
import { refundNoteText } from '@/pages/MyEntriesPage/modules/refundNoteText';
import type { MyShowClass, MyShowDog } from '@/pages/MyEntriesPage/modules/groupEntriesByShow';
import type { MyEntry } from '@/pages/MyEntriesPage/modules/my-entries-types';
import type { RefundNote } from '@/pages/MyEntriesPage/modules/showMoneyState';
import type { JudgeByClassId } from '@/pages/MyEntriesPage/modules/useMyShowJudges';
import { EntryStatus } from '@/types/show-registration-types';
import { isOpenOfferOnly } from '@/pages/MyEntriesPage/modules/ownEntryVisibility';
import { formatArmbandDisplay, UNASSIGNED_ARMBAND_DISPLAY } from '@/utils/armbandUtils';
import { DogPortrait } from './DogPortrait';
import { ShowClassRow, type ShowClassRowShared } from './ShowClassRow';

export interface ShowDogCardProps {
  dog: MyShowDog;
  imageUrl?: string | undefined;
  allOrders: readonly MyEntry[];
  ordersById: Record<string, MyEntry>;
  isShowCancelled: boolean;
  moneyUnknown: boolean;
  refundNote?: RefundNote | undefined;
  classRefunds: Record<string, RefundNote>;
  judgeByClassId: JudgeByClassId;
  paperClassIds: ReadonlySet<string>;
  movedUpFromByEntryId: ReadonlyMap<string, string>;
  row: ShowClassRowShared;
  onCheckInDay: (dog: MyShowDog, classes: MyShowClass[]) => void;
  /** The Today panel above carries this dog's day check-in. */
  dayCheckInInPanel?: boolean;
  onLeaveClass: (dog: MyShowDog, cls: MyShowClass, classWhen: string) => void;
}

export function ShowDogCard({
  dog,
  imageUrl,
  allOrders,
  ordersById,
  isShowCancelled,
  moneyUnknown,
  refundNote,
  classRefunds,
  judgeByClassId,
  paperClassIds,
  movedUpFromByEntryId,
  row,
  onCheckInDay,
  dayCheckInInPanel = false,
  onLeaveClass,
}: ShowDogCardProps) {
  const { isPastShow } = row.checkInContext;
  const chip = deriveDogChip(dog, { isPastShow, isShowCancelled });
  const { targets, classes, label, confirmation } = todayCheckIn(
    dog,
    row.checkInContext,
    allOrders
  );
  // Unconfirmed rows make no money claim (MYK9-629).
  const waitingIds = useMemo(
    () =>
      moneyUnknown || isPastShow || isShowCancelled
        ? new Set<string>()
        : unpaidWaitlistedIds(allOrders),
    [moneyUnknown, isPastShow, isShowCancelled, allOrders]
  );
  const dogClassIds = useMemo(
    () => new Set(dog.classes.flatMap(cls => (cls.classId ? [cls.classId] : []))),
    [dog.classes]
  );
  const isPendingReview =
    !isPastShow &&
    !isOpenOfferOnly(dog.classes) &&
    dog.entryStatus === EntryStatus.PENDING &&
    (dog.entryStatusKind ?? 'pending') === 'pending';

  return (
    <section
      aria-label={`${dog.dogName}'s entries`}
      className="overflow-hidden rounded-2xl border border-border bg-card"
    >
      <div className="flex flex-wrap items-center gap-4 p-4">
        <DogPortrait name={dog.dogName} imageUrl={imageUrl} />
        <div className="min-w-0 flex-1 basis-40">
          {/* Where focus lands after leaving one of this dog's classes (MYK9-658). */}
          <h3 id={dogCardAnchorId(dog.id)} tabIndex={-1} data-dog-card-anchor="">
            <Link
              to={`/dogs/${dog.dogId}`}
              className="inline-flex min-h-[44px] items-center text-2xl font-bold text-foreground break-words hover:underline"
            >
              {dog.dogName}
            </Link>
          </h3>
          {formatArmbandDisplay(dog.armband) === UNASSIGNED_ARMBAND_DISPLAY ? (
            <p className="text-sm text-muted-foreground">{armbandLabel(dog.armband)}</p>
          ) : (
            <ArmbandBadge
              armband={dog.armband}
              srLabel
              className="h-7 min-w-7 rounded-md text-xs"
            />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge family="entry" status={chip.status} label={chip.label} />
          {!dayCheckInInPanel && confirmation && (
            <span role="status" className="text-sm font-semibold text-foreground">
              {confirmation}
            </span>
          )}
          {!dayCheckInInPanel && targets.length > 0 && (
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

      <ul>
        {classes.map(cls => (
          <ShowClassRow
            key={cls.id}
            {...row}
            cls={cls}
            dogName={dog.dogName}
            dogClassIds={dogClassIds}
            order={ordersById[cls.orderId]}
            judgeName={cls.classId ? judgeByClassId[cls.classId] : undefined}
            onPaper={cls.classId ? paperClassIds.has(cls.classId) : false}
            refundNote={classRefunds[cls.id]}
            waitlistNothingDue={waitingIds.has(cls.id)}
            movedUpFrom={movedUpFromByEntryId.get(cls.id)}
            onCheckInClass={one => onCheckInDay(dog, [one])}
            onLeaveClass={(one, classWhen) => onLeaveClass(dog, one, classWhen)}
          />
        ))}
      </ul>

      {refundNote && (
        <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground">
          {refundNoteText(refundNote)}
        </p>
      )}
      {isPendingReview && (
        <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground">
          {PENDING_REVIEW_REASSURANCE}
        </p>
      )}
    </section>
  );
}
