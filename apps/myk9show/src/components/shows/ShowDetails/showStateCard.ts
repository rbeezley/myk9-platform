/**
 * MYK9-3463: the one card above the exhibitor's tabs. Which of the three states a show is in, and
 * what that state can truthfully say. Pure; a count with unread data behind it is left out.
 */
import { getTrialTimezone } from '@/features/registries';
import type { EnrichedShowEntry } from '@/hooks/useShowEntriesForUser';
import { formatEntryDate } from '@/lib/format/dates';
import { getEntryStatusKind } from '@/services/entryDisplay/entryDisplaySelectors';
import { formatCountdown } from '@/pages/MyEntriesPage/modules/myShowCountdown';
import { calendarDayInZone } from '@/pages/MyEntriesPage/modules/showPastInZones';
import { isPosted, placementOf } from '../tabs/showResults/postedRuns';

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

type Trial = Parameters<typeof getTrialTimezone>[0];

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

export function daysUntil(startDate: string, timeZone: string, now: Date): string | null {
  const toUtc = (day: string) => Date.parse(`${day}T00:00:00Z`);
  const days = Math.round(
    (toUtc(dayOf(startDate)) - toUtc(calendarDayInZone(now, timeZone))) / 86_400_000
  );
  return formatCountdown(days);
}

/** The dog is in: not pending, waiting, withdrawn or moved. */
const IN_THE_CLASS: ReadonlySet<string> = new Set(['accepted', 'move_up_requested']);

/** A run the exhibitor holds: accepted, and not pulled or recorded as not run. */
export function isHeldRun(entry: EnrichedShowEntry): boolean {
  return (
    IN_THE_CLASS.has(getEntryStatusKind(entry.entryStatus)) &&
    entry.checkInStatus !== 'pulled' &&
    !entry.didNotCompete
  );
}

export function runCountLine(entries: readonly EnrichedShowEntry[] | null): string | null {
  const count = entries?.filter(isHeldRun).length;
  return count ? `${count} ${count === 1 ? 'run' : 'runs'}` : null;
}

export function entryCloseLine(canEnter: boolean, closeDate: string | undefined): string | null {
  const date = dayOf(closeDate);
  return canEnter && date ? `Entries close ${formatEntryDate(date)}` : null;
}

/**
 * Today's held runs that carry no check-in and have not run, soonest first. "Today" is each
 * trial's own day. A finished run is finished whether or not its result is released.
 */
export function notCheckedInToday(
  entries: readonly EnrichedShowEntry[],
  trials: readonly (Trial & { id: string })[],
  now: Date
): EnrichedShowEntry[] {
  const zoneByTrial = new Map(trials.map(trial => [trial.id, getTrialTimezone(trial)]));
  const fallback = zonesOf(trials)[0]!;
  return entries.filter(
    entry =>
      isHeldRun(entry) &&
      entry.trialDate === calendarDayInZone(now, zoneByTrial.get(entry.trialId) ?? fallback) &&
      (!entry.checkInStatus || entry.checkInStatus === 'no-status') &&
      !entry.hasResult &&
      entry.queue?.kind !== 'done'
  );
}

/** "2 of 3 runs qualified · 1 placement", from released results only; null with none. */
export function qualifiedLine(entries: readonly EnrichedShowEntry[]): string | null {
  const runs = entries.filter(isPosted);
  if (runs.length === 0) return null;
  const qualified = runs.filter(entry => entry.result?.qualified).length;
  const placed = runs.filter(entry => placementOf(entry)).length;
  const line = `${qualified} of ${runs.length} ${runs.length === 1 ? 'run' : 'runs'} qualified`;
  return placed ? `${line} · ${placed} ${placed === 1 ? 'placement' : 'placements'}` : line;
}
