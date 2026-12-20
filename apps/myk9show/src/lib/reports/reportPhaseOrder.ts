import { calendarDateInTimeZone } from '@/utils/calendarDate';

/**
 * Where a show sits relative to a given day, for the report picker's "Now" label
 * (MYK9-3251: the groups never reorder). `'unknown'` when the show has no usable start date — a
 * show still being built, or a read that has not landed.
 */
export type ShowTimePhase = 'before' | 'during' | 'after' | 'unknown';

const ISO_DATE_PREFIX = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATE_OR_TIMESTAMP =
  /^\d{4}-\d{2}-\d{2}(?:(?:T| )\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)?)?$/;

function isValidDatePrefix(value: string | undefined): value is string {
  if (!value || !ISO_DATE_PREFIX.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function extractValidDatePrefix(value: string | undefined): string | undefined {
  if (!value || !ISO_DATE_OR_TIMESTAMP.test(value)) return undefined;
  const prefix = value.slice(0, 10);
  if (!isValidDatePrefix(prefix)) return undefined;
  if (value === prefix) return prefix;
  return Number.isNaN(new Date(value).getTime()) ? undefined : prefix;
}

/**
 * `YYYY-MM-DD` for a Date, in the configured show timezone when supplied.
 *
 * Deliberately not `toISOString()`, which converts to UTC first: west of
 * Greenwich that turns the evening of show day into the next calendar day, and
 * a secretary closing out at 7pm would watch the During group drop below After.
 * Show dates are stored as plain dates, so the comparison is string-on-string.
 */
function toLocalDateKey(date: Date, timeZone?: string): string {
  if (timeZone) return calendarDateInTimeZone(date, timeZone);
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Is this show upcoming, running, or over on `today`?
 *
 * Both bounds are INCLUSIVE: the first and last day of a show are show days.
 * A missing `endDate` means a one-day show, so the start date is also the end.
 * Only the first 10 characters of each value are compared, so a `date` and a
 * `timestamptz` both read as the calendar day they name. `timeZone` should be
 * the primary trial's entry-window timezone when the caller has that context.
 */
export function resolveShowTimePhase(
  show: { startDate?: string | null; endDate?: string | null } | null | undefined,
  today: Date = new Date(),
  timeZone?: string
): ShowTimePhase {
  const start = extractValidDatePrefix(show?.startDate ?? undefined);
  if (!start) return 'unknown';
  const rawEnd = show?.endDate;
  const end = rawEnd == null || rawEnd === '' ? start : extractValidDatePrefix(rawEnd);
  if (!end) return 'unknown';
  // A malformed range has no trustworthy phase. Without this guard, a date
  // before the start but after an earlier end is incorrectly reported as
  // `after`, which can put the report picker in the wrong operational order.
  if (end < start) return 'unknown';
  if (Number.isNaN(today.getTime())) return 'unknown';
  const now = toLocalDateKey(today, timeZone);
  if (now < start) return 'before';
  if (now > end) return 'after';
  return 'during';
}
