/**
 * MYK9-3463: what the card before a show says, and whether it is still before the show. Pure.
 */
import { getTrialTimezone } from '@/features/registries';
import type { Trial } from '@/components/trials/types/trial.types';
import { formatEntryDate } from '@/lib/format/dates';
import { formatCountdown } from '@/pages/MyEntriesPage/modules/myShowCountdown';
import { calendarDayInZone } from '@/pages/MyEntriesPage/modules/showPastInZones';

const dayOf = (date: string | undefined) => (date ?? '').slice(0, 10);

/** Every zone the trials are held in. */
export function zonesOf(trials: readonly Trial[]): string[] {
  return [...new Set(trials.map(trial => getTrialTimezone(trial)))];
}

/** Only when every trial's zone says so. Never for a cancelled or undated show. */
export function isBeforeShow({
  startDate,
  status,
  timeZones,
  now,
}: {
  startDate?: string | undefined;
  status?: string | undefined;
  timeZones: readonly string[];
  now: Date;
}): boolean {
  const first = dayOf(startDate);
  if (!first || status === 'cancelled' || !timeZones.length) return false;
  return timeZones.every(zone => calendarDayInZone(now, zone) < first);
}

/** Counted in the trial zone furthest ahead, so the nearest day any trial reckons. */
export function daysUntil(
  startDate: string,
  timeZones: readonly string[],
  now: Date
): string | null {
  const toUtc = (day: string) => Date.parse(`${day}T00:00:00Z`);
  const today = Math.max(...timeZones.map(zone => toUtc(calendarDayInZone(now, zone))));
  const days = Math.round((toUtc(dayOf(startDate)) - today) / 86_400_000);
  return formatCountdown(days);
}

export function entryCloseLine(canEnter: boolean, closeDate: string | undefined): string | null {
  const date = dayOf(closeDate);
  return canEnter && date ? `Entries close ${formatEntryDate(date)}` : null;
}
