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
  /** The zone the trials are held in. */
  timeZone: string;
  now: Date;
}

const dayOf = (date: string | undefined) => (date ?? '').slice(0, 10);

/** Undefined for a cancelled or undated show: there is nothing true to say about it. */
export function showPhase({
  startDate,
  endDate,
  status,
  timeZone,
  now,
}: ShowDays): ShowPhase | undefined {
  const first = dayOf(startDate);
  if (!first || status === 'cancelled') return undefined;
  const today = calendarDayInZone(now, timeZone);
  if (today < first) return 'before';
  return today > (dayOf(endDate) || first) ? 'completed' : 'today';
}

/** `showPhase` for a show record, in its first trial's zone, as of now. */
export function showPhaseNow(
  show: Pick<ShowDays, 'startDate' | 'endDate' | 'status'> | null | undefined,
  trial: Parameters<typeof getTrialTimezone>[0]
): ShowPhase | undefined {
  return show
    ? showPhase({ ...show, timeZone: getTrialTimezone(trial), now: new Date() })
    : undefined;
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

export function runCountLine(entries: readonly EnrichedShowEntry[] | null): string | null {
  const count = entries?.length;
  return count ? `${count} ${count === 1 ? 'run' : 'runs'}` : null;
}

export function entryCloseLine(canEnter: boolean, closeDate: string | undefined): string | null {
  const date = dayOf(closeDate);
  return canEnter && date ? `Entries close ${formatEntryDate(date)}` : null;
}

/** The dog is in: not pending, waiting, withdrawn or moved. */
const IN_THE_CLASS: ReadonlySet<string> = new Set(['accepted', 'move_up_requested']);

/** Today's accepted runs that carry no check-in yet, soonest first. */
export function notCheckedInToday(
  entries: readonly EnrichedShowEntry[],
  timeZone: string,
  now: Date
): EnrichedShowEntry[] {
  const today = calendarDayInZone(now, timeZone);
  return entries.filter(
    entry =>
      entry.trialDate === today &&
      IN_THE_CLASS.has(getEntryStatusKind(entry.entryStatus)) &&
      (!entry.checkInStatus || entry.checkInStatus === 'no-status') &&
      !entry.hasResult &&
      !entry.didNotCompete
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
