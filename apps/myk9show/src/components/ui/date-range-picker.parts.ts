import { format } from 'date-fns';
import { formatClockTime24, parseStoredClockTime } from '@myk9/core';
import type { PickedEntryMoment } from '@/features/_shared/entryWindowMoment';

/**
 * MYK9-2679: the day clicked (`day` is the calendar's local date, so its local day is the one
 * shown) and the time as typed, as `HH:MM`. Never built from `applyTime`, so a nonexistent
 * spring-forward 2:30 AM stays 02:30 and an evening pick west of UTC keeps its day. A time box
 * that does not hold a time yet keeps the side's shown time.
 */
export function pickedMoment(day: Date, typed: string, shown: string): PickedEntryMoment {
  const minutes = parseStoredClockTime(typed) ?? parseStoredClockTime(shown) ?? 0;
  return { day: format(day, 'yyyy-MM-dd'), time: formatClockTime24(minutes) };
}
