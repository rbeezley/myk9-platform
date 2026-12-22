/**
 * One class row inside a dog card: class name · when · state.
 *
 * The state column is the whole point of the row — it is either what already
 * happened (a result) or the one control the exhibitor can use right now
 * (check in / change). It never carries both, and it never hides behind a
 * disclosure: at the gate, on a phone, an affordance you have to expand is an
 * affordance you do not have.
 *
 * Split out of `MyShowDogCard.tsx` so both files stay well under the 500-line
 * limit; every predicate is derived by `deriveClassRowState` (D4) and the row
 * only chooses copy and colour from the `kind` it is handed.
 *
 * @module MyEntriesPage/modules/MyShowClassRow
 */

import React, { useState } from 'react';
import type { RefundNote } from './showMoneyState';
import type { ResultCardModel } from '@/features/result-card';
import { ClassRowRequirementsDialog } from './ClassRowRequirementsDialog';
import { classRowActions } from './classRowActions';
import { ClassRowStatus } from './ClassRowStatus';
import { asDogOrder, classRowWhen, classScopedView } from './classRowView';
import { LINK_CLASS, MyShowClassRowTools } from './MyShowClassRowTools';
import { CLASS_ROW_TEXT } from './classRowStatusText';
import type { DayCheckInContext } from './dayCheckIn';
import type { MyShowClass } from './groupEntriesByShow';
import type { MyEntry } from './my-entries-types';

export interface MyShowClassRowProps {
  cls: MyShowClass;
  /** The class's judge, when known; nothing renders otherwise. */
  judgeName?: string | undefined;
  dogName: string;
  /** MYK9-1970: the class is scored on paper, so its running order carries the paper note. */
  onPaper?: boolean | undefined;
  /** The order that owns this class row — the dialogs and result card key off it. */
  order: MyEntry | undefined;
  /** MYK9-2674: the refund issued for THIS withdrawn or pulled entry, if any. */
  refundNote?: RefundNote | undefined;
  /** MYK9-3287: an unpaid class the secretary waitlisted, with confirmed rows. */
  waitlistNothingDue?: boolean | undefined;
  /** Everything the day gate needs; shared across the whole card. */
  checkInContext: DayCheckInContext;
  /** Drop the trial number when the show only ever had one trial. */
  showTrialNumber: boolean;
  /**
   * The show this row belongs to. Empty during the partial-replication window,
   * which is a guard the leave control needs — see `canLeaveClass`.
   */
  showId: string;
  seenResultReleaseKeys: Set<string>;
  onCheckInClass: (cls: MyShowClass) => void;
  onOpenCheckIn: (order: MyEntry, cls: MyShowClass) => void;
  editableOrderIds?: ReadonlySet<string> | undefined;
  onEditEntry?: ((order: MyEntry) => void) | undefined;
  /**
   * MYK9-631 AC3: open the Withdraw-or-Pull chooser for THIS class. A row verb
   * rather than a menu item, because leaving a class is per class — and the
   * order picker that used to stand in front of it is what AC3 deletes.
   */
  onLeaveClass: (cls: MyShowClass, classWhen: string) => void;
  /** Every class this dog is entered in at this show: the class change sheet skips them. */
  dogClassIds?: ReadonlySet<string> | undefined;
  /** Re-read the entries after a class change request is sent or taken back. */
  onClassChanged?: (() => void | Promise<void>) | undefined;
  onResultRevealClick?: ((model: ResultCardModel) => void) | undefined;
}

const NO_CLASS_IDS: ReadonlySet<string> = new Set();

export const MyShowClassRow: React.FC<MyShowClassRowProps> = ({
  cls,
  judgeName,
  dogName,
  onPaper = false,
  order,
  refundNote,
  waitlistNothingDue = false,
  checkInContext,
  showTrialNumber,
  showId,
  seenResultReleaseKeys,
  onCheckInClass,
  onOpenCheckIn,
  editableOrderIds,
  onEditEntry,
  onLeaveClass,
  dogClassIds = NO_CLASS_IDS,
  onClassChanged,
  onResultRevealClick,
}) => {
  const [requirementsOpen, setRequirementsOpen] = useState(false);
  const actions = classRowActions({ cls, order, showId, context: checkInContext });
  const dogOrder = asDogOrder(order, cls.id);
  const { when, timeNotPosted, trialLabel, classWhen } = classRowWhen(cls, showTrialNumber);

  return (
    <div className="myk9-entries-class-row">
      <span className="myk9-entries-class-when">
        <span className="font-semibold text-foreground">{when.join(' · ')}</span>
        {timeNotPosted && <span className="block">Time not posted</span>}
        {trialLabel && <span className="block">{trialLabel}</span>}
      </span>
      <span className="myk9-entries-class-main">
        <span className="myk9-entries-class-name text-foreground">{cls.name}</span>
        {judgeName && <span className="myk9-entries-class-when-detail">Judge {judgeName}</span>}
      </span>
      <span className="myk9-entries-class-state">
        <ClassRowStatus
          cls={cls}
          actions={actions}
          dogOrder={dogOrder}
          onPaper={onPaper}
          refundNote={refundNote}
          waitlistNothingDue={waitlistNothingDue}
          seenResultReleaseKeys={seenResultReleaseKeys}
          onResultRevealClick={onResultRevealClick}
          checkInControl={
            actions.checkIn && (
              <button
                type="button"
                onClick={() => onCheckInClass(cls)}
                aria-label={`Check in ${dogName} for ${cls.name}`}
                className={LINK_CLASS}
              >
                {CLASS_ROW_TEXT.checkIn}
              </button>
            )
          }
        />
        {/* Secondary, but labelled in words: change, requirements and the one destructive verb. */}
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
            order && dogOrder && onEditEntry && editableOrderIds?.has(order.id)
              ? () => onEditEntry(classScopedView(dogOrder, cls.id))
              : undefined
          }
          onOpenRequirements={() => setRequirementsOpen(true)}
          onLeaveClass={onLeaveClass}
          onClassChanged={onClassChanged}
        />
      </span>
      {requirementsOpen && (
        <ClassRowRequirementsDialog cls={cls} onClose={() => setRequirementsOpen(false)} />
      )}
    </div>
  );
};
