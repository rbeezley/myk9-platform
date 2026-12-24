/**
 * One class on the show page: a row that opens the class sheet. The sheet lists what the row
 * offers and every item opens the dialog My Shows already uses (MYK9-3365, plan "one
 * entry-action surface, two places").
 *
 * INTENT: at the gate, on a phone, check in stays on the row itself, never behind the sheet.
 *
 * @module components/shows/tabs/showEntries/ShowClassRow
 */

import { useState } from 'react';
import { ArrowUpRight, ChevronRight } from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import type { ResultCardModel } from '@/features/result-card';
import { ClassRowRequirementsDialog } from '@/pages/MyEntriesPage/modules/ClassRowRequirementsDialog';
import { classRowActions } from '@/pages/MyEntriesPage/modules/classRowActions';
import {
  isAwaitingReviewClass,
  isWaitlistPlace,
} from '@/pages/MyEntriesPage/modules/showReviewCounts';
import { ClassRowStatus } from '@/pages/MyEntriesPage/modules/ClassRowStatus';
import {
  asDogOrder,
  classRowWhen,
  classScopedView,
} from '@/pages/MyEntriesPage/modules/classRowView';
import { CLASS_ROW_TEXT } from '@/pages/MyEntriesPage/modules/classRowStatusText';
import { classDoorButtonId } from '@/pages/MyEntriesPage/modules/dogCardAnchor';
import { LINK_CLASS, MyShowClassRowTools } from '@/pages/MyEntriesPage/modules/MyShowClassRowTools';
import type { DayCheckInContext } from '@/pages/MyEntriesPage/modules/dayCheckIn';
import type { MyShowClass } from '@/pages/MyEntriesPage/modules/groupEntriesByShow';
import type { MyEntry } from '@/pages/MyEntriesPage/modules/my-entries-types';
import type { RefundNote } from '@/pages/MyEntriesPage/modules/showMoneyState';
import { judgeLine } from '@/utils/classJudgeDisplay';

/** What every row of the show shares. */
export interface ShowClassRowShared {
  showId: string;
  checkInContext: DayCheckInContext;
  showTrialNumber: boolean;
  seenResultReleaseKeys: Set<string>;
  editableOrderIds: ReadonlySet<string>;
  onOpenCheckIn: (order: MyEntry, cls: MyShowClass) => void;
  onEditEntry: (order: MyEntry) => void;
  onOpenReceipt: (order: MyEntry) => void;
  onClassChanged: () => void | Promise<void>;
  onResultRevealClick: (model: ResultCardModel) => void;
}

export interface ShowClassRowProps extends ShowClassRowShared {
  cls: MyShowClass;
  dogName: string;
  dogClassIds: ReadonlySet<string>;
  order: MyEntry | undefined;
  judgeName?: string | undefined;
  onPaper: boolean;
  refundNote?: RefundNote | undefined;
  waitlistNothingDue: boolean;
  /** Set on a move-up destination row: the class it moved from. */
  movedUpFrom?: string | undefined;
  onCheckInClass: (cls: MyShowClass) => void;
  onLeaveClass: (cls: MyShowClass, classWhen: string) => void;
}

const SHEET_ITEM =
  'flex min-h-14 w-full items-center justify-between gap-3 border-b border-border px-1 text-left ' +
  'font-semibold text-foreground last:border-b-0 focus-visible:outline-none focus-visible:ring-2 ' +
  'focus-visible:ring-primary';

