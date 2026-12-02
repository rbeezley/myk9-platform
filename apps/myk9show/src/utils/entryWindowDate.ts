import { getTrialTimezone } from '@/features/registries';
import { formatDateLocal, parseLocalDateString } from '@/utils/dateLocal';
import { calendarDateInTimeZone } from '@/utils/calendarDate';

export interface EntryWindowTrial {
  id?: string | null | undefined;
  date?: string | null | undefined;
  timezone?: string | null | undefined;
}

function parseCalendarDate(value?: string | null): Date | undefined {
  if (!value) return undefined;
  const datePart = value.split(/[T ]/)[0] ?? value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return undefined;
  const parsed = parseLocalDateString(datePart);
  if (!parsed) return undefined;
  const [year, month, day] = datePart.split('-').map(Number);
  return parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === day
    ? parsed
    : undefined;
}

function compareTrialOrder(a: EntryWindowTrial, b: EntryWindowTrial): number {
  const aDate = parseCalendarDate(a.date) ? (a.date ?? null) : null;
  const bDate = parseCalendarDate(b.date) ? (b.date ?? null) : null;
  if (aDate && bDate && aDate !== bDate) return aDate.localeCompare(bDate);
  if (aDate && !bDate) return -1;
  if (!aDate && bDate) return 1;
  return (a.id ?? '').localeCompare(b.id ?? '');
}

export function getEntryWindowTimezone(trials?: readonly EntryWindowTrial[] | null): string {
  if (!trials || trials.length === 0) return getTrialTimezone(undefined);
  const primaryTrial = [...trials].sort(compareTrialOrder)[0];
  return getTrialTimezone(primaryTrial);
}

export function currentEntryWindowDate(
  today: string | undefined,
  timeZone: string | undefined
): Date | undefined {
  if (today) return parseCalendarDate(today);
  const dateOnly = timeZone
    ? calendarDateInTimeZone(new Date(), timeZone)
    : formatDateLocal(new Date());
  return parseCalendarDate(dateOnly);
}

/**
 * The zone a show's entry window is read in, from everything known about the show: the zone
 * stamped on it, else its own joined trials, else `fallbackTrials` (the landing's trial list).
 * The first two are what `getEntryStatus` uses, so a cold visit whose landing trial list is
 * still empty does not read an Eastern window for a Pacific show (MYK9-2686).
 */
export function resolveShowEntryWindowZone(
  show:
    | {
        entryWindowTimeZone?: string | null | undefined;
        trials?: readonly EntryWindowTrial[] | null | undefined;
      }
    | null
    | undefined,
  fallbackTrials?: readonly EntryWindowTrial[] | null
): string {
  if (show?.entryWindowTimeZone) return show.entryWindowTimeZone;
  if (show?.trials && show.trials.length > 0) return getEntryWindowTimezone(show.trials);
  return getEntryWindowTimezone(fallbackTrials);
}
