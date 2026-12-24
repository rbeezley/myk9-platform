/**
 * What a By day row offers on its class: the same check in, result card and actions sheet as the
 * By dog row (MYK9-3463). The row itself keeps saying where to be.
 *
 * @module components/shows/tabs/showEntries/ShowDayClassActions
 */

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { buildResultCardModel, buildResultCardVisibility } from '@/features/result-card';
import { classRowActions } from '@/pages/MyEntriesPage/modules/classRowActions';
import { asDogOrder } from '@/pages/MyEntriesPage/modules/classRowView';
import { classDoorButtonId } from '@/pages/MyEntriesPage/modules/dogCardAnchor';
import { LINK_CLASS } from '@/pages/MyEntriesPage/modules/MyShowClassRowTools';
import { ClassActionsSheet, classRowFacts } from './ClassActionsSheet';
import { RowCheckInButton } from './RowCheckInButton';
import type { ShowClassRowProps } from './ShowClassRow';

export type ShowDayClassActionsProps = Omit<
  ShowClassRowProps,
  'onPaper' | 'refundNote' | 'waitlistNothingDue' | 'movedUpFrom' | 'seenResultReleaseKeys'
>;

export function ShowDayClassActions({
  cls,
  dogName,
  dogClassIds,
  order,
  judgeName,
  showId,
  checkInContext,
  showTrialNumber,
  editableOrderIds,
  onCheckInClass,
  onOpenCheckIn,
  onEditEntry,
  onOpenReceipt,
  onLeaveClass,
  onClassChanged,
  onResultRevealClick,
}: ShowDayClassActionsProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const actions = classRowActions({ cls, order, showId, context: checkInContext });
  const { facts, classWhen } = classRowFacts(cls, showTrialNumber, judgeName);
  const dogOrder = asDogOrder(order, cls.id);
  const result =
    actions.display.kind === 'result' && dogOrder
      ? buildResultCardModel({
          entry: { ...dogOrder, classes: [cls] },
          classEntry: cls,
          visibility: buildResultCardVisibility(cls),
        })
      : null;

  return (
    <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 px-3">
      {actions.checkIn && (
        <RowCheckInButton
          {...{ dogName, classWhen }}
          className={cls.name}
          onClick={() => onCheckInClass(cls)}
        />
      )}
      {result && (
        <button
          type="button"
          onClick={() => onResultRevealClick(result)}
          aria-label={`Result card, ${cls.name}, ${dogName}${classWhen ? `, ${classWhen}` : ''}`}
          className={LINK_CLASS}
        >
          Result card
        </button>
      )}
      <Button
        type="button"
        variant="outline"
        id={classDoorButtonId(cls.id)}
        onClick={() => setSheetOpen(true)}
        aria-label={`${cls.name}, ${dogName}${classWhen ? `, ${classWhen}` : ''}: open actions`}
        className="min-h-[44px]"
      >
        Actions
      </Button>
      <ClassActionsSheet
        {...{ cls, dogName, dogClassIds, order, facts, actions, classWhen, showId }}
        {...{ editableOrderIds, onOpenCheckIn, onEditEntry, onOpenReceipt, onLeaveClass }}
        onClassChanged={onClassChanged}
        open={sheetOpen}
        onOpenChange={setSheetOpen}
      />
    </div>
  );
}
