import { describe, it, expect } from 'vitest';
import { pastClassStatusLabel } from './pastClassStatus';

// 2026-12-23 03:00 UTC is still Dec 22 in Los Angeles and already Dec 23 in London.
const now = new Date('2026-12-23T03:00:00Z');
const past = { trialDate: '2026-12-21', trialTimezone: 'America/Chicago' };

describe('pastClassStatusLabel', () => {
  it.each(['upcoming', 'Upcoming', 'Scheduled', 'scheduled', 'setup', 'start_time', 'pending'])(
    'replaces the not-started status %s on a past day',
    status => {
      expect(pastClassStatusLabel({ status, ...past }, now)).toBe('Awaiting results');
    }
  );

  it.each(['In Progress', 'in_progress', 'Completed', 'Cancelled', 'cancelled'])(
    'leaves %s alone',
    status => {
      expect(pastClassStatusLabel({ status, ...past }, now)).toBeUndefined();
    }
  );

  it("decides the day in the trial's own zone", () => {
    const input = { status: 'Scheduled', trialDate: '2026-12-22' };
    expect(
      pastClassStatusLabel({ ...input, trialTimezone: 'America/Los_Angeles' }, now)
    ).toBeUndefined();
    expect(pastClassStatusLabel({ ...input, trialTimezone: 'Europe/London' }, now)).toBe(
      'Awaiting results'
    );
  });

  it('makes no claim for an undated class or a day still ahead', () => {
    const zone = { status: 'Scheduled', trialTimezone: 'America/Chicago' };
    expect(pastClassStatusLabel({ ...zone, trialDate: '' }, now)).toBeUndefined();
    expect(pastClassStatusLabel({ ...zone, trialDate: '2026-12-24' }, now)).toBeUndefined();
  });
});
