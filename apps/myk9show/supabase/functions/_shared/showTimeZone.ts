// Deno-free (colocated vitest). The show's time zone and "today" in it, for the
// edge functions that price and gate entries.
//
// MYK9-1198 (owner decision 2026-10-15): "show day" is decided in the SHOW's
// time zone, the same for every exhibitor whatever their device zone. The show's
// zone is its FIRST trial's, chosen exactly as `submit_show_entries` chooses it:
// `ORDER BY t.date NULLS LAST, t.id LIMIT 1`, then COALESCE to America/New_York,
// then an unrecognised zone also falls back to America/New_York. The client's
// Finish Payment recovery (`cartStore.recovery.ts`) applies the same rule.

export const DEFAULT_SHOW_TIME_ZONE = 'America/New_York';

/** The trial columns the rule reads. Embed as `trials(id, date, timezone)`. */
export interface ShowTrialZoneRow {
  id: string;
  date: string | null;
  timezone: string | null;
}

function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** A zone `Intl` accepts, or America/New_York for a missing or invalid one. */
export function resolveShowTimeZone(timeZone: string | null | undefined): string {
  return timeZone && isValidTimeZone(timeZone) ? timeZone : DEFAULT_SHOW_TIME_ZONE;
}

/** The show's zone from its trials: the first by date (undated last), then id. */
export function showTimeZoneFromTrials(
  trials: readonly ShowTrialZoneRow[] | null | undefined
): string {
  const [first] = [...(trials ?? [])].sort((a, b) => {
    if (a.date !== b.date) {
      if (a.date == null) return 1;
      if (b.date == null) return -1;
      return a.date < b.date ? -1 : 1;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return resolveShowTimeZone(first?.timezone);
}

/** The calendar date (`YYYY-MM-DD`) of `instant` in `timeZone`. */
export function calendarDateInTimeZone(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** The zone's UTC offset (ms, east positive) at `epochMs`. */
function offsetMsAt(epochMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(epochMs));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find(p => p.type === type)?.value);
  const wallAsUtc = Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second')
  );
  return wallAsUtc - Math.floor(epochMs / 1000) * 1000;
}

/**
 * The instant of wall-clock `time` (`HH:MM` or `HH:MM:SS`) on `day` (`YYYY-MM-DD`) in
 * `timeZone`, resolved as Postgres resolves `timestamp AT TIME ZONE` (docs Appendix B.1;
 * `private.show_entry_window`, MYK9-2675): a repeated fall-back time takes the offset in
 * effect AFTER the change, a nonexistent spring-forward time the offset in effect BEFORE it.
 * Both are standard time in US zones (not the JavaScript `Date` default, which takes the
 * earlier repeated time). Throws on a malformed day or time.
 */
export function instantInTimeZone(day: string, time: string, timeZone: string): Date {
  const d = DAY_PATTERN.exec(day);
  const t = TIME_PATTERN.exec(time);
  if (!d || !t) throw new Error(`instantInTimeZone: bad day or time (${day} ${time})`);
  const wall = Date.UTC(
    Number(d[1]),
    Number(d[2]) - 1,
    Number(d[3]),
    Number(t[1]),
    Number(t[2]),
    Number(t[3] ?? 0)
  );
  // The offsets a day either side; real zones never change offset twice within that span.
  const before = offsetMsAt(wall - ONE_DAY_MS, timeZone);
  const after = offsetMsAt(wall + ONE_DAY_MS, timeZone);
  const fits = (offset: number) => offsetMsAt(wall - offset, timeZone) === offset;
  if (fits(after)) return new Date(wall - after); // ordinary, or repeated: the later offset
  if (fits(before)) return new Date(wall - before);
  return new Date(wall - before); // nonexistent: the offset before the change
}
