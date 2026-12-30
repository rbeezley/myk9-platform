import { describe, expect, it } from 'vitest';

import { findRunOutOffers } from '../runOutOffers';
import { summarizeWaitlistWaiting } from '../waitlistWaiting';
import type { WaitlistSpots } from '../waitlistSpots';

const runOut = findRunOutOffers([
  { id: 'x1', classId: 'c1', status: 'expired', offeredAt: '2026-11-01' },
]);
const spots = {
  unknown: false,
  rows: [{ classId: 'c2', className: 'Interior Novice A', trialId: 't1', nextInLine: null }],
} as unknown as WaitlistSpots;
const base = {
  runOut,
  classNameById: new Map([['c1', 'Buried Novice A']]),
  spots,
  spotsWaitForAPerson: true,
};

// MYK9-3819: a run-out offer cannot be accepted once the show is closed, so it asks for nothing.
describe('summarizeWaitlistWaiting on a closed show', () => {
  it('asks about a run-out offer while the show is open', () => {
    const waiting = summarizeWaitlistWaiting(base);
    expect(waiting.runOut).toEqual([{ classId: 'c1', className: 'Buried Novice A', count: 1 }]);
    expect(waiting.count).toBe(2);
  });

  it('drops the run-out offer once the show is closed, and keeps the rest', () => {
    const waiting = summarizeWaitlistWaiting({ ...base, showClosed: true });
    expect(waiting.runOut).toEqual([]);
    expect(waiting.count).toBe(1);
    expect(waiting.openSpots.map(spot => spot.classId)).toEqual(['c2']);
  });
});
