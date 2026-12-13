import { countLabel } from '@/utils/pluralize';
import { EntryStatus } from '@/types/show-registration-types';
import {
  formMoneyUnknown,
  receivedDollars,
} from '@/components/entries/management/enrollmentPayment';
import {
  selectShowRegistrationQueue,
  type ShowRegistrationGroup,
} from '@/components/entries/management/showRegistrationProjection';

/**
 * What the dashboard's "Review entries" card shows (MYK9-2833): the oldest entry form waiting for a
 * decision, and how many are waiting in all. Nothing here decides who may be accepted: the queue is
 * the Entries page's own `needs-review` queue.
 */
export interface ReviewCardModel {
  /** Forms waiting for review, oldest first. */
  waiting: number;
  /** 1-based place of `next` among the forms the card can answer. */
  position: number;
  /** Forms the card can answer (waiting for review, nothing missing). */
  answerable: number;
  /** The form the buttons act on; null when every waiting form needs the review screen. */
  next: ShowRegistrationGroup | null;
}

/**
 * A form missing information needs the review screen (the checklist says what), so the card never
 * accepts it. Order is the Entries page's: attention first, then oldest submission.
 */
export function buildReviewCardModel(groups: readonly ShowRegistrationGroup[]): ReviewCardModel {
  const waitingGroups = selectShowRegistrationQueue([...groups], ['needs-review']);
  const answerable = waitingGroups.filter(
    group => !group.attentionReasons.includes('missing_information')
  );
  return {
    waiting: waitingGroups.length,
    position: 1,
    answerable: answerable.length,
    next: answerable[0] ?? null,
  };
}

/** The entries of the form that are waiting for a decision (the ones a status change may touch). */
export function pendingEntryIds(group: ShowRegistrationGroup): string[] {
  return group.entries
    .filter(entry => entry.entryStatus === EntryStatus.PENDING)
    .map(entry => entry.id);
}

/**
 * Decline writes only the entry's status; it does not queue a refund (owner, 2026-12-06). So the
 * card offers it only when the form holds no money, and when that cannot be read it does not
 * offer it either. A paid form is declined on the review screen, where its refund is decided.
 */
export function canDeclineOnCard(group: ShowRegistrationGroup): boolean {
  if (formMoneyUnknown(group)) return false;
  return receivedDollars(group) <= 0;
}

/** "Maple, Novice A + B": the form's dogs, then its classes, short enough for a heading. */
export function reviewHeading(group: ShowRegistrationGroup): string {
  const dogs = [...new Set(group.entries.map(entry => entry.dogName))];
  const dogText =
    dogs.length <= 2
      ? dogs.join(' and ')
      : `${dogs.slice(0, 2).join(', ')} and ${dogs.length - 2} more`;
  return `Review ${group.exhibitorName}'s entry: ${dogText}`;
}

/** The detail line: place in the queue, the money fact, and the class count. */
export function reviewDetail(group: ShowRegistrationGroup, model: ReviewCardModel): string {
  const classes = `${group.classCount} ${group.classCount === 1 ? 'class' : 'classes'}`;
  const money = formMoneyUnknown(group)
    ? 'amount not available'
    : receivedDollars(group) > 0
      ? 'payment received'
      : 'not paid yet';
  const place = model.answerable > 1 ? `1 of ${model.answerable} waiting · ` : '';
  return `${place}${classes} · ${money}`;
}

const RESULT_VERB = { accept: 'accepted', waitlist: 'waitlisted', decline: 'declined' } as const;

/**
 * The toast after a card decision (MYK9-2963): what changed, then what is left.
 * "3 entries accepted. 2 forms still need review." / "1 entry waitlisted. You're caught up."
 */
export function reviewResultLine(
  choice: keyof typeof RESULT_VERB,
  changed: number,
  stillWaiting: number
): string {
  const done = `${countLabel(changed, 'entry', 'entries')} ${RESULT_VERB[choice]}.`;
  if (stillWaiting === 0) return `${done} No entries to review. You're caught up.`;
  return `${done} ${countLabel(stillWaiting, 'form')} still ${stillWaiting === 1 ? 'needs' : 'need'} review.`;
}
