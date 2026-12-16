/**
 * MYK9-3147: whether online entries can still reach a judge-day at all. Capacity ("123 unused
 * spots") says how much room is left; it says nothing about whether the entry window has closed
 * or the day has already been run. Pure, so every state is tested without rendering. It reads the
 * show's own entry window (the same one the public page and the server gate use), never a
 * waitlist state: a closed waitlist alone does not mean entries are closed.
 */

import {
  entryWindowPhase,
  entryZoneAbbreviation,
  formatEntryMoment,
  resolveEntryWindow,
  type EntryWindow,
  type EntryWindowFields,
} from '@/features/_shared/entryWindowMoment';
import { currentCalendarDate } from '@/features/_shared/isDayOfShowEntry';

/**
 * - `open`: the window is open and the day is today or ahead (also a show with no window days).
 * - `closed`: the entry window has closed.
 * - `not_yet_open`: the window has not opened.
 * - `day_over`: the judge-day's date is behind us, whatever the window says.
 * - `unknown`: the window could not be read, so nothing is claimed either way.
 */
export type EntryAccess = 'open' | 'closed' | 'not_yet_open' | 'day_over' | 'unknown';

export interface EntryAccessInput {
  /** The show's entry window days and times; undefined while unread. */
  window: EntryWindowFields | undefined;
  timeZone: string;
  /** The judge-day's calendar date, `YYYY-MM-DD`. */
  showDate: string;
  now?: Date;
}

export interface EntryAccessResult {
  access: EntryAccess;
  /** The resolved window, for the wording; null when unread. */
  window: EntryWindow | null;
}

export function entryAccessFor({
  window: fields,
  timeZone,
  showDate,
  now = new Date(),
}: EntryAccessInput): EntryAccessResult {
  if (!fields) return { access: 'unknown', window: null };
  const window = resolveEntryWindow(fields, timeZone);
  if (showDate.slice(0, 10) < currentCalendarDate(now, timeZone)) {
    return { access: 'day_over', window };
  }
  const phase = entryWindowPhase(window, now);
  if (phase === 'closed') return { access: 'closed', window };
  if (phase === 'not_yet_open') return { access: 'not_yet_open', window };
  return { access: 'open', window };
}

/** The line that leads the card; null while entries are open, when "Available online" leads. */
export function entryAccessHeadline(access: EntryAccess): string | null {
  switch (access) {
    case 'closed':
      return 'Online entries closed';
    case 'not_yet_open':
      return 'Online entries not open yet';
    case 'day_over':
      return 'This day has passed';
    case 'unknown':
      return 'Unused spots';
    default:
      return null;
  }
}

function momentLabel(day: string | null, time: string, instant: Date | null, zone: string) {
  const label = formatEntryMoment(day, time);
  if (!label || !instant) return '';
  const abbreviation = entryZoneAbbreviation(instant, zone);
  return abbreviation ? `${label} ${abbreviation}` : label;
}

/**
 * Why online entries cannot reach this day. `unused` is whether the day has spots left to say
 * something about; a full or over-limit day gets no "spots are unused" clause.
 */
export function entryAccessSentence(
  { access, window }: EntryAccessResult,
  unused: boolean
): string | null {
  if (access === 'unknown') {
    return `Whether online entries are open could not be read.${unused ? ' These spots are only unused room.' : ''}`;
  }
  if (!window) return null;
  if (access === 'closed') {
    const lastMinute = window.closesAt ? new Date(window.closesAt.getTime() - 60_000) : null;
    const when = momentLabel(window.closeDay, window.closeTime, lastMinute, window.timeZone);
    return `${when ? `Entries closed ${when}. ` : ''}Exhibitors can no longer enter this day online${unused ? ', even though spots are unused' : ''}.`;
  }
  if (access === 'not_yet_open') {
    const when = momentLabel(window.openDay, window.openTime, window.opensAt, window.timeZone);
    return `${when ? `Entries open ${when}. ` : ''}${unused ? 'These spots are not yet taking online entries.' : 'Online entries have not started.'}`;
  }
  if (access === 'day_over') {
    return 'This judge-day date is behind us, so no online entry can be made for it.';
  }
  return null;
}
