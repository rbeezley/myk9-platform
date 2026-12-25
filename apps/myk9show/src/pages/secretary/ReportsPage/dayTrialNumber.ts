import { parseStoredClockTime } from '@myk9/core';
import type { DbTrial } from '@/types/database-mappings';

// TrialEditPanel's "Trial Number" field is a dedicated `type="number" min={1}
// max={10}` input, distinct from the trial's free-text `name`. A wide margin
// above that cap still excludes anything that looks like an AKC-style event
// number (e.g. `2026123401`) landing in `trial_number` from the show-creation
// RPC path, which defaults it to the trial's name rather than a sequence.
const EXPLICIT_TRIAL_NUMBER_MAX = 20;

/** The stored `trial_number` as a sequence number, or undefined when it isn't one (a name, an event number). */
export function parseExplicitTrialNumber(stored: string | null | undefined): number | undefined {
  const raw = stored?.trim();
  if (!raw || !/^\d+$/.test(raw)) return undefined;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1 || value > EXPLICIT_TRIAL_NUMBER_MAX) {
    return undefined;
  }
  return value;
}

type SortKey = readonly [number, number, string];

function sortKeyFor(trial: DbTrial): SortKey {
  const minutes =
    parseStoredClockTime(trial.planned_start_time) ??
    parseStoredClockTime(trial.actual_start_time) ??
    Number.POSITIVE_INFINITY;
  return [minutes, trial.display_order ?? 0, trial.created_at ?? ''];
}

function compareSortKeys(a: SortKey, b: SortKey): number {
  return a[0] - b[0] || a[1] - b[1] || a[2].localeCompare(b[2]);
}

function sortKeysEqual(a: SortKey, b: SortKey): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

/** Each trial's typed number, only when every one of them has a clean, distinct one. */
function explicitDayNumbers(sameDay: readonly DbTrial[]): Map<string, number> | undefined {
  const byId = new Map<string, number>();
  for (const trial of sameDay) {
    const value = parseExplicitTrialNumber(trial.trial_number);
    if (value !== undefined) byId.set(trial.id, value);
  }
  return byId.size === sameDay.length && new Set(byId.values()).size === sameDay.length
    ? byId
    : undefined;
}

/**
 * A show's trials by date, then within a day by the same two tiers
 * `computeDayTrialNumber` uses. Ties keep their input order (MYK9-3515).
 */
export function sortTrialsInDayOrder(trials: readonly DbTrial[]): DbTrial[] {
  const days = new Map<string, DbTrial[]>();
  for (const trial of trials) {
    const date = trial.date ?? '';
    days.set(date, [...(days.get(date) ?? []), trial]);
  }
  return [...days.keys()].sort().flatMap(date => {
    const sameDay = days.get(date)!;
    if (sameDay.length <= 1) return sameDay;
    const numbers = explicitDayNumbers(sameDay);
    return [...sameDay].sort((a, b) =>
      numbers
        ? numbers.get(a.id)! - numbers.get(b.id)!
        : compareSortKeys(sortKeyFor(a), sortKeyFor(b))
    );
  });
}

/**
 * This trial's 1-based position among trials sharing its calendar day in the
 * show. Undefined when the day has only one trial, or when the position
 * can't be determined without guessing (MYK9-827: a UKC trial report must
 * tick the box for its own trial).
 *
 * Two-tier rule:
 * 1. If every same-day trial carries a clean, pairwise-distinct explicit
 *    number (see `parseExplicitTrialNumber`), use it directly -- it's what the
 *    secretary typed into "Trial Number", not a guess.
 * 2. Otherwise derive the position from start time, then `display_order`
 *    (the field the show-creation wizard sets to creation sequence), then
 *    `created_at`. A same-day trial that still ties another on every one of
 *    those keys (e.g. both `display_order` 0 or null, no start time set)
 *    returns undefined rather than falling back to an arbitrary UUID compare.
 */
export function computeDayTrialNumber(trial: DbTrial, allTrials: DbTrial[]): number | undefined {
  const sameDay = allTrials.filter(t => t.date === trial.date);
  if (sameDay.length <= 1) return undefined;

  const numbers = explicitDayNumbers(sameDay);
  if (numbers) return numbers.get(trial.id);

  const sorted = [...sameDay].sort((a, b) => compareSortKeys(sortKeyFor(a), sortKeyFor(b)));
  const position = sorted.findIndex(t => t.id === trial.id);
  if (position < 0) return undefined;

  const thisKey = sortKeyFor(sorted[position]);
  const tiedWithPrev = position > 0 && sortKeysEqual(sortKeyFor(sorted[position - 1]), thisKey);
  const tiedWithNext =
    position < sorted.length - 1 && sortKeysEqual(sortKeyFor(sorted[position + 1]), thisKey);
  if (tiedWithPrev || tiedWithNext) return undefined;

  return position + 1;
}
