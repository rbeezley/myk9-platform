/**
 * MYK9-3179: the show page's "Entries close" and "Entry fee" cells, said the way an older
 * exhibitor reads them. Wording only: the close moment comes from the one window resolver
 * (`resolveEntryWindow`, the server's rule) and the price from `getShowEntryFee`, the same rule
 * the wizard and checkout charge with, so neither cell can disagree with what is charged.
 */
import {
  entryWindowPhase,
  entryZoneAbbreviation,
  formatEntryClock,
  formatEntryMoment,
  type EntryWindow,
} from '@/features/_shared/entryWindowMoment';
import { calendarDateInTimeZone } from '@/utils/calendarDate';
import { getShowEntryFee } from '@/components/shows/RegistrationWorkflow/PaymentStep/utils';
import { isDayOfShowEntry } from '@/features/_shared/isDayOfShowEntry';

const ONE_MINUTE_MS = 60 * 1000;

export interface EntryCloseLabel {
  /** "Entries Close", or "Entries Closed" once the closing moment has passed. */
  label: string;
  /** "Today at 11:59 PM CST", "Tomorrow at 5:00 PM CST" or "Dec 19 at 11:59 PM CST". */
  value: string;
  /** "Closes today at 11:59 PM CST", or "Closed Dec 17 at 11:59 PM CST", for one-line use. */
  sentence: string;
}

function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/** The closing moment with its clock time and the show's zone, or null with no close day. */
export function entryCloseLabel(
  window: EntryWindow,
  now: Date = new Date()
): EntryCloseLabel | null {
  if (!window.closeDay || !window.closesAt) return null;
  // The typed time is the minute before `closesAt` (close time + 1 minute); name that zone.
  const zone = entryZoneAbbreviation(
    new Date(window.closesAt.getTime() - ONE_MINUTE_MS),
    window.timeZone
  );
  const clock = `${formatEntryClock(window.closeTime)}${zone ? ` ${zone}` : ''}`;
  // `calendarDateInTimeZone` builds `YYYY-MM-DD` from date parts, so no locale's separator can
  // reach `nextDay`. A zone `Intl` refuses gives no relative day: the label names the date.
  let today: string | null = null;
  try {
    today = calendarDateInTimeZone(now, window.timeZone);
  } catch {
    today = null;
  }
  const closed = entryWindowPhase(window, now) === 'closed';
  let when: string;
  if (!closed && today === window.closeDay) when = `today at ${clock}`;
  else if (!closed && today && nextDay(today) === window.closeDay) when = `tomorrow at ${clock}`;
  else {
    const moment = formatEntryMoment(window.closeDay, window.closeTime, 'monthDay');
    when = zone ? `${moment} ${zone}` : moment;
  }
  return {
    label: closed ? 'Entries Closed' : 'Entries Close',
    value: when.charAt(0).toUpperCase() + when.slice(1),
    sentence: `${closed ? 'Closed' : 'Closes'} ${when}`,
  };
}

export interface EntryFeeShow {
  preEntryFee?: string | number | null | undefined;
  dayOfShowFee?: string | number | null | undefined;
  startDate?: string | null | undefined;
  entryCloseDate?: string | null | undefined;
  earlyDiscountEndsOn?: string | null | undefined;
}

export type EntryFeeTier = 'pre_entry' | 'day_of_show' | 'early_discount_over';

export interface EntryFeeToday {
  /** What a new entry costs today, by the charging rule. */
  todayFee: number;
  preEntryFee: number;
  /** The higher price, or null when the show has none above the pre-entry fee. */
  dayOfShowFee: number | null;
  tier: EntryFeeTier;
}

/** Rows can carry a fee as a number at runtime (a replica or fixture), so read it as text. */
function feeText(value: string | number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value);
}

function parseFee(value: string | number | null | undefined): number | null {
  const fee = parseFloat(feeText(value).replace(/[$,]/g, ''));
  return Number.isFinite(fee) && fee >= 0 ? fee : null;
}

/**
 * Which of the show's two prices a new entry pays today, or null when the show has no
 * pre-entry fee set. The amount is `getShowEntryFee`'s; this only names which price it is.
 * Reads the real clock, as `getShowEntryFee` does (tests set the system time).
 */
export function entryFeeToday(show: EntryFeeShow, timeZone: string): EntryFeeToday | null {
  const preEntryFee = parseFee(show.preEntryFee);
  if (preEntryFee === null || !show.startDate) return null;
  const dayOf = parseFee(show.dayOfShowFee);
  const dayOfShow = isDayOfShowEntry({
    startDate: show.startDate,
    entryCloseDate: show.entryCloseDate,
    timeZone,
  });
  const todayFee = getShowEntryFee(
    {
      preEntryFee: feeText(show.preEntryFee),
      dayOfShowFee: feeText(show.dayOfShowFee) || undefined,
      startDate: show.startDate,
      entryCloseDate: show.entryCloseDate ?? undefined,
      earlyDiscountEndsOn: show.earlyDiscountEndsOn,
      entryWindowTimezone: timeZone,
    },
    undefined,
    dayOfShow
  );
  const dayOfShowFee = dayOf !== null && dayOf > 0 && dayOf !== preEntryFee ? dayOf : null;
  let tier: EntryFeeTier = 'pre_entry';
  if (dayOfShowFee !== null && todayFee === dayOfShowFee) {
    tier = dayOfShow ? 'day_of_show' : 'early_discount_over';
  }
  return { todayFee, preEntryFee, dayOfShowFee, tier };
}

/**
 * The one price a show list prints for a show (MYK9-3179, C7): today's price while entries are
 * not closed, else the pre-entry fee as before. Null when the show has no pre-entry fee set.
 */
export function listedEntryFee(
  show: EntryFeeShow,
  window: EntryWindow,
  now: Date = new Date()
): number | null {
  const preEntryFee = parseFee(show.preEntryFee);
  if (preEntryFee === null) return null;
  if (entryWindowPhase(window, now) === 'closed') return preEntryFee;
  return entryFeeToday(show, window.timeZone)?.todayFee ?? preEntryFee;
}
