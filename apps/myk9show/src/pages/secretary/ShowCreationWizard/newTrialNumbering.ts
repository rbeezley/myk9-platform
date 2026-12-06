import { parseStoredClockTime } from '@myk9/core';

import { normalizeTimeOfDay } from '@/components/trials/trialDateTime';

/**
 * MYK9-2824: how a trial added to a show is numbered. Both create paths (create show and
 * Add trial) share this, so a new trial can't tie the show's first trial on `display_order`
 * and `trial_number` is a number, not the trial's name.
 */

/** The next `display_order` after the show's existing trials: max + 1, or 1 for a new show. */
export function nextDisplayOrder(
  existingOrders: readonly (string | number | null | undefined)[]
): number {
  let highest = 0;
  for (const order of existingOrders) {
    const value = Number.parseInt(String(order ?? ''), 10);
    if (Number.isFinite(value) && value > highest) highest = value;
  }
  return highest + 1;
}

/**
 * The stored `trial_number` for each new trial: its place in its day, in start-time order
 * (the rule `computeDayTrialNumber` uses), counting on from the highest number the day's
 * existing trials already hold, so a deleted trial never lets a number repeat. A trial with no
 * readable start time goes last, in the order given.
 */
export function dayTrialNumbers(
  newTrials: readonly { date: string; startMinutes: number | null }[],
  existingNumbersByDate: ReadonlyMap<string, readonly number[]>
): string[] {
  const result = new Array<string>(newTrials.length);
  const byDate = new Map<string, number[]>();
  newTrials.forEach((trial, index) => {
    byDate.set(trial.date, [...(byDate.get(trial.date) ?? []), index]);
  });
  for (const [date, indexes] of byDate) {
    const base = Math.max(0, ...(existingNumbersByDate.get(date) ?? []));
    const ranked = [...indexes].sort(
      (a, b) =>
        (newTrials[a]!.startMinutes ?? Number.POSITIVE_INFINITY) -
          (newTrials[b]!.startMinutes ?? Number.POSITIVE_INFINITY) || a - b
    );
    ranked.forEach((trialIndex, rank) => {
      result[trialIndex] = String(base + rank + 1);
    });
  }
  return result;
}

/** A fallback name that repeats no existing trial's: `Trial N`, N counting past every taken name. */
export function fallbackTrialName(position: number, takenNames: ReadonlySet<string>): string {
  let next = position;
  while (takenNames.has(`Trial ${next}`)) next += 1;
  return `Trial ${next}`;
}

/** The wizard trial's typed start time in minutes, or null when it can't be read. */
export function wizardStartMinutes(trial: { startTimeDraft?: string | undefined }): number | null {
  return parseStoredClockTime(normalizeTimeOfDay(trial.startTimeDraft ?? ''));
}
