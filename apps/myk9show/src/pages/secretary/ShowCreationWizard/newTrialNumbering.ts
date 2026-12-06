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

/** The new trial's place among the show's trials that day, as the stored `trial_number` text. */
export function dayTrialNumberText(trialsAlreadyOnThatDay: number): string {
  return String(trialsAlreadyOnThatDay + 1);
}

/** A fallback name that repeats no existing trial's: `Trial N`, N counting past every taken name. */
export function fallbackTrialName(position: number, takenNames: ReadonlySet<string>): string {
  let next = position;
  while (takenNames.has(`Trial ${next}`)) next += 1;
  return `Trial ${next}`;
}
