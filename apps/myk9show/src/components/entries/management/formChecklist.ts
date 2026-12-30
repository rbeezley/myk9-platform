import { isHeldEntry } from '@/features/dogs/identity';
import {
  getOperationalEntryState,
  type OperationalEntryState,
} from '@/features/entry-operations/attentionClassification';
import { PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { MIN_ENTRY_AGE_MONTHS } from '@/hooks/useEntryEligibility';
import { isExpiredOfferInReview } from '@/services/entryDisplay/classReEntry';
import { AMOUNT_NOT_AVAILABLE, balanceLine, formPaidParts } from './enrollmentPayment';
import { summarizeTrialClasses } from './entryFormTrialSummary';
import {
  projectedAttentionReasons,
  type ShowRegistrationGroup,
} from './showRegistrationProjection';

/** One entry a review decision covers: the dog and the trial and class it is entered in. */
export interface ReviewEntryLine {
  id: string;
  dogName: string;
  /** "Sat, Nov 9 · Trial 1 · Interior Advanced"; empty when the entry carries no class. */
  where: string;
  /** MYK9-3801: said under an entry whose wait-list offer ran out. */
  note?: string;
}

/** One open item on the entry form's "To finish this form" list. */
export type FormChecklistItem =
  | {
      kind: 'review';
      id: string;
      title: string;
      detail: string;
      entryIds: string[];
      /** MYK9-3247: each entry the Accept and Reject buttons act on, with where it runs. */
      entries: ReviewEntryLine[];
    }
  | { kind: 'missing-information'; id: string; title: string; detail: string }
  | {
      kind: 'payment';
      id: string;
      title: string;
      detail: string;
      /** Manual payment exists only for enrollment (mail-in) forms; online-checkout forms have no row to record against. */
      canRecord: boolean;
    }
  | { kind: 'armband'; id: string; title: string; detail: string; entry: EntryManagementEntry }
  | {
      kind: 'registration-number';
      id: string;
      title: string;
      detail: string;
      entry: EntryManagementEntry;
    }
  /** MYK9-2648: a warning only. Never blocks submitting, paying, the run order, check-in or scoring. */
  | {
      kind: 'date-of-birth';
      id: string;
      title: string;
      detail: string;
      entry: EntryManagementEntry;
    }
  /** Show day only (MYK9-1691): runs the Check-in desk would check in, in one tap. */
  | { kind: 'check-in'; id: string; title: string; detail: string; entryIds: string[] };

/** The dogs with no date of birth on this device, and how to open one dog's edit (MYK9-2648). */
export interface BirthDateDoor {
  missing: ReadonlySet<string>;
  open: (dogId: string) => void;
}

export interface FormChecklist {
  items: FormChecklistItem[];
  /** What is already finished, e.g. ["2 accepted", "$60.00 paid by check", "armband 201"]. */
  done: string[];
}

const ARMBAND_STATES: ReadonlySet<OperationalEntryState> = new Set([
  'accepted',
  'pending_review',
  'missing_information',
]);

const dollars = (value: number) => `$${value.toFixed(2)}`;
const entriesWord = (count: number) => (count === 1 ? 'entry' : 'entries');

const PAID_BY: Partial<Record<PaymentStatus, string>> = {
  [PaymentStatus.PAID_BY_CHECK]: ' by check',
  [PaymentStatus.PAID_BY_CASH]: ' by cash',
  [PaymentStatus.PAID_ONLINE]: ' online',
};

/**
 * "$60.00 paid by check". MYK9-3800: a form paid by card and at the desk names each part, since
 * its status names only one method ("$90.00 paid by cash" for $60 by card and $30 in cash).
 */
function paidDoneLine(registration: ShowRegistrationGroup, paidDollars: number): string {
  const parts = formPaidParts(registration);
  if (parts) {
    return `${dollars(paidDollars)} paid: ${dollars(parts.onlineDollars)} online, ${dollars(parts.deskDollars)} at the desk`;
  }
  return `${dollars(paidDollars)} paid${PAID_BY[registration.paymentStatus] ?? ''}`;
}

/** The key that makes two entries "the same dog" for the checklist (one item per dog). */
export const entryDogKey = (entry: EntryManagementEntry) => entry.dogId || entry.dogName;

/** The first entry of each dog that passes `matches`, one per dog, in form order. */
function onePerDog(
  entries: readonly EntryManagementEntry[],
  matches: (entry: EntryManagementEntry) => boolean
): EntryManagementEntry[] {
  const seen = new Set<string>();
  const found: EntryManagementEntry[] = [];
  for (const entry of entries) {
    const key = entryDogKey(entry);
    if (seen.has(key) || !matches(entry)) continue;
    seen.add(key);
    found.push(entry);
  }
  return found;
}

function reviewEntryLine(entry: EntryManagementEntry): ReviewEntryLine {
  const where = summarizeTrialClasses([entry], 4)
    .lines.map(line => [line.label, line.classes.join(', ')].filter(Boolean).join(' · '))
    .join('; ');
  const line = { id: entry.id, dogName: entry.dogName, where };
  if (!isExpiredOfferInReview(entry)) return line;
  const unpaid = entry.paymentStatus === PaymentStatus.PENDING ? ' unpaid' : '';
  return { ...line, note: `Wait-list offer expired${unpaid}. Accept enters the dog anyway.` };
}

const dogNames = (entries: readonly EntryManagementEntry[]) =>
  [...new Set(entries.map(entry => entry.dogName))].join(', ');

/**
 * The open items of one entry form, and what is already done, derived from the
 * form's state. Review, missing-information and payment conditions come from the
 * same `projectedAttentionReasons` the registration queue uses, so this list and the
 * queue row never disagree. A missing armband reads `armbandNumber` and a missing
 * registration number reads the server's held flag (MYK9-1162, `isHeldEntry`);
 * nothing here recomputes either.
 */
export function buildFormChecklist(
  registration: ShowRegistrationGroup,
  /** `amountUnknown`: the payment record is not loaded, so no figure is quoted (MYK9-1968). */
  money: { paidDollars: number; remainingDollars: number; amountUnknown?: boolean | undefined },
  /** Entries eligible for check-in right now (`eligibleCheckInEntryIds`); empty off a show day. */
  eligibleCheckInIds: ReadonlySet<string> = new Set(),
  /** Ids of the dogs the roster holds without a date of birth; empty while it is unknown. */
  dogIdsWithoutBirthDate: ReadonlySet<string> = new Set(),
  /** MYK9-2791: may this person record money on the show? No: the ledger is shown, no action. */
  canRecordPayment = true
): FormChecklist {
  const { entries } = registration;
  const withReason = (reason: 'pending_review' | 'missing_information' | 'payment_due') =>
    entries.filter(entry => projectedAttentionReasons(entry).includes(reason));
  const items: FormChecklistItem[] = [];

  const review = withReason('pending_review');
  if (review.length > 0) {
    items.push({
      kind: 'review',
      id: 'review',
      title: `${review.length} ${entriesWord(review.length)} ${review.length === 1 ? 'needs' : 'need'} review`,
      detail: dogNames(review),
      entryIds: review.map(entry => entry.id),
      entries: review.map(reviewEntryLine),
    });
  }

  const missing = withReason('missing_information');
  if (missing.length > 0) {
    items.push({
      kind: 'missing-information',
      id: 'missing-information',
      title: `${missing.length} ${entriesWord(missing.length)} ${missing.length === 1 ? 'is' : 'are'} missing information`,
      detail: `${dogNames(missing)}. Use Change handler on the entry's menu below.`,
    });
  }

  const live = (entry: EntryManagementEntry) =>
    getOperationalEntryState({
      entryStatus: entry.entryStatus,
      rawEntryStatus: entry.rawEntryStatus,
    }) !== 'terminal';
  const liveCount = entries.filter(live).length;

  const unpaid = withReason('payment_due');
  const balanceDue = !money.amountUnknown && money.remainingDollars > 0;
  const unpaidLine = `${unpaid.length} of ${liveCount} ${entriesWord(liveCount)} unpaid`;
  // Any entry, not only live ones: a run that is over has not settled its fee (round 2).
  if (money.amountUnknown && entries.length > 0) {
    // MYK9-1968: the enrollment row did not load (offline, or the read failed), so the
    // only figure to hand is built from entry fees and ignores money already taken.
    // Quote nothing, and offer no button that takes money for an unknown due. Shown even
    // when no entry is marked unpaid: the missing record can still carry a balance, so a
    // green "All set" would claim more than the device knows (Codex review of #4104).
    items.push({
      kind: 'payment',
      id: 'payment',
      title: AMOUNT_NOT_AVAILABLE,
      detail:
        unpaid.length > 0
          ? `${unpaidLine}. The payment record has not loaded, so what is due is not known.`
          : 'The payment record has not loaded, so whether anything is due is not known.',
      canRecord: false,
    });
  } else if (balanceDue || unpaid.length > 0) {
    // MYK9-2155: the loaded payment record's balance decides "due", whatever the
    // entries' run or payment status, so the list never says "All set" beside a footer
    // that shows money owed.
    items.push(
      balanceDue
        ? {
            kind: 'payment',
            id: 'payment',
            // MYK9-3189 (S1): the same "$180 paid, $90 still due" as the list and dashboard.
            title: balanceLine(money.paidDollars, money.remainingDollars),
            // The instruction follows the same rule as the buttons (Codex, PR 5395).
            detail: !canRecordPayment
              ? "Ask the show's secretary to record the payment."
              : registration.enrollmentId
                ? 'Record the payment below when it arrives.'
                : 'The payment can be recorded once this form has its payment record.',
            canRecord: canRecordPayment && Boolean(registration.enrollmentId),
          }
        : {
            // The money received already covers the total, yet entries are still
            // marked unpaid: never offer to take more money or say "due" while the
            // footer reads Paid in full. The status is fixed from Change payment.
            kind: 'payment',
            id: 'payment',
            title: 'Entries still marked unpaid',
            detail: `${unpaidLine}, but the money received covers the total. ${
              canRecordPayment
                ? 'Use Change payment below to update the status.'
                : "Ask the show's secretary to update the status."
            }`,
            canRecord: false,
          }
    );
  }

  // An armband is owed only by entries headed for the run: accepted, or still being
  // decided (the owner's design shows "no armband" beside "needs review"). An allowlist,
  // so a waitlisted, unclassified or withdrawn entry never asks for one.
  const needsArmband = (entry: EntryManagementEntry) =>
    ARMBAND_STATES.has(
      getOperationalEntryState({
        entryStatus: entry.entryStatus,
        rawEntryStatus: entry.rawEntryStatus,
      })
    );
  for (const entry of onePerDog(entries, e => needsArmband(e) && !e.armbandNumber)) {
    items.push({
      kind: 'armband',
      id: `armband-${entry.dogId || entry.id}`,
      title: `${entry.dogName} has no armband`,
      detail: '',
      entry,
    });
  }

  for (const entry of onePerDog(entries, e =>
    isHeldEntry({
      entryStatus: e.rawEntryStatus ?? undefined,
      awaitingRegistrationNumber: e.awaitingRegistrationNumber,
    })
  )) {
    items.push({
      kind: 'registration-number',
      id: `registration-number-${entry.dogId || entry.id}`,
      title: `${entry.dogName} needs a registration number`,
      detail: '',
      entry,
    });
  }

  for (const entry of onePerDog(
    entries,
    e => live(e) && Boolean(e.dogId) && dogIdsWithoutBirthDate.has(e.dogId)
  )) {
    items.push({
      kind: 'date-of-birth',
      id: `date-of-birth-${entry.dogId}`,
      title: `${entry.dogName} has no date of birth`,
      detail: `The registry asks for it, and it is needed to check the ${MIN_ENTRY_AGE_MONTHS}-month minimum age.`,
      entry,
    });
  }

  const checkInEntries = entries.filter(entry => eligibleCheckInIds.has(entry.id));
  if (checkInEntries.length > 0) {
    items.push({
      kind: 'check-in',
      id: 'check-in',
      title: `${checkInEntries.length} ${checkInEntries.length === 1 ? 'run' : 'runs'} to check in`,
      detail: dogNames(checkInEntries),
      entryIds: checkInEntries.map(entry => entry.id),
    });
  }

  const done: string[] = [];
  const accepted = entries.filter(
    entry =>
      getOperationalEntryState({
        entryStatus: entry.entryStatus,
        rawEntryStatus: entry.rawEntryStatus,
      }) === 'accepted'
  );
  if (accepted.length > 0) done.push(`${accepted.length} accepted`);
  if (unpaid.length === 0 && !balanceDue && !money.amountUnknown && money.paidDollars > 0) {
    done.push(paidDoneLine(registration, money.paidDollars));
  }
  const armbands = [
    ...new Set(
      accepted
        .map(entry => entry.armbandNumber)
        .filter((n): n is NonNullable<typeof n> => Boolean(n))
    ),
  ];
  if (armbands.length > 0) done.push(`armband ${armbands.join(', ')}`);

  return { items, done };
}
