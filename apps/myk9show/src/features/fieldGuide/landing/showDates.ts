/**
 * The dates the Field Guide hero prints: a date block and the weekdays beside it.
 * Days are calendar days as the secretary typed them, never instants.
 */
import { getCalendarDayParts, resolveDisplayDate } from '@/features/_shared/landing/calendarDate';

export interface DateBlock {
  /** "February" over "5–6", or stacked ranges such as ["Feb 27 – Mar 1"]. */
  month: string | null;
  days: string | null;
  ranges: string[];
  year: string;
  /** "Friday and Saturday"; "Friday to Monday"; "2 weekends". */
  weekdays: string;
  /** The whole thing in words, for a screen reader. */
  label: string;
}

interface Day {
  time: number;
  year: number;
  date: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function toDay(value: string | null | undefined): Day | null {
  if (!value) return null;
  const parts = getCalendarDayParts(value);
  const date = parts
    ? new Date(Date.UTC(parts.year, parts.month - 1, parts.day))
    : resolveDisplayDate(value).date;
  const time = date.getTime();
  return Number.isNaN(time) ? null : { time, year: date.getUTCFullYear(), date };
}

const format = (day: Day, options: Intl.DateTimeFormatOptions) =>
  day.date.toLocaleDateString('en-US', { timeZone: 'UTC', ...options });

/** Consecutive days grouped into runs: two weekends are two runs. */
function runs(days: Day[]): Array<[Day, Day]> {
  const out: Array<[Day, Day]> = [];
  for (const day of days) {
    const last = out[out.length - 1];
    if (last && day.time - last[1].time <= DAY_MS) last[1] = day;
    else out.push([day, day]);
  }
  return out;
}

function rangeText([from, to]: [Day, Day], month: 'short' | 'long'): string {
  const start = `${format(from, { month })} ${from.date.getUTCDate()}`;
  if (from.time === to.time) return start;
  if (from.date.getUTCMonth() === to.date.getUTCMonth()) return `${start}–${to.date.getUTCDate()}`;
  return `${start} – ${format(to, { month })} ${to.date.getUTCDate()}`;
}

export function buildDateBlock(
  trialDates: ReadonlyArray<string | null | undefined>,
  startDate: string | null | undefined,
  endDate: string | null | undefined
): DateBlock | null {
  let values = trialDates.filter((value): value is string => Boolean(value));
  if (values.length === 0) {
    // No dated trials: the show's own first and last day, read as one run.
    const from = toDay(startDate);
    const to = toDay(endDate) ?? from;
    if (!from || !to) return null;
    values = [];
    for (let time = from.time; time <= to.time && values.length < 366; time += DAY_MS) {
      values.push(new Date(time).toISOString().slice(0, 10));
    }
  }
  const unique = new Map<number, Day>();
  for (const value of values) {
    const day = toDay(value);
    if (day) unique.set(day.time, day);
  }
  const days = [...unique.values()].sort((a, b) => a.time - b.time);
  const first = days[0];
  const last = days[days.length - 1];
  if (!first || !last) return null;

  const grouped = runs(days);
  const sameMonth = grouped.length === 1 && first.date.getUTCMonth() === last.date.getUTCMonth();
  const year = first.year === last.year ? String(first.year) : `${first.year}–${last.year}`;
  const names = [...new Set(days.map(day => format(day, { weekday: 'long' })))];
  const weekdays =
    grouped.length > 1
      ? `${days.length} dates`
      : days.length > 2
        ? `${format(first, { weekday: 'long' })} to ${format(last, { weekday: 'long' })}`
        : names.join(' and ');

  return {
    month: sameMonth ? format(first, { month: 'long' }) : null,
    days: sameMonth
      ? first.time === last.time
        ? String(first.date.getUTCDate())
        : `${first.date.getUTCDate()}–${last.date.getUTCDate()}`
      : null,
    ranges: sameMonth ? [] : grouped.map(run => rangeText(run, 'short')),
    year,
    weekdays,
    label: `${grouped.map(run => rangeText(run, 'long')).join(' and ')}, ${year}`,
  };
}
