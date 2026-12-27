import { describe, expect, it } from 'vitest';
import { trialEntryLimits } from '../trialEntryLimits';

const cls = (trialId: string, limit: number | null, accepted: number, waiting = 0) => ({
  trial_id: trialId,
  trial: { max_total_entries: limit },
  accepted_count: accepted,
  waitlist_count: waiting,
});

describe('trialEntryLimits (MYK9-3672)', () => {
  it("adds up a limited trial's classes and leaves out a trial with no limit", () => {
    const limits = trialEntryLimits([
      cls('t1', 60, 41, 1),
      cls('t1', 60, 19, 2),
      cls('t2', null, 30, 4),
    ]);
    expect([...limits]).toEqual([['t1', { limit: 60, count: 60, waiting: 3 }]]);
  });
});
