/**
 * MYK9-2644: a show that takes no day-of-show entries (shows.accepts_day_of_entries = false)
 * still lets its secretary key a late mail-in at the desk after entries close. That entry is
 * recorded and priced as a PRE-entry (`submit_show_entries`, `showTakesDayOfEntryNow`), so the
 * desk is told so and confirms before it is saved. This is the one test for "does that apply":
 * the wizard's Next gate and the Payment step both read it.
 */

import { currentCalendarDate, utcCalendarDate } from '@/features/_shared/isDayOfShowEntry';

export const PRE_ENTRY_ONLY_LATE_ENTRY_NOTICE =
  'This show takes no day-of entries. Entries have closed, so this entry is recorded and priced as a pre-entry.';

export const PRE_ENTRY_ONLY_LATE_ENTRY_CONFIRM = 'Record this entry as a pre-entry';

export const PRE_ENTRY_ONLY_LATE_ENTRY_REQUIRED =
  'This show takes no day-of entries. Confirm you are recording this late entry as a pre-entry to continue.';

export function isPreEntryOnlyLateEntry(
  show:
    | { acceptsDayOfEntries?: boolean | undefined; entryCloseDate?: string | null | undefined }
    | undefined,
  timeZone?: string | null | undefined,
  now: Date = new Date()
): boolean {
  if (!show || show.acceptsDayOfEntries !== false) return false;
  const closeDay = utcCalendarDate(show.entryCloseDate);
  return closeDay !== undefined && currentCalendarDate(now, timeZone) > closeDay;
}
