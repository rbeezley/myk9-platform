import { formatDistanceToNow, format, isToday, isTomorrow, differenceInDays } from 'date-fns';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { buildVenueMapsUrls, formatVenueAddress } from '@/utils/venueMaps';
import { isOrderEntryClosePast } from './dayCheckIn';
import {
  buildOrderPaymentHref,
  getOrderOnlinePrompt,
  getOrderPayAtShowPrompt,
} from './myEntryOrderBalance';
import type { EntryPaymentPrompt } from '@/features/payments/entryPaymentPrompt';
import {
  deriveEntryNextAction,
  hasPaymentEligibleClass,
  type EntryNextAction,
} from './entryNextAction';
import { isPastShowEntry } from './myEntriesStats.helpers';
import { getContextualStatusMessage } from './myEntriesUtils';
import { isOpenOfferOnly } from './ownEntryVisibility';
import { findOwningDog } from './myEntryDogView';
import type { EntryClass, MyEntry, MyEntryDogGroup } from './my-entries-types';

export interface MyEntryCardDerivedState {
  statusMessage: ReturnType<typeof getContextualStatusMessage>;
  isPastShow: boolean;
  paymentHref: string | null;
  isPaid: boolean;
  canEdit: boolean;
  canRequestPostDeadlineHelp: boolean;
  isTerminalStatus: boolean;
  canShowReceipt: boolean;
  isPendingReview: boolean;
  nextAction: EntryNextAction;
  nextActionClass: EntryClass | undefined;
  nextActionDog: MyEntryDogGroup | undefined;
  isMultiDogOrder: boolean;
  onlinePrompt: EntryPaymentPrompt;
  payAtShowPrompt: EntryPaymentPrompt;
  mapAddress: string;
  directionsUrl: string | null;
}

/**
 * Derive the values that control the card's summary and detail affordances.
 * Keeping these calculations outside the component makes the workflow rules
 * independently testable and keeps JSX focused on presentation.
 */
export function deriveMyEntryCardState(
  entry: MyEntry,
  currentTime: Date,
  selfCheckinByClassId: Record<string, boolean> = {}
): MyEntryCardDerivedState {
  const statusMessage = getContextualStatusMessage(
    entry,
    formatDistanceToNow,
    format,
    isToday,
    isTomorrow,
    differenceInDays
  );
  const isPastShow = isPastShowEntry(entry, currentTime);
  // The checkout endpoint rejects past-show entries. Keep the balance and its
  // Payment Due status visible, but never leave a cart link on the card.
  const paymentHref = isPastShow ? null : buildOrderPaymentHref(entry);
  const isPaid = [
    PaymentStatus.PAID_ONLINE,
    PaymentStatus.PAID_BY_CHECK,
    PaymentStatus.PAID_BY_CASH,
  ].includes(entry.paymentStatus);
  // The window closes at the show's stored closing moment (close day + time, plus one
  // minute), in the show's entry-window zone (its first trial's), exactly as the server
  // guard reads it (MYK9-2688). Comparing instants, not days, so a 5:00 PM close retires the
  // edit control at 5:01 PM; a show with no stored time closes at the end of the close day, as
  // before. The zone is the show's, never the order's own trials: an exhibitor entered only
  // in a later trial gets the same answer the RPC gives. Before the show replicates the zone is
  // unknown, NOT New York; the helper then answers only where every zone agrees.
  const isPastEntryDeadline = isOrderEntryClosePast(entry, currentTime);
  const isCompleted =
    entry.entryStatus === EntryStatus.COMPLETED || entry.entryStatusKind === 'completed';
  const hasEditableStatus =
    !isCompleted &&
    (entry.entryStatus === EntryStatus.PENDING || entry.entryStatus === EntryStatus.ACCEPTED);
  const canEdit = hasEditableStatus && !isPastEntryDeadline;
  const canRequestPostDeadlineHelp = hasEditableStatus && isPastEntryDeadline;
  const isTerminalStatus =
    isCompleted ||
    [
      EntryStatus.CANCELLED,
      EntryStatus.SCRATCHED,
      EntryStatus.REJECTED,
      EntryStatus.MOVED,
    ].includes(entry.entryStatus);
  const canShowReceipt = Boolean(entry.confirmationNumber && isPaid);
  const isPendingReview =
    entry.entryStatus === EntryStatus.PENDING &&
    (entry.entryStatusKind ?? 'pending') === 'pending' &&
    !isOpenOfferOnly(entry.classes) &&
    !isPastShow;
  const nextAction = deriveEntryNextAction(entry, {
    now: currentTime,
    selfCheckinByClassId,
  });
  const nextActionClass =
    nextAction.kind === 'check-in'
      ? entry.classes.find(cls => cls.id === nextAction.classId)
      : undefined;
  const nextActionDog = nextActionClass ? findOwningDog(entry, nextActionClass.id) : undefined;
  const canPayStatus = hasPaymentEligibleClass(entry);
  const onlinePrompt = canPayStatus ? getOrderOnlinePrompt(entry) : { kind: 'none' as const };
  const payAtShowPrompt = canPayStatus ? getOrderPayAtShowPrompt(entry) : { kind: 'none' as const };
  const mapAddress = formatVenueAddress([
    entry.location.venue,
    entry.location.city,
    entry.location.state,
  ]);

  return {
    statusMessage,
    isPastShow,
    paymentHref,
    isPaid,
    canEdit,
    canRequestPostDeadlineHelp,
    isTerminalStatus,
    canShowReceipt,
    isPendingReview,
    nextAction,
    nextActionClass,
    nextActionDog,
    isMultiDogOrder: entry.dogs.length > 1,
    onlinePrompt,
    payAtShowPrompt,
    mapAddress,
    directionsUrl: mapAddress ? buildVenueMapsUrls(mapAddress).directionsUrl : null,
  };
}
