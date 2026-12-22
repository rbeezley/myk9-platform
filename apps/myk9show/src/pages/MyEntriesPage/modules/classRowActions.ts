/**
 * What one class row offers the exhibitor (MYK9-3365, step 1). My Shows' row reads it today;
 * the entered-exhibitor show page's class sheet is to read the same answer, so the two cannot
 * disagree. Each rule stays in the module that owns it; this only asks them together.
 *
 * Not decided here: whether the server will accept a withdraw or a pull. The leave dialog asks
 * (`useWithdrawEligibility`) and greys the arm it cannot use, with the reason.
 *
 * @module MyEntriesPage/modules/classRowActions
 */

import { canChangeClass, classChangesClosedByShow } from './changeClassRow';
import { classRowDisplay, type ClassRowDisplay } from './classRowStatusText';
import type { DayCheckInContext } from './dayCheckIn';
import type { MyShowClass } from './groupEntriesByShow';
import { canLeaveClass } from './leaveClassRow';
import type { MyEntry } from './my-entries-types';
import type { ClassRowKind } from './myShowDogState';

/** States whose check-in the exhibitor may still change through the check-in dialog. */
const CHECK_IN_CHANGEABLE: ReadonlySet<ClassRowKind> = new Set<ClassRowKind>([
  'at-gate',
  'come-to-gate',
  'conflict',
  'pulled',
  'checked-in',
]);

export interface ClassRowActionsInput {
  cls: MyShowClass;
  /** The order that owns this row; undefined while it cannot be found. */
  order: MyEntry | undefined;
  /** Empty while the show relation has not replicated. */
  showId: string;
  context: DayCheckInContext;
}

export interface ClassRowActions {
  /** What the row says: its state and the one status word. */
  display: ClassRowDisplay;
  checkIn: boolean;
  changeCheckIn: boolean;
  leave: boolean;
  changeClass: boolean;
  requirements: boolean;
}

export function classRowActions({
  cls,
  order,
  showId,
  context,
}: ClassRowActionsInput): ClassRowActions {
  const display = classRowDisplay(cls, context);
  const { kind } = display;
  const shared = {
    kind,
    isPastShow: context.isPastShow,
    isShowClosedOut: Boolean(order?.isShowClosedOut),
    unresolved: Boolean(cls.unresolved),
    hasShowId: showId !== '',
  };
  return {
    display,
    checkIn: kind === 'check-in-available',
    changeCheckIn: CHECK_IN_CHANGEABLE.has(kind) && order !== undefined,
    // Deliberately not gated on the entry-close deadline (see `leaveClassRow.ts`).
    leave: canLeaveClass({ ...shared, isOpenWaitlistOffer: Boolean(cls.isOpenWaitlistOffer) }),
    changeClass: canChangeClass({
      ...shared,
      entryStatus: cls.entryStatus,
      closedByShowSwitch: classChangesClosedByShow(order, context.now),
    }),
    requirements: Boolean(cls.classId) && !cls.unresolved,
  };
}
