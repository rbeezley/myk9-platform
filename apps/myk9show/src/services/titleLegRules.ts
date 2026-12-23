/** Which of a dog's legs may count toward one title, beyond matching its element and level. */
import type { QualifyingLeg } from './titleEngine';

export interface ElementLegProgress {
  element: string;
  earned: number;
  required: number;
}

function showDayKey(leg: QualifyingLeg): string {
  return `${leg.trial_date}::${leg.show_name.trim().toLowerCase()}`;
}

/** A hand entry that repeats a run myK9 already scored at that show on that day is not a second leg. */
export function dropRepeatedHandEntries(legs: QualifyingLeg[]): QualifyingLeg[] {
  const scoredDays = new Set(legs.filter(l => l.source === 'platform').map(showDayKey));
  return legs.filter(leg => leg.source !== 'manual' || !scoredDays.has(showDayKey(leg)));
}

/**
 * MYK9-3387: keep one pass from each trial. A platform run names its trial. A hand entry does
 * not, so each one stands for its own trial (a dog runs a class once per trial).
 */
export function onePerTrial(legs: QualifyingLeg[]): QualifyingLeg[] {
  const seenTrials = new Set<string>();
  return dropRepeatedHandEntries(legs).filter(leg => {
    if (leg.source === 'manual') return true;
    const trial = leg.trial_id ?? leg.id;
    if (seenTrials.has(trial)) return false;
    seenTrials.add(trial);
    return true;
  });
}
