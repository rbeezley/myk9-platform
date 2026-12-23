/**
 * MYK9-3365: what an exhibitor is told between entering and show day. Counted from their own
 * classes and wait-list places. A class the secretary has not decided on is never called entered.
 *
 * @module components/shows/tabs/showEntries/entrySummary
 */

import {
  isAcceptedExpectedClass,
  isAwaitingReviewClass,
} from '@/pages/MyEntriesPage/modules/showReviewCounts';
import {
  calendarDayInZone,
  calendarDayOf,
  hasUsableDate,
} from '@/pages/MyEntriesPage/modules/showPastInZones';
import { DEFAULT_TIMEZONE } from '@/pages/MyEntriesPage/modules/dayCheckIn';
import type { ShowMoneyKind } from '@/pages/MyEntriesPage/modules/showMoneyState';
import type { WaitListEntry } from '@/types/waitlist-types';
import { offerMoney, type OfferMoney } from './showOffers';
import type { MyEntry } from '@/pages/MyEntriesPage/modules/my-entries-types';

export interface SummaryStep {
  title: string;
  detail: string;
  done: boolean;
}

export interface EntrySummaryModel {
  title: string;
  detail: string;
  steps: SummaryStep[];
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function paymentStep(money: ShowMoneyKind, offers: OfferMoney): SummaryStep {
  // An offered spot's fee is outside the money the orders add up to.
  if (offers === 'due') {
    return { title: 'Payment needed', detail: 'An offered spot is not paid yet.', done: false };
  }
  if (offers === 'checking' && money === 'settled') {
    return { title: 'Payment', detail: 'An offered spot is being checked.', done: false };
  }
  if (money === 'settled') {
    return { title: 'Payment', detail: 'Nothing is due online.', done: true };
  }
  if (money === 'pay-at-show') {
    return { title: 'Payment', detail: 'You pay at the show.', done: false };
  }
  if (money === 'unknown') {
    return { title: 'Payment', detail: 'We cannot confirm payment right now.', done: false };
  }
  return { title: 'Payment needed', detail: 'Entry fees are still due.', done: false };
}

/** Every class is on a known day still ahead, in its trial's zone. */
export function isBeforeShowDays(
  classes: readonly MyEntry['classes'][number][],
  now: Date
): boolean {
  return classes.every(
    cls =>
      hasUsableDate(cls.trialDate) &&
      calendarDayOf(cls.trialDate) > calendarDayInZone(now, cls.trialTimezone || DEFAULT_TIMEZONE)
  );
}

/** `null` when there is no accepted or pending class to speak of. */
export function summarizeEntries(
  classes: readonly MyEntry['classes'][number][],
  places: readonly WaitListEntry[],
  money: ShowMoneyKind,
  now: Date
): EntrySummaryModel | null {
  const accepted = classes.filter(isAcceptedExpectedClass).length;
  const pending = classes.filter(isAwaitingReviewClass).length;
  if (accepted + pending === 0) return null;
  const waitlistPlaces = places.length;

  const title = pending
    ? `Entries submitted · ${pending} awaiting review`
    : `${count(accepted, 'class', 'classes')} accepted`;
  const detail = [
    pending && accepted ? `${count(accepted, 'class', 'classes')} accepted.` : '',
    pending ? `${count(pending, 'class is', 'classes are')} not accepted yet.` : '',
    waitlistPlaces
      ? `${count(waitlistPlaces, 'waitlist place is', 'waitlist places are')} not an entry yet.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  return {
    title,
    detail,
    steps: [
      paymentStep(money, offerMoney(places, now)),
      {
        title: 'Secretary review',
        detail: pending ? `${count(pending, 'class', 'classes')} still pending.` : 'Done.',
        done: pending === 0,
      },
      { title: 'Run times and judges', detail: 'Shown as the club posts them.', done: false },
      { title: 'Check in', detail: 'On the day of each trial.', done: false },
    ],
  };
}
