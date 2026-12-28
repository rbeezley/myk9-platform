/** How full a trial with its own entry limit is, for its bar on Show Desk (MYK9-3672). */
export interface TrialEntryLimit {
  limit: number;
  /** Entries holding a spot, as the server counts them toward the limit (cart holds aside). */
  count: number;
  /** Dogs in line for any class of the trial. */
  waiting: number;
}

interface LimitedClass {
  trial_id: string;
  trial?: { max_total_entries?: number | null } | null;
  accepted_count: number;
  waitlist_count: number;
}

/** One entry per trial that has a limit; a trial without one is left out and gets no bar. */
export function trialEntryLimits(
  classes: readonly LimitedClass[]
): ReadonlyMap<string, TrialEntryLimit> {
  const limits = new Map<string, TrialEntryLimit>();
  for (const cls of classes) {
    const limit = cls.trial?.max_total_entries;
    if (!limit) continue;
    const soFar = limits.get(cls.trial_id);
    limits.set(cls.trial_id, {
      limit,
      count: (soFar?.count ?? 0) + cls.accepted_count,
      waiting: (soFar?.waiting ?? 0) + cls.waitlist_count,
    });
  }
  return limits;
}
