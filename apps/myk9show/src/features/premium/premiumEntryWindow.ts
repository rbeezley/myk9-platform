import { formatEntryDate } from '@/lib/format/dates';
import { premiumDayOfEntryText, premiumDrawPeriodText } from './premiumEntryTerms';

/**
 * MYK9-2678: how a premium prints an entry opening or closing moment: the day, the clock time
 * and the zone it is read in ("Monday, December 5, 2026, 8:00 AM Eastern"). Midnight is printed
 * like any other time, never left out. Free of the PDF runtime, like premiumFacts.
 */
const DEFAULT_ZONE = 'America/New_York';

/** "08:00" or "23:59:00" to "8:00 AM"; null when the value is not a clock time. */
export function formatPremiumClockTime(time: string | null | undefined): string | null {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec((time ?? '').trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = match[2];
  if (hour > 23 || Number(minute) > 59) return null;
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve}:${minute} ${hour < 12 ? 'AM' : 'PM'}`;
}

/**
 * "America/Chicago" to "Central"; an unknown or missing zone reads as Eastern, the server's
 * default. Arizona never changes its clocks, so in summer it reads an hour off Denver: it gets
 * its own name rather than "Mountain".
 */
export function formatPremiumZone(timeZone: string | null | undefined): string {
  if (timeZone === 'America/Phoenix') return 'Mountain (Arizona)';
  for (const zone of [timeZone, DEFAULT_ZONE]) {
    if (!zone) continue;
    try {
      const name = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'long' })
        .formatToParts(new Date(Date.UTC(2026, 0, 15, 12)))
        .find(part => part.type === 'timeZoneName')?.value;
      if (name) return name.replace(/ (Standard |Daylight )?Time$/, '');
    } catch {
      // An unrecognised zone falls through to the default.
    }
  }
  return 'Eastern';
}

/**
 * The long day, then the time and zone. A premium generated before the times existed has no
 * time to print, so it keeps the day alone.
 */
export function formatPremiumEntryMoment(
  date: string | null | undefined,
  time: string | null | undefined,
  timeZone: string | null | undefined
): string | null {
  if (!date) return null;
  const day = formatEntryDate(date, { style: 'long' });
  if (!day) return date;
  const clock = formatPremiumClockTime(time);
  return clock ? `${day}, ${clock} ${formatPremiumZone(timeZone)}` : day;
}

/**
 * The `entry` facts every style prints: opening and closing moments (day, time and zone, e.g.
 * "Monday, December 5, 2026, 8:00 AM Eastern"; null when unset) and, since MYK9-3065, the
 * day-of-entry sentence (null on a premium generated before the setting).
 */
export function buildEntryWindowFacts(
  show: {
    entryOpenDate: string | null;
    entryCloseDate: string | null;
    entryOpenTime?: string | null;
    entryCloseTime?: string | null;
    entryWindowTimeZone?: string | null;
    acceptsDayOfEntries?: boolean | null;
    earlyDiscountEndsOn?: string | null;
    entryMethod?: 'first_received' | 'random_draw' | null;
    drawCloseDate?: string | null;
    drawCloseTime?: string | null;
    drawRan?: boolean;
    drawHeldOn?: string | null;
    drawHeldTime?: string | null;
    drawHeldPlace?: string | null;
  },
  trials: { date?: string | null }[] = []
): {
  opens: string | null;
  closes: string | null;
  dayOfEntries?: string | null;
  drawPeriod?: string | null;
} {
  const zone = show.entryWindowTimeZone;
  // The earliest trial day: a discount end after it is stale and not printed.
  const firstTrialDate = trials
    .map(trial => trial.date?.slice(0, 10))
    .filter((day): day is string => !!day)
    .sort()[0];
  const closes = formatPremiumEntryMoment(show.entryCloseDate, show.entryCloseTime, zone);
  return {
    opens: formatPremiumEntryMoment(show.entryOpenDate, show.entryOpenTime, zone),
    closes,
    dayOfEntries: premiumDayOfEntryText(
      show,
      closes,
      // MYK9-3085 / MYK9-3098: the day-of price starts on the first trial day, so a date on or
      // after it (left behind when the trial moved earlier) would state a discount that cannot
      // exist. It prints nothing; the settings card flags it for the secretary.
      show.earlyDiscountEndsOn &&
        (!firstTrialDate || show.earlyDiscountEndsOn.slice(0, 10) < firstTrialDate)
        ? formatPremiumEntryMoment(show.earlyDiscountEndsOn, null, zone)
        : null
    ),
    // MYK9-3091: a random-draw show's draw period; null on every other show.
    drawPeriod: premiumDrawPeriodText(show),
  };
}
