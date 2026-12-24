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
import { CLASS_ROW_TEXT } from '@/pages/MyEntriesPage/modules/classRowStatusText';
import { asDogOrder } from '@/pages/MyEntriesPage/modules/classRowView';
import { classDoorButtonId } from '@/pages/MyEntriesPage/modules/dogCardAnchor';
import { LINK_CLASS } from '@/pages/MyEntriesPage/modules/MyShowClassRowTools';
import { ClassActionsSheet, classRowFacts } from './ClassActionsSheet';
import type { ShowClassRowProps } from './ShowClassRow';

export type ShowDayClassActionsProps = Omit<
  ShowClassRowProps,
  'onPaper' | 'refundNote' | 'waitlistNothingDue' | 'movedUpFrom'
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
  seenResultReleaseKeys,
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
  const unseen = result != null && !seenResultReleaseKeys.has(result.releaseKey);

  return (
    <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 px-3">
      {actions.checkIn && (
        <button
          type="button"
          onClick={() => onCheckInClass(cls)}
          aria-label={`Check in ${dogName} for ${cls.name}`}
          className={LINK_CLASS}
        >
          {CLASS_ROW_TEXT.checkIn}
        </button>
      )}
      {result && (
        <button type="button" onClick={() => onResultRevealClick(result)} className={LINK_CLASS}>
          {unseen ? 'New result' : 'Result card'}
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
