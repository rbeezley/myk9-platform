/**
 * MYK9-3463: the one card above the exhibitor's tabs. Which of the three states a show is in, and
 * what that state can truthfully say. Pure, and read only from what the page already holds: the
 * exhibitor's own entry rows, the show's classes and trials, and their own masked results. A count
 * with anything unresolved behind it is left out.
 */
import { getTrialTimezone } from '@/features/registries';
import { buildScheduleResult } from '@/hooks/scheduleEntryResult';
import type { OwnShowResult } from '@/features/at-show/myAtShowEntryDetails.helpers';
import type { SyncableShowEntry } from '@/store/entry-store-types';
import type { Trial } from '@/components/trials/types/trial.types';
import type { ClassInfo } from '@/components/shows/tabs/classInfo';
import { parseStoredClockTime } from '@myk9/core';
import { zonedTimeToUtcDate } from '@/features/lifecycle-emails/schedule';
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

export function daysUntil(startDate: string, timeZone: string, now: Date): string | null {
  const toUtc = (day: string) => Date.parse(`${day}T00:00:00Z`);
  const days = Math.round(
    (toUtc(dayOf(startDate)) - toUtc(calendarDayInZone(now, timeZone))) / 86_400_000
  );
  return formatCountdown(days);
}

/** The dog is in: not pending, waiting, withdrawn or moved. Includes checked in and already run. */
const IN_THE_CLASS: ReadonlySet<string> = new Set([
  'accepted',
  'move_up_requested',
  'in_ring',
  'completed',
]);

/** A run the exhibitor holds: accepted, and not pulled or deleted. */
export function isHeldRun(entry: SyncableShowEntry): boolean {
  return (
    IN_THE_CLASS.has(getEntryStatusKind(entry.status)) &&
    entry.checkInStatus !== 'pulled' &&
    !entry.deletedAt
  );
}

export function runCountLine(entries: readonly SyncableShowEntry[] | null): string | null {
  const count = entries?.filter(isHeldRun).length;
  return count ? `${count} ${count === 1 ? 'run' : 'runs'}` : null;
}

export function entryCloseLine(canEnter: boolean, closeDate: string | undefined): string | null {
  const date = dayOf(closeDate);
  return canEnter && date ? `Entries close ${formatEntryDate(date)}` : null;
}

export interface TodayRuns {
  total: number;
  /** Not checked in and not yet run, soonest first. */
  unchecked: SyncableShowEntry[];
}

/** The instant a class starts, in its trial's zone; untimed classes sort last. */
function startInstant(day: string, time: string, timeZone: string): number {
  const at = parseStoredClockTime(time);
  if (at === null) return Number.MAX_SAFE_INTEGER;
  const [year, month, date] = day.split('-').map(Number);
  return zonedTimeToUtcDate(
    {
      year: year!,
      month: month!,
      day: date!,
      hour: Math.floor(at / 60),
      minute: at % 60,
      second: 0,
      millisecond: 0,
    },
    timeZone
  ).getTime();
}

/**
 * Today's held runs, each on its own trial's day. Null when any held run's class or trial has not
 * loaded: a partial count would read as fact.
 */
export function todayRuns(
  entries: readonly SyncableShowEntry[],
  classes: readonly ClassInfo[],
  trials: readonly Trial[],
  now: Date
): TodayRuns | null {
  const classById = new Map(classes.map(cls => [cls.id, cls]));
  const trialById = new Map(trials.map(trial => [trial.id, trial]));
  const today: { entry: SyncableShowEntry; starts: number }[] = [];
  for (const entry of entries.filter(isHeldRun)) {
    const cls = classById.get(entry.classId);
    const trial = cls ? trialById.get(cls.trialId) : undefined;
    const day = dayOf(trial?.trialDate);
    if (!cls || !trial || !day) return null;
    const zone = getTrialTimezone(trial);
    if (day === calendarDayInZone(now, zone)) {
      today.push({ entry, starts: startInstant(day, cls.time, zone) });
    }
  }
  today.sort((a, b) => a.starts - b.starts);
  const unchecked = today
    .map(run => run.entry)
    .filter(
      entry =>
        (!entry.checkInStatus || entry.checkInStatus === 'no-status') &&
        !entry.isFinished &&
        // At the gate, in the ring or done by the entry's own status.
        !['in_ring', 'completed'].includes(getEntryStatusKind(entry.status))
    );
  return { total: today.length, unchecked };
}

/** "2 of 3 runs qualified · 1 placement", from released results only; null with none. */
export function qualifiedLine(
  entries: readonly SyncableShowEntry[],
  results: ReadonlyMap<string, OwnShowResult>
): string | null {
  const runs = entries.flatMap(entry => {
    const own = results.get(entry.id);
    if (own?.resultStatus === 'absent' || own?.resultStatus === 'withdrawn') return [];
    // The mapping "Your results" reads for an exhibitor, so the two count alike.
    const result = buildScheduleResult(
      false,
      undefined,
      own,
      { resultsReleasedAt: null, judgeSignedOffAt: null },
      { checkInStatus: entry.checkInStatus, entryStatus: entry.status }
    );
    return result?.isReleased && entry.checkInStatus !== 'pulled' ? [result] : [];
  });
  if (runs.length === 0) return null;
  const qualified = runs.filter(run => run.qualified).length;
  const placed = runs.filter(run => run.qualified && (run.placement ?? 0) > 0).length;
  const line = `${qualified} of ${runs.length} ${runs.length === 1 ? 'run' : 'runs'} qualified`;
  return placed ? `${line} · ${placed} ${placed === 1 ? 'placement' : 'placements'}` : line;
}
