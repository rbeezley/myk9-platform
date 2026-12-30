/**
 * MYK9-3130: the placement rule, run on the device. This is a port of the server's
 * `recalculate_class_placements` (latest definition 20261230053700), so a laptop with no internet
 * ranks a class the way the server will when it reconnects. The server stays the final word;
 * `supabase/tests/fixtures/placement-rule/cases.json` runs through both and CI fails if they
 * disagree (placementRuleParity.test.ts and supabase/tests/myk9_3130_placement_rule_parity_test.sql).
 *
 * Pure: no storage, no network, no React.
 */

/** The fields of one dog the rule reads. */
export interface PlacementInput {
  /** Sorts last of all, so equal dogs always rank the same way (the server's `id ASC`). */
  id: string;
  /** `entries.result_status`. */
  status: string | null;
  scored: boolean | null;
  deleted?: boolean;
  /** Pulled or withdrawn while holding a score (`isRibbonHeld`): ranked, but not placed. */
  held?: boolean;
  faults: number | null;
  points: number | null;
  /** Seconds. */
  time: number | null;
  /** The recorded coin flip order, 1 = won. */
  tiebreak: number | null;
}

export interface PlacementOptions {
  /** Nationals rank by points (most first); every other show by faults (fewest first). */
  isNationals: boolean;
  /** A timed discipline never ranks a Qualified with no time. */
  timed: boolean;
}

export type PlacementTie = 'unresolved' | 'shared';

export interface PlacedEntry {
  placement: number | null;
  tie: PlacementTie | null;
}

/** The scent sports, by the same token the server's `private.trial_type_is_timed` reads. */
const TIMED_TRIAL_TOKENS: ReadonlySet<string> = new Set([
  'scentwork',
  'scentworknationals',
  'nosework',
  'scentdetection',
  'akcscentwork',
  'ukcnosework',
  'ascascentdetection',
]);

export function isTimedTrialType(trialType: string | null | undefined): boolean {
  if (!trialType) return false;
  return TIMED_TRIAL_TOKENS.has(trialType.toLowerCase().replace(/[^a-z0-9]/g, ''));
}

/**
 * MYK9-3790: a dog pulled or withdrawn after it was scored keeps its place in the order, so the
 * dogs behind do not move up, but gets no placement until it is put back.
 */
export function isRibbonHeld(
  checkInStatus: string | null | undefined,
  entryStatus: string | null | undefined
): boolean {
  return checkInStatus === 'pulled' || entryStatus === 'scratched' || entryStatus === 'withdrawn';
}

/** Last place in the ribbons; a tie within it is settled by a coin flip. */
const RIBBON_PLACES = 4;

function isEligible(entry: PlacementInput, options: PlacementOptions): boolean {
  return (
    entry.deleted !== true &&
    entry.scored === true &&
    entry.status === 'qualified' &&
    (!options.timed || (entry.time !== null && entry.time > 0))
  );
}

/** Ascending with nulls last (the server's `ASC NULLS LAST`). */
function ascNullsLast(a: number | null, b: number | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

/** Descending with nulls last (the server's `DESC NULLS LAST`). */
function descNullsLast(a: number | null, b: number | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

interface Keyed {
  entry: PlacementInput;
  points: number | null;
  faults: number | null;
  time: number | null;
}

function compareKeys(a: Keyed, b: Keyed): number {
  return (
    descNullsLast(a.points, b.points) ||
    ascNullsLast(a.faults, b.faults) ||
    ascNullsLast(a.time, b.time)
  );
}

function compareRows(a: Keyed, b: Keyed): number {
  return (
    compareKeys(a, b) ||
    ascNullsLast(a.entry.tiebreak, b.entry.tiebreak) ||
    (a.entry.id < b.entry.id ? -1 : a.entry.id > b.entry.id ? 1 : 0)
  );
}

/**
 * Placements for one class. Every input gets an answer: a dog that is not ranked (absent,
 * excused, not qualified, deleted, a Qualified with no time in a timed class) is
 * `{ placement: null, tie: null }`. A `held` dog is ranked and keeps its tie mark, with a null
 * placement.
 *
 * A tie is dogs with the same points or faults AND the same time. Within 1st-4th the tied dogs
 * are placed one after another in the recorded coin flip order and marked `unresolved` until
 * every dog of the group has a distinct flip. Below 4th they share the competition rank and are
 * marked `shared`.
 */
export function rankClass(
  entries: readonly PlacementInput[],
  options: PlacementOptions
): Map<string, PlacedEntry> {
  const result = new Map<string, PlacedEntry>();
  const ranked: Keyed[] = [];
  for (const entry of entries) {
    result.set(entry.id, { placement: null, tie: null });
    if (!isEligible(entry, options)) continue;
    ranked.push({
      entry,
      points: options.isNationals ? entry.points : null,
      faults: options.isNationals ? null : entry.faults,
      time: entry.time,
    });
  }
  ranked.sort(compareRows);

  // Dogs with equal ranking keys are adjacent after the sort.
  let groupStart = 0;
  while (groupStart < ranked.length) {
    const first = ranked[groupStart] as Keyed;
    let groupEnd = groupStart + 1;
    while (groupEnd < ranked.length && compareKeys(first, ranked[groupEnd] as Keyed) === 0) {
      groupEnd += 1;
    }
    const group = ranked.slice(groupStart, groupEnd);
    const competitionRank = groupStart + 1;
    const tied = group.length > 1;
    const flips = group.map(k => k.entry.tiebreak);
    const everyFlipSet = flips.every(flip => flip !== null);
    const aFlipRepeats = flips.some(
      flip => flip !== null && flips.filter(f => f === flip).length > 1
    );
    const unresolved = tied && (!everyFlipSet || aFlipRepeats);

    group.forEach((keyed, offset) => {
      const rowPlace = groupStart + offset + 1;
      let tie: PlacementTie | null = null;
      if (tied) {
        if (competitionRank > RIBBON_PLACES) tie = 'shared';
        else if (unresolved) tie = 'unresolved';
      }
      result.set(keyed.entry.id, {
        placement: keyed.entry.held
          ? null
          : competitionRank <= RIBBON_PLACES
            ? rowPlace
            : competitionRank,
        tie,
      });
    });
    groupStart = groupEnd;
  }
  return result;
}
