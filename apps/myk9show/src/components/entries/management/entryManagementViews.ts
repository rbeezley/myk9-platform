/**
 * The names and header-menu rows for the Entries tab's lists (MYK9-795, MYK9-1594).
 *
 * The three registration queues are the Filter menu's Status field (`entryManagementFilterFields`).
 * The four exception lists (Pulls, Move-ups, Registration number needed, Waitlist) are different
 * lists with different rows, so they are rows of the header Actions menu ("Entry lists") and each
 * opens as its own titled view. A count means "waiting for you" (MYK9-1949), the same number as
 * the Show Desk pill: Pulls is the refunds to decide (MYK9-2099), not every row the list shows;
 * Registration number needed is the held entries; Waitlist is the offers that
 * ran out, plus one for each class with a spot to offer when the show does not offer spots
 * automatically. Each is read from its one calculation in `@/features/waiting-for-you`.
 */
import type { ShowToolItem } from '@/features/actions/showToolActions';
import {
  JUDGE_LIMITS_FOCUS_PARAM,
  JUDGE_LIMITS_FOCUS_VALUE,
  writeCockpitException,
  type EntryManagementException,
} from './entryManagementCockpitParams';
import type { ShowRegistrationQueue } from './showRegistrationProjection';

/** The one spelling of each queue's name: the Status field and the empty-queue message share it. */
export const SHOW_REGISTRATION_QUEUE_LABELS: Record<ShowRegistrationQueue, string> = {
  'needs-review': 'Needs review',
  'missing-information': 'Missing info',
  'payment-due': 'Payment due',
  'has-note': 'Has a note',
  all: 'All',
};

/** The one spelling of each list's name: the Actions menu row and the view's title share it. */
export const ENTRY_LIST_LABELS: Record<EntryManagementException, string> = {
  pulls: 'Pulls',
  'move-ups': 'Class changes',
  'registration-needed': 'Registration number needed',
  waitlist: 'Waitlist',
  'check-in': 'Check-in desk',
};

/** Menu order. */
const ENTRY_LIST_ORDER: readonly EntryManagementException[] = [
  'pulls',
  'move-ups',
  'registration-needed',
  'waitlist',
  'check-in',
];

export interface EntryListCounts {
  /**
   * Refunds to decide (`findEntryRefundsToDecide`), the Show Desk refund pill's count. Omitted (no
   * badge) while the saved refund decisions could not be read (MYK9-2099).
   */
  pulls: number | undefined;
  /** Omitted (no badge) when unknown: still loading, or the read failed. */
  moveUps: number | undefined;
  /**
   * Omitted (no badge) while the trials or dogs it derives from are still loading, rather than a
   * confident 0 (MYK9-1162).
   */
  registrationNeeded: number | undefined;
  /** Omitted (no badge) while the waitlist read is unknown. */
  waitlist: number | undefined;
}

/** A list is reached by the URL the page reads (`tab=exceptions&exception=...`). */
export function getEntryListHref(showId: string, exception: EntryManagementException): string {
  const query = writeCockpitException(new URLSearchParams(), exception).toString();
  return `/shows/${encodeURIComponent(showId)}/entries?${query}`;
}

/** The element id the Waitlist tab gives the judge-day limits section. */
export const JUDGE_LIMITS_ELEMENT_ID = 'judge-limits';

/** The Waitlist tab, scrolled to where the daily limit per judge is set. */
export function getJudgeLimitsHref(showId: string): string {
  return `${getEntryListHref(showId, 'waitlist')}&${JUDGE_LIMITS_FOCUS_PARAM}=${JUDGE_LIMITS_FOCUS_VALUE}`;
}

/** The Waitlist page's param that opens one judge-day's wait list: `<judgeId>|<yyyy-mm-dd>`. */
export const JUDGE_DAY_PARAM = 'judgeDay';

export function getWaitlistJudgeDayHref(showId: string, judgeId: string, date: string): string {
  const day = encodeURIComponent(`${judgeId}|${date}`);
  return `${getEntryListHref(showId, 'waitlist')}&${JUDGE_DAY_PARAM}=${day}`;
}

/** "1 entry" or "3 entries": the badge says what it counts (MYK9-3056). */
export function entryCountLabel(count: number): string {
  return `${count.toLocaleString()} ${count === 1 ? 'entry' : 'entries'}`;
}

/** Class changes count requests to review, not entries. */
function requestCountLabel(count: number): string {
  return `${count.toLocaleString()} ${count === 1 ? 'request' : 'requests'}`;
}

/** The waitlist count is spots to offer and expired offers, so it is "waiting", not entries. */
function waitingCountLabel(count: number): string {
  return `${count.toLocaleString()} waiting`;
}

function countBadge(
  count: number | undefined,
  label: (count: number) => string = entryCountLabel
): { attentionLabel?: string } {
  return count !== undefined && count > 0 ? { attentionLabel: label(count) } : {};
}

const BADGE_UNIT: Record<EntryManagementException, (count: number) => string> = {
  pulls: entryCountLabel,
  'move-ups': requestCountLabel,
  'registration-needed': entryCountLabel,
  waitlist: waitingCountLabel,
  'check-in': entryCountLabel,
};

/** The "Entry lists" rows of the header Actions menu, each badged when its count is not zero. */
export function buildEntryListTools(showId: string, counts: EntryListCounts): ShowToolItem[] {
  const countOf: Record<EntryManagementException, number | undefined> = {
    pulls: counts.pulls,
    'move-ups': counts.moveUps,
    'registration-needed': counts.registrationNeeded,
    waitlist: counts.waitlist,
    'check-in': undefined,
  };
  return ENTRY_LIST_ORDER.map(exception => ({
    id: `entry-list-${exception}`,
    group: 'entry-lists' as const,
    title: ENTRY_LIST_LABELS[exception],
    href: getEntryListHref(showId, exception),
    ...countBadge(countOf[exception], BADGE_UNIT[exception]),
  }));
}

/** How many entry-list items are waiting, for the Actions button's badge. */
export function sumEntryListCounts(counts: EntryListCounts): number {
  return (
    (counts.pulls ?? 0) +
    (counts.moveUps ?? 0) +
    (counts.registrationNeeded ?? 0) +
    (counts.waitlist ?? 0)
  );
}
