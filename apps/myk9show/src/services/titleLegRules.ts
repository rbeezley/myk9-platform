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

/** `trials.trial_number` is text: "1" or "Trial 1". NaN when there is none. */
function trialNumberOf(leg: QualifyingLeg): number {
  return Number.parseInt(leg.trial_number?.match(/\d+/)?.[0] ?? '', 10);
}

/** Oldest first; myK9 results arrive newest first, so two trials of one day need their number. */
export function byTrialOrder(a: QualifyingLeg, b: QualifyingLeg): number {
  return (
    a.trial_date.localeCompare(b.trial_date) || (trialNumberOf(a) || 0) - (trialNumberOf(b) || 0)
  );
}

/**
 * Whether a leg came from a trial after the one `done` came from. Two trials on one day are
 * ordered only when both runs were scored in myK9 at the same show; otherwise the day must be later.
 */
export function isLaterTrial(leg: QualifyingLeg, done: QualifyingLeg): boolean {
  if (leg.trial_date !== done.trial_date) return leg.trial_date > done.trial_date;
  return showDayKey(leg) === showDayKey(done) && trialNumberOf(leg) > trialNumberOf(done);
}

export function latestLeg(legs: QualifyingLeg[]): QualifyingLeg | undefined {
  return legs.reduce<QualifyingLeg | undefined>(
    (latest, leg) => (!latest || isLaterTrial(leg, latest) ? leg : latest),
    undefined
  );
}

/**
 * MYK9-3391: a UKC champion or grand champion leg is a B section pass from a trial after the
 * earlier title was completed (Nosework rulebook Ch. 5 §5 and §6). `earlierTitle` is the pass
 * that completed it, null while it is unearned, undefined when the title needs none.
 */
export function countsTowardChampion(
  leg: QualifyingLeg,
  earlierTitle: QualifyingLeg | null | undefined
): boolean {
  if (leg.section?.trim().toUpperCase() !== 'B') return false;
  if (earlierTitle === undefined) return true;
  return earlierTitle !== null && isLaterTrial(leg, earlierTitle);
}

/**
 * MYK9-3388: each element needs its own share of the legs; extras in one element never make up
 * for another.
 */
export function countLegsByElement(
  title: { required_legs: number; required_elements: string[] },
  legsFor: (element: string) => QualifyingLeg[]
): { matchingLegs: QualifyingLeg[]; elementProgress: ElementLegProgress[] } {
  const required = Math.ceil(title.required_legs / title.required_elements.length);
  const matchingLegs: QualifyingLeg[] = [];
  const elementProgress = title.required_elements.map(element => {
    const counted = legsFor(element).slice(0, required);
    matchingLegs.push(...counted);
    return { element, earned: counted.length, required };
  });
  matchingLegs.sort(byTrialOrder);
  return { matchingLegs, elementProgress };
}
