import { countLabel } from '@/utils/pluralize';
import { EntryStatus } from '@/types/show-registration-types';
import {
  formBalanceLine,
  formMoneyUnknown,
  receivedDollars,
} from '@/components/entries/management/enrollmentPayment';
import { compareClassOrder } from '@/components/entries/management/entryClassOrder';
import { formatTrialLabel } from '@/components/entries/management/entryFormTrialSummary';
import type { EntryClass } from '@/types/entry-management-types';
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

/**
 * MYK9-3189 (S2): the heading names exactly the entries Accept and Waitlist change (the form's
 * pending entries, `pendingEntryIds`), each dog with its classes, so a form holding an already
 * accepted dog never names that dog above buttons that do not touch it. A class a dog runs on two
 * days is named once per day ("Novice A on Sat, Nov 9; Novice A on Sun, Nov 10"), so every entry
 * the buttons decide is in the heading.
 * "Review Ann's entry: Maple (Novice A, Advanced) and Juni (Novice A)".
 */
export function reviewHeading(group: ShowRegistrationGroup): string {
  const byDog = new Map<string, { dogName: string; classes: EntryClass[] }>();
  for (const entry of group.entries) {
    if (entry.entryStatus !== EntryStatus.PENDING) continue;
    const dog = byDog.get(entry.dogId) ?? { dogName: entry.dogName, classes: [] };
    dog.classes.push(...entry.classes);
    byDog.set(entry.dogId, dog);
  }
  const dogs = [...byDog.values()].map(dog => {
    const classes = dogClassLabels(dog.classes);
    if (classes.length === 0) return dog.dogName;
    const separator = classes.some(label => label.includes(',')) ? '; ' : ', ';
    return `${dog.dogName} (${classes.join(separator)})`;
  });
  const dogText =
    dogs.length <= 2
      ? dogs.join(' and ')
      : `${dogs.slice(0, -1).join(', ')} and ${dogs[dogs.length - 1]}`;
  return `Review ${group.exhibitorName}'s entry: ${dogText}`;
}

/** One label per class entry; a name the dog has more than once also names its trial day. */
function dogClassLabels(classes: readonly EntryClass[]): string[] {
  const sorted = [...new Map(classes.map(cls => [cls.id, cls])).values()].sort(compareClassOrder);
  const nameCount = new Map<string, number>();
  for (const cls of sorted) nameCount.set(cls.name, (nameCount.get(cls.name) ?? 0) + 1);
  return sorted.map(cls => {
    if ((nameCount.get(cls.name) ?? 0) < 2) return cls.name;
    const trial = formatTrialLabel(cls.trialDate, cls.trialNumber);
    return trial ? `${cls.name} on ${trial}` : cls.name;
  });
}

/** The detail line: place in the queue, the money fact, and the class count. */
export function reviewDetail(group: ShowRegistrationGroup, model: ReviewCardModel): string {
  const classes = `${group.classCount} ${group.classCount === 1 ? 'class' : 'classes'}`;
  // MYK9-3189 (S1): the same balance the Entry Forms list and the open form show.
  const money = formMoneyUnknown(group)
    ? 'amount not available'
    : (formBalanceLine(group) ?? (receivedDollars(group) > 0 ? 'paid in full' : 'nothing due'));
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
