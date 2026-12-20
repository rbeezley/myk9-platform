import {
  entryZoneAbbreviation,
  formatEntryDay,
  formatEntryClock,
  formatEntryMoment,
  type EntryWindow,
} from '@/features/_shared/entryWindowMoment';

/**
 * One opening or closing moment, printed the ways the eight landing styles need. Every string
 * carries the time ("Dec 5 at 8:00 AM"); no style formats a raw date for the entry window itself
 * (MYK9-2686). Day and clock are as the secretary typed them, read in the show's zone.
 */
export interface LandingEntryMomentLabels {
  /** "Dec 5", the day alone, for styles that print the time in a cell of its own */
  day: string;
  /** "Dec 5, 2026", the day alone with its year, for the particulars rows (EntryMomentText) */
  shortDay: string;
  /** "Friday, December 5, 2026", the long day alone (EntryMomentText) */
  longDay: string;
  /** "Dec 5 at 8:00 AM" */
  monthDay: string;
  /** "December 5 at 8:00 AM" */
  monthDayLong: string;
  /** "Dec 5, 2026 at 8:00 AM" */
  short: string;
  /** "Friday, December 5, 2026 at 8:00 AM" */
  long: string;
  /** "2026-12-05 08:00" */
  iso: string;
  /** "8:00 AM" */
  clock: string;
  /** "8:00 AM CST", for the cells that print the time beside a day */
  clockWithZone: string;
  /** "CST"; '' when the zone has no short name */
  zone: string;
}

/** The show's entry window as the landing prints and counts it. */
export interface LandingEntryWindow {
  /** The show's entry-window zone (its first trial's), the one the server resolves. */
  timeZone: string;
  /** `HH:MM`; the countdown closes at this time on the close day, in `timeZone`. */
  closeTime: string;
  /** The opening instant, and the first moment entries are refused (close time + 1 minute). */
  opensAt: Date | null;
  closesAt: Date | null;
  open: LandingEntryMomentLabels | null;
  close: LandingEntryMomentLabels | null;
}

function momentLabels(
  day: string | null,
  time: string,
  instant: Date | null,
  timeZone: string
): LandingEntryMomentLabels | null {
  if (!day || !instant) return null;
  const clock = formatEntryClock(time);
  const zone = entryZoneAbbreviation(instant, timeZone);
  return {
    day: formatEntryDay(day, 'monthDay'),
    shortDay: formatEntryDay(day, 'short'),
    longDay: formatEntryDay(day, 'long'),
    monthDay: formatEntryMoment(day, time, 'monthDay'),
    monthDayLong: formatEntryMoment(day, time, 'monthDayLong'),
    short: formatEntryMoment(day, time, 'short'),
    long: formatEntryMoment(day, time, 'long'),
    iso: `${day} ${time}`,
    clock,
    clockWithZone: zone ? `${clock} ${zone}` : clock,
    zone,
  };
}

/** The landing's labels for the one window the page resolved. */
export function buildLandingEntryWindow(window: EntryWindow): LandingEntryWindow {
  const timeZone = window.timeZone;
  return {
    timeZone,
    closeTime: window.closeTime,
    opensAt: window.opensAt,
    closesAt: window.closesAt,
    open: momentLabels(window.openDay, window.openTime, window.opensAt, timeZone),
    // The closing label names the typed time; the zone abbreviation is read at that same moment.
    close: momentLabels(
      window.closeDay,
      window.closeTime,
      window.closesAt ? new Date(window.closesAt.getTime() - 60 * 1000) : null,
      timeZone
    ),
  };
}
