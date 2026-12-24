/**
 * MYK9-3463: which of its three states a show is in, the tab the exhibitor's page opens on, and
 * the two things the card before a show says. Pure.
 */
import { getTrialTimezone } from '@/features/registries';
import type { Trial } from '@/components/trials/types/trial.types';
import { formatEntryDate } from '@/lib/format/dates';
import { getEntryStatusKind } from '@/services/entryDisplay/entryDisplaySelectors';
import { formatCountdown } from '@/pages/MyEntriesPage/modules/myShowCountdown';
import { calendarDayInZone } from '@/pages/MyEntriesPage/modules/showPastInZones';

export type ShowPhase = 'before' | 'today' | 'completed';

export interface ShowDays {
  startDate?: string | undefined;
  endDate?: string | undefined;
  status?: string | undefined;
  /** Every zone the trials are held in. */
  timeZones: readonly string[];
  now: Date;
}

const dayOf = (date: string | undefined) => (date ?? '').slice(0, 10);

/** Undefined for a cancelled or undated show: there is nothing true to say about it. */
export function showPhase({
  startDate,
  endDate,
  status,
  timeZones,
  now,
}: ShowDays): ShowPhase | undefined {
  const first = dayOf(startDate);
  if (!first || status === 'cancelled') return undefined;
  const todays = timeZones.map(zone => calendarDayInZone(now, zone));
  // A show is over, or not yet begun, only when every trial's zone says so.
  if (todays.every(today => today < first)) return 'before';
  const last = dayOf(endDate) || first;
  return todays.every(today => today > last) ? 'completed' : 'today';
}

/** The zones of a show's trials; the default zone while none is loaded. */
export function zonesOf(trials: readonly Trial[]): string[] {
  const zones = [...new Set(trials.map(trial => getTrialTimezone(trial)))];
  return zones.length ? zones : [getTrialTimezone(undefined)];
}

/** `showPhase` for a show record, in its trials' zones, as of now. */
export function showPhaseNow(
  show: Pick<ShowDays, 'startDate' | 'endDate' | 'status'> | null | undefined,
  trials: readonly Trial[]
): ShowPhase | undefined {
  return show ? showPhase({ ...show, timeZones: zonesOf(trials), now: new Date() }) : undefined;
}

/**
 * Where the show page opens: a finished show on Results, otherwise My Entries for anyone holding
 * an entry or a place, else the Schedule. A place or offer alone stays on My Entries afterwards.
 */
export function defaultExhibitorTab({
  phase,
  holdsEntry,
  hasEntryHistory,
  hasWaitlistPlace,
}: {
  phase: ShowPhase | undefined;
  holdsEntry: boolean;
  hasEntryHistory: boolean;
  hasWaitlistPlace: boolean;
}): 'my-entries' | 'schedule' | 'results' {
  if (phase === 'completed' && (hasEntryHistory || !hasWaitlistPlace)) return 'results';
  return holdsEntry || hasWaitlistPlace ? 'my-entries' : 'schedule';
}

/**
 * A row the secretary waitlisted is a place in line, not a run: it must not send someone who
 * never ran to Results.
 */
export function entryHistoryFor(
  history: readonly { status: string | null }[],
  hasWaitlistPlace: boolean
): { hasEntryHistory: boolean; hasWaitlistPlace: boolean } {
  const waitlisted = history.filter(row => getEntryStatusKind(row.status) === 'waitlist').length;
  return {
    hasEntryHistory: history.length > waitlisted,
    hasWaitlistPlace: hasWaitlistPlace || waitlisted > 0,
  };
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
