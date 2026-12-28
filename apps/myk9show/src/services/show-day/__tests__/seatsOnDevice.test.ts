import { describe, expect, it } from 'vitest';
import type { ReplicatedClass, ReplicatedEntry } from '@/services/replication';

import { seatsTakenOnDevice, trialSpotsLeftOnDevice } from '../seatsOnDevice';

const classes = [
  { id: 'a', trialId: 't1' },
  { id: 'b', trial_id: 't1' },
  { id: 'gone', trialId: 't1', deletedAt: 'x' },
  { id: 'other', trialId: 't2' },
] as unknown as ReplicatedClass[];
const entries = [
  { classId: 'a', entryStatus: 'confirmed' },
  { class_id: 'b', entry_status: 'pending-payment' },
  { classId: 'a', entryStatus: 'moved' },
  { classId: 'a', entryStatus: 'confirmed', deletedAt: 'x' },
  { classId: 'gone', entryStatus: 'confirmed' },
  { classId: 'other', entryStatus: 'confirmed' },
] as unknown as ReplicatedEntry[];

describe('seatsTakenOnDevice', () => {
  it('counts seat-holding entries and changes saved offline, in the asked classes only', () => {
    expect(seatsTakenOnDevice(['a'], entries, ['a', 'b', 'a'])).toBe(3);
    expect(seatsTakenOnDevice(['b'], entries, [])).toBe(1);
  });
});

describe('trialSpotsLeftOnDevice (MYK9-3672)', () => {
  it("counts every live class of the trial, and no other trial's", () => {
    const trial = { id: 't1', maxTotalEntries: 7 };
    expect(trialSpotsLeftOnDevice(trial, classes, entries, ['b', 'other'])).toBe(4);
  });

  it('never goes below zero', () => {
    expect(trialSpotsLeftOnDevice({ id: 't1', maxTotalEntries: 1 }, classes, entries, [])).toBe(0);
  });

  it('has no answer without a limit', () => {
    expect(trialSpotsLeftOnDevice({ id: 't1' }, classes, entries, [])).toBeNull();
    expect(
      trialSpotsLeftOnDevice({ id: 't1', maxTotalEntries: 0 }, classes, entries, [])
    ).toBeNull();
  });
});
