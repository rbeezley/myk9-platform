import type { EntryPendingReason } from '@/utils/entryStatusUtils';
import { formatShowDate, getCalendarDayParts } from './calendarDate';
import {
  formatEntryTime,
  getEntryWindowMoments,
  withEntryTime,
} from '@/features/_shared/entryWindowMoment';

/**
 * Why a published show's online entry is not available, in the words each
 * landing style needs. Callers only reach this when entries are NOT closed.
 *
 * Reasons, in order of how sure we are:
 * - the entry window has not opened: say so, with the date when it is known;
 * - the show is confirmed to have no classes (`hasEntryClassInventory === false`):
 *   only then say classes are missing;
 * - anything else: a neutral "not open yet", never an invented reason.
 */
export interface PendingEntryCopy {
  kind: 'not-open' | 'no-classes' | 'card-paused' | 'checking';
  /** Short nav / strip label. */
  nav: string;
  /** One full sentence for hero blocks. */
  sentence: string;
  /** Headline split so styles can accent the second part. No trailing period. */
  headlineLead: string;
  headlineAccent: string;
  /** Supporting line under a headline. */
  sub: string;
}

export interface PendingEntryCopyInput {
  /** `false` only when the show is confirmed to have no classes; `null` is unknown. */
  hasEntryClassInventory?: boolean | null | undefined;
  /** Why entries are pending, from `getEntryStatus`; undefined when not pending. */
  entryPendingReason?: EntryPendingReason | undefined;
  /** Raw `entry_open_date` value, when known. */
  entryOpenDate?: string | null | undefined;
  /** `HH:MM:SS` opening time; absent reads as 00:00 and prints no time. */
  entryOpenTime?: string | null | undefined;
  timezone: string;
  /** Injected for tests. */
  now?: Date;
}

export const NO_CLASSES_COPY: PendingEntryCopy = {
  kind: 'no-classes',
  nav: 'Classes pending',
  sentence: 'Entries are not available yet because no classes are assigned yet.',
  headlineLead: 'Entries open when',
  headlineAccent: 'classes are assigned',
  sub: 'The secretary still needs to assign classes before online entry is available.',
};

export const NOT_OPEN_NO_DATE: PendingEntryCopy = {
  kind: 'not-open',
  nav: 'Not open yet',
  sentence: 'Entries are not open yet.',
  headlineLead: 'Entries are',
  headlineAccent: 'not open yet',
  sub: 'Online entry is not available yet.',
};

/** MYK9-2192: a card-only show whose card entries are paused. Neutral: no reason is given. */
export const CARD_PAUSED_COPY: PendingEntryCopy = {
  kind: 'card-paused',
  nav: 'Card entries paused',
  sentence: 'Card entries are paused. Contact the secretary.',
  headlineLead: 'Card entries are',
  headlineAccent: 'paused',
  sub: 'Contact the secretary.',
};

/** MYK9-2192: Enter is withheld until the server says whether card entries are paused. */
export const CHECKING_COPY: PendingEntryCopy = {
  kind: 'checking',
  nav: 'Checking entries',
  sentence: 'Checking entry availability.',
  headlineLead: 'Checking',
  headlineAccent: 'entry availability',
  sub: 'Online entry appears here once checked.',
};

/**
 * True when the opening moment (a day plus a clock time, or an instant) is still ahead of `now`.
 * Compares instants, not days: at 7:59 AM on a 9:15 AM opening day the show is not open yet.
 */
function isFutureOpenDate(
  iso: string,
  openTime: string | null | undefined,
  timezone: string,
  now: Date
): boolean {
  if (getCalendarDayParts(iso)) {
    const { opensAt } = getEntryWindowMoments(
      { entryOpenDate: iso, entryOpenTime: openTime },
      timezone
    );
    return opensAt !== null && opensAt.getTime() > now.getTime();
  }
  const instant = new Date(iso).getTime();
  return !Number.isNaN(instant) && instant > now.getTime();
}

export function pendingEntryCopy({
  hasEntryClassInventory,
  entryPendingReason,
  entryOpenDate,
  entryOpenTime,
  timezone,
  now = new Date(),
}: PendingEntryCopyInput): PendingEntryCopy {
  if (entryPendingReason === 'card_entries_paused') return CARD_PAUSED_COPY;
  if (entryPendingReason === 'card_entries_checking') return CHECKING_COPY;
  if (entryPendingReason) {
    // Only `not_yet_open` with a date still ahead can say "opens <date>". The
    // other reasons (no window, unknown online setting) say nothing about when,
    // and a stale or past date would read as a lie.
    if (
      entryPendingReason === 'not_yet_open' &&
      entryOpenDate &&
      isFutureOpenDate(entryOpenDate, entryOpenTime, timezone, now)
    ) {
      // The time is printed only for a day-valued date, which is what the stored time
      // belongs to; an instant already names its own moment.
      const timeLabel = getCalendarDayParts(entryOpenDate) ? formatEntryTime(entryOpenTime) : null;
      const shortDate = formatShowDate(entryOpenDate, timezone, { month: 'short', day: 'numeric' });
      const longDate = formatShowDate(entryOpenDate, timezone, { month: 'long', day: 'numeric' });
      const short = shortDate && withEntryTime(shortDate, timeLabel);
      const long = longDate && withEntryTime(longDate, timeLabel);
      if (short && long) {
        return {
          kind: 'not-open',
          nav: `Opens ${short}`,
          sentence: `Entries open ${long}.`,
          headlineLead: 'Entries open',
          headlineAccent: short,
          sub: 'Online entry is not available until then.',
        };
      }
    }
    return NOT_OPEN_NO_DATE;
  }
  if (hasEntryClassInventory === false) return NO_CLASSES_COPY;
  return NOT_OPEN_NO_DATE;
}
