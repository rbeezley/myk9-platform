/**
 * When a My Shows class row offers "Change class…" (MYK9-1978), and which
 * classes the sheet lists.
 *
 * The server (`request_own_entry_class_change`) is the judge of every refusal;
 * this is only the list of things the client already knows, so the exhibitor is
 * not offered a class the request would bounce off.
 *
 * @module MyEntriesPage/modules/changeClassRow
 */

import type { ClassAvailability } from '@/hooks/useClassAvailability';
import { getClassEntryWindow } from '@/components/shows/RegistrationWorkflow/ClassSelectionStep.availability';
import { EntryStatus } from '@/types/show-registration-types';
import { isOrderEntryClosePast } from './dayCheckIn';
import type { MyEntry } from './my-entries-types';
import type { ClassRowKind } from './myShowDogState';
import type { MyShowClass } from './groupEntriesByShow';

/** Row kinds that are still ahead of the ring: nothing has started for this dog. */
const BEFORE_THE_RING: ReadonlySet<ClassRowKind> = new Set<ClassRowKind>([
  'check-in-available',
  'opens-later',
  'not-yet-eligible',
  'closed-today',
]);

export interface ChangeClassRowContext {
  kind: ClassRowKind;
  isPastShow: boolean;
  isShowClosedOut: boolean;
  unresolved: boolean;
  hasShowId: boolean;
  entryStatus: MyShowClass['entryStatus'];
  /** The show does not take class changes after entries close, and they have (`classChangesClosedByShow`). */
  closedByShowSwitch?: boolean;
}

/**
 * The show's first switch (`shows.allow_class_changes_after_close`, MYK9-2425): off
 * and entries closed means the exhibitor is not offered "Change class…". Entries are
 * closed on the same rule the rest of My Entries uses (the show's closing moment,
 * read in the show's entry-window zone). An unknown switch reads as allowed; the server
 * (`request_own_entry_class_change`) still refuses.
 */
export function classChangesClosedByShow(
  order:
    | Pick<
        MyEntry,
        'entryCloseDate' | 'entryCloseTime' | 'entryWindowTimezone' | 'allowClassChangesAfterClose'
      >
    | undefined,
  now: Date
): boolean {
  if (!order || order.allowClassChangesAfterClose !== false) return false;
  return isOrderEntryClosePast(order, now);
}

/**
 * Only an accepted entry that has not been to the ring may ask. A waiting
 * request has its own row text and "Take back request" instead.
 */
export function canChangeClass(context: ChangeClassRowContext): boolean {
  return (
    !context.isPastShow &&
    !context.isShowClosedOut &&
    !context.unresolved &&
    context.hasShowId &&
    !context.closedByShowSwitch &&
    context.entryStatus === EntryStatus.ACCEPTED &&
    BEFORE_THE_RING.has(context.kind)
  );
}

export type ChangeClassOptionState = 'open' | 'full';

export interface ChangeClassOption {
  classId: string;
  /** "Container Advanced" */
  name: string;
  /** "Trial 2" or the trial date, so two trials' classes are told apart. */
  trialLabel: string;
  state: ChangeClassOptionState;
}

/**
 * The classes the dog's rows keep out of the change list. An offer that ran out
 * holds nothing (MYK9-3749), as `request_own_entry_class_change` reads it.
 */
export function classIdsHeldForChange(
  classes: readonly { classId?: string | undefined; isLapsedOffer?: boolean | undefined }[]
): ReadonlySet<string> {
  return new Set(classes.flatMap(cls => (cls.classId && !cls.isLapsedOffer ? [cls.classId] : [])));
}

/**
 * The classes this entry could ask for: every other class of the show that the
 * dog is not already in and that has not started, finished or been cancelled. A
 * full class stays in the list, marked, and cannot be picked.
 */
export function listChangeClassOptions(input: {
  classes: readonly ClassAvailability[];
  currentClassId: string | undefined;
  /** Every class this dog is already entered in at this show. */
  dogClassIds: ReadonlySet<string>;
  /**
   * `shows.allow_same_day_move_ups` (MYK9-2425). False omits classes in another trial on
   * the current class's trial date, the server's rule. Unknown reads as allowed.
   */
  allowSameDayMoveUps?: boolean | undefined;
}): ChangeClassOption[] {
  const current = input.classes.find(cls => cls.classId === input.currentClassId);
  return input.classes
    .filter(cls => {
      if (cls.classId === input.currentClassId || input.dogClassIds.has(cls.classId)) return false;
      if (
        input.allowSameDayMoveUps === false &&
        current &&
        cls.trialId !== current.trialId &&
        cls.trialDate &&
        cls.trialDate === current.trialDate
      ) {
        return false;
      }
      return getClassEntryWindow({
        status: cls.status,
        hasStarted: cls.hasStarted,
        isStaff: false,
      }).enterable;
    })
    .map(cls => ({
      classId: cls.classId,
      name: cls.className,
      trialLabel: cls.trialName,
      // MYK9-3355: a class change keeps the entry's show spot, so a show at its total entry
      // limit does not close a target; the class or its judge's day does. MYK9-3672: so does
      // ANOTHER trial at its own limit; a change inside one trial keeps the entry's spot in it.
      state:
        (cls.classOrJudgeDayFull ?? cls.isFull) ||
        (cls.trialRemaining === 0 && cls.trialId !== current?.trialId)
          ? ('full' as const)
          : ('open' as const),
    }))
    .sort((a, b) => a.trialLabel.localeCompare(b.trialLabel) || a.name.localeCompare(b.name));
}

/**
 * The secretary's decline writes `Move-up denied: <reason>` (or the bare
 * `Move-up request denied`) into the entry's special requests and puts the entry
 * back to accepted (`denyMoveUpRequestReplicated`). That note is the stored fact
 * the exhibitor's row reads for its "declined" state. Returns the reason ('' when
 * none was given), or null when the row was not declined.
 */
export function declinedClassChangeReason(
  entryStatus: MyShowClass['entryStatus'],
  specialRequests: string | null | undefined
): string | null {
  if (entryStatus !== EntryStatus.ACCEPTED || !specialRequests) return null;
  if (specialRequests === 'Move-up request denied') return '';
  const prefix = 'Move-up denied: ';
  return specialRequests.startsWith(prefix) ? specialRequests.slice(prefix.length) : null;
}