export function ShowClassRow({
  cls,
  dogName,
  dogClassIds,
  order,
  judgeName,
  onPaper,
  refundNote,
  waitlistNothingDue,
  movedUpFrom,
  showId,
  checkInContext,
  showTrialNumber,
  seenResultReleaseKeys,
  editableOrderIds,
  onCheckInClass,
  onOpenCheckIn,
  onEditEntry,
  onOpenReceipt,
  onLeaveClass,
  onClassChanged,
  onResultRevealClick,
}: ShowClassRowProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [requirementsOpen, setRequirementsOpen] = useState(false);
  const actions = classRowActions({ cls, order, showId, context: checkInContext });
  const dogOrder = asDogOrder(order, cls.id);
  const { when, timeNotPosted, trialLabel, classWhen } = classRowWhen(cls, showTrialNumber);
  const facts = [
    ...when,
    ...(timeNotPosted ? ['Time not posted'] : []),
    ...(trialLabel ? [trialLabel] : []),
    ...(judgeName ? [judgeLine(judgeName)] : []),
  ].join(' · ');
  const checkInButton = actions.checkIn && (
    <button
      type="button"
      onClick={() => onCheckInClass(cls)}
      aria-label={`Check in ${dogName} for ${cls.name}`}
      className={`${LINK_CLASS} relative z-10`}
    >
      {CLASS_ROW_TEXT.checkIn}
    </button>
  );
  const run = (action: () => void) => () => {
    setSheetOpen(false);
    action();
  };

  return (
    <li
      data-entry-id={cls.id}
      className="relative flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-4 py-3 pr-10 sm:flex-nowrap"
    >
      {/* The name keeps 12rem beside a long status line, such as a waiting class change (MYK9-2597). */}
      <div className="min-w-0 flex-1 basis-full sm:basis-0 sm:min-w-[12rem]">
        {/* The whole row is this button's target; the status controls sit above it. */}
        <button
          type="button"
          id={classDoorButtonId(cls.id)}
          onClick={() => setSheetOpen(true)}
          aria-label={`${cls.name}, ${dogName}${classWhen ? `, ${classWhen}` : ''}: open actions`}
          className="block w-full text-left text-base font-semibold text-foreground after:absolute after:inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="min-w-0 [overflow-wrap:anywhere]">{cls.name}</span>
        </button>
        <p className="text-sm text-muted-foreground">{facts}</p>
        {movedUpFrom && (
          <p className="flex items-center gap-1 text-xs font-medium text-primary">
            <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
            Class changed from {movedUpFrom}
          </p>
        )}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 [&_button]:relative [&_button]:z-10">
        <ClassRowStatus
          cls={cls}
          actions={actions}
          dogOrder={dogOrder}
          onPaper={onPaper}
          refundNote={refundNote}
          waitlistNothingDue={waitlistNothingDue}
          pendingReview={!checkInContext.isPastShow && isAwaitingReviewClass(cls)}
          waitlisted={
            !checkInContext.isPastShow && isWaitlistPlace(cls) && !cls.isOpenWaitlistOffer
          }
          seenResultReleaseKeys={seenResultReleaseKeys}
          onResultRevealClick={onResultRevealClick}
          checkInControl={checkInButton}
        />
        <MyShowClassRowTools
          cls={cls}
          dogName={dogName}
          showId={showId}
          order={order}
          dogOrder={dogOrder}
          dogClassIds={dogClassIds}
          classWhen={classWhen}
          actions={actions}
          onOpenCheckIn={onOpenCheckIn}
          onChangeHandler={
            order && dogOrder && editableOrderIds.has(order.id)
              ? () => onEditEntry(classScopedView(dogOrder, cls.id))
              : undefined
          }
          onOpenRequirements={() => setRequirementsOpen(true)}
          onLeaveClass={onLeaveClass}
          onClassChanged={onClassChanged}
          renderMenu={items => (
            <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
              <SheetContent
                side="bottom"
                className="mx-auto max-h-[85dvh] max-w-lg overflow-y-auto"
              >
                <SheetHeader>
                  <SheetTitle>
                    {dogName}: {cls.name}
                  </SheetTitle>
                  <SheetDescription>{facts}</SheetDescription>
                </SheetHeader>
                <div className="mt-3">
                  {items.map(item => (
                    <button
                      key={item.id}
                      type="button"
                      aria-label={item.ariaLabel}
                      onClick={run(item.onSelect)}
                      className={SHEET_ITEM}
                    >
                      {item.label}
                      <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </button>
                  ))}
                  {order && (
                    <button
                      type="button"
                      onClick={run(() => onOpenReceipt(order))}
                      className={SHEET_ITEM}
                    >
                      Payment and receipt
                      <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </SheetContent>
            </Sheet>
          )}
        />
      </div>
      <ChevronRight
        className="pointer-events-none absolute right-4 top-4 h-4 w-4 text-muted-foreground"
        aria-hidden="true"
      />
      {requirementsOpen && (
        <ClassRowRequirementsDialog cls={cls} onClose={() => setRequirementsOpen(false)} />
      )}
    </li>
  );
}
