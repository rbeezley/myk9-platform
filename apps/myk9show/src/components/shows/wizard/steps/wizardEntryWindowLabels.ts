import { toLocalDateOnly } from '@/utils/date-format';
import {
  DEFAULT_ENTRY_CLOSE_TIME,
  DEFAULT_ENTRY_OPEN_TIME,
  entryWindowDay,
  formatEntryDay,
  formatEntryMoment,
  normalizeEntryTime,
} from '@/features/_shared/entryWindowMoment';

/**
 * MYK9-2679: Review prints the entry window from the draft's picked day and typed time, the
 * values the save stores, never from a converted `Date` (which reads a `YYYY-MM-DD` day as UTC
 * midnight, the evening before west of UTC). A draft saved before the times existed may still
 * hold an ISO instant; its local day is read.
 */
function draftDay(value: string | null | undefined): string | null {
  return value ? entryWindowDay(toLocalDateOnly(value)) : null;
}

/** "Dec 5", or '' when the draft has no day. */
export function wizardEntryDayLabel(value: string | null | undefined): string {
  return formatEntryDay(draftDay(value), 'monthDay');
}

/** "Dec 5, 2026 at 8:00 AM", or '' when the draft has no day. A missing time is the saved default. */
export function wizardEntryMomentLabel(
  value: string | null | undefined,
  time: string | undefined,
  side: 'open' | 'close'
): string {
  const fallback = side === 'open' ? DEFAULT_ENTRY_OPEN_TIME : DEFAULT_ENTRY_CLOSE_TIME;
  return formatEntryMoment(draftDay(value), normalizeEntryTime(time, fallback), 'short');
}
