/**
 * The random id a signed-out device is counted under (MYK9-3351).
 *
 * INTENT: nothing identifies a person. The id is made up here, tied to no account, and replaced
 * each day, so it cannot follow a device over time. It is shared by the tabs of one browser so two
 * tabs count once. No storage or no random source means the device is simply not counted.
 *
 * The day turns at 3 AM Central: for a few minutes the old and new ids are both counted, so the
 * change belongs at a quiet hour, not in the evening.
 */
import { calendarDateInTimeZone } from '@/utils/calendarDate';
import { shiftDay } from './presenceDay';

export const SIGNED_OUT_DEVICE_KEY = 'myk9:signed-out-device';

/** By the Central clock, not elapsed hours, so it stays 3 AM across daylight-saving changes. */
function idDay(now: Date): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Chicago',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(now)
  );
  const day = calendarDateInTimeZone(now, 'America/Chicago');
  return hour < 3 ? shiftDay(day, -1) : day;
}

export function signedOutDeviceId(now: Date = new Date()): string | null {
  const day = idDay(now);
  try {
    const stored = window.localStorage.getItem(SIGNED_OUT_DEVICE_KEY);
    if (stored?.startsWith(`${day} `)) return stored.slice(day.length + 1);
    const id = crypto.randomUUID();
    window.localStorage.setItem(SIGNED_OUT_DEVICE_KEY, `${day} ${id}`);
    return id;
  } catch {
    return null;
  }
}
