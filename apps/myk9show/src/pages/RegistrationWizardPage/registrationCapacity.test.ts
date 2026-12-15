import { describe, expect, it } from 'vitest';
import { getRegistrationCapacityState } from './registrationCapacity';

const selection = {
  dogId: 'dog-1',
  trialId: 'trial-1',
  selectedClasses: [{ classId: 'open' }, { classId: 'waitlist' }, { classId: 'entered' }],
};

describe('getRegistrationCapacityState', () => {
  it('separates open, full/wait-list, and full/blocked selections', () => {
    const state = getRegistrationCapacityState(
      [selection],
      [
        {
          classId: 'open',
          className: 'Open',
          element: null,
          level: 'Open',
          section: null,
          status: 'upcoming',
          hasStarted: false,
          trialId: 'trial-1',
          trialName: 'Trial',
          trialDate: '2026-09-01',
          entryLimit: 10,
          currentEntries: 1,
          spotsAvailable: 9,
          waitlistCount: 0,
          isFull: false,
          hasWaitlist: false,
          allowsWaitlist: true,
          judgeId: null,
          judgeDayFull: false,
          judgeDayAvailable: 9,
        },
        {
          classId: 'waitlist',
          className: 'Full Waitlist',
          element: null,
          level: 'Open',
          section: null,
          status: 'upcoming',
          hasStarted: false,
          trialId: 'trial-1',
          trialName: 'Trial',
          trialDate: '2026-09-01',
          entryLimit: 1,
          currentEntries: 1,
          spotsAvailable: 0,
          waitlistCount: 2,
          isFull: true,
          hasWaitlist: true,
          allowsWaitlist: true,
          judgeId: null,
          judgeDayFull: false,
          judgeDayAvailable: 0,
        },
        {
          classId: 'entered',
          className: 'Full Closed',
          element: null,
          level: 'Open',
          section: null,
          status: 'upcoming',
          hasStarted: false,
          trialId: 'trial-1',
          trialName: 'Trial',
          trialDate: '2026-09-01',
          entryLimit: 1,
          currentEntries: 1,
          spotsAvailable: 0,
          waitlistCount: 0,
          isFull: true,
          hasWaitlist: false,
          allowsWaitlist: false,
          judgeId: null,
          judgeDayFull: false,
          judgeDayAvailable: 0,
        },
      ],
      new Set(['dog-1'])
    );

    expect(state.waitlistClassIds).toEqual(new Set(['waitlist']));
    expect(state.blockedClassIds).toEqual(new Set(['entered']));
    expect(state.unknownClassIds).toEqual(new Set());
    // MYK9-2673: an open class is selected too, so this is a mixed cart.
    expect(state.waitlistOnly).toBe(false);
  });

  it('keeps recovered selections unresolved until their class data returns', () => {
    const state = getRegistrationCapacityState([selection], [], new Set(['dog-1']));

    expect(state.unknownClassIds).toEqual(new Set(['open', 'waitlist', 'entered']));
    expect(state.waitlistClassIds).toEqual(new Set());
  });

  it('ignores capacity for a dog that was deselected after draft recovery', () => {
    const state = getRegistrationCapacityState(
      [
        { dogId: 'removed-dog', trialId: 'trial-1', selectedClasses: [{ classId: 'entered' }] },
        { dogId: 'dog-1', trialId: 'trial-1', selectedClasses: [{ classId: 'open' }] },
      ],
      [
        {
          classId: 'entered',
          className: 'Full Closed',
          element: null,
          level: 'Open',
          section: null,
          status: 'upcoming',
          hasStarted: false,
          trialId: 'trial-1',
          trialName: 'Trial',
          trialDate: '2026-09-01',
          entryLimit: 1,
          currentEntries: 1,
          spotsAvailable: 0,
          waitlistCount: 0,
          isFull: true,
          hasWaitlist: false,
          allowsWaitlist: false,
          judgeId: null,
          judgeDayFull: false,
          judgeDayAvailable: 0,
        },
        {
          classId: 'open',
          className: 'Open',
          element: null,
          level: 'Open',
          section: null,
          status: 'upcoming',
          hasStarted: false,
          trialId: 'trial-1',
          trialName: 'Trial',
          trialDate: '2026-09-01',
          entryLimit: 10,
          currentEntries: 1,
          spotsAvailable: 9,
          waitlistCount: 0,
          isFull: false,
          hasWaitlist: false,
          allowsWaitlist: true,
          judgeId: null,
          judgeDayFull: false,
          judgeDayAvailable: 9,
        },
      ],
      new Set(['dog-1'])
    );

    expect(state.blockedClassIds).toEqual(new Set());
    expect(state.unknownClassIds).toEqual(new Set());
  });

  it('marks a selection whose every class is a waitlist request as waitlist-only (MYK9-2673)', () => {
    const fullWaitlist = {
      classId: 'waitlist',
      className: 'Full Waitlist',
      element: null,
      level: 'Open',
      section: null,
      status: 'upcoming',
      hasStarted: false,
      trialId: 'trial-1',
      trialName: 'Trial',
      trialDate: '2026-09-01',
      entryLimit: 1,
      currentEntries: 1,
      spotsAvailable: 0,
      waitlistCount: 0,
      isFull: true,
      hasWaitlist: false,
      allowsWaitlist: true,
      judgeId: null,
      judgeDayFull: false,
      judgeDayAvailable: 0,
    };
    const state = getRegistrationCapacityState(
      [{ dogId: 'dog-1', trialId: 'trial-1', selectedClasses: [{ classId: 'waitlist' }] }],
      [fullWaitlist],
      new Set(['dog-1'])
    );
    expect(state.waitlistOnly).toBe(true);

    const empty = getRegistrationCapacityState([], [fullWaitlist], new Set(['dog-1']));
    expect(empty.waitlistOnly).toBe(false);
  });

  // MYK9-3045: a random-draw show takes a request for any class, full or not.
  it('neither waitlists nor blocks a full class in a random-draw show', () => {
    const full = {
      classId: 'waitlist',
      status: 'upcoming' as const,
      hasStarted: false,
      className: 'Full',
      element: null,
      level: 'Open',
      section: null,
      trialId: 'trial-1',
      trialName: 'Trial',
      trialDate: '2026-09-01',
      entryLimit: 1,
      currentEntries: 1,
      spotsAvailable: 0,
      waitlistCount: 0,
      isFull: true,
      hasWaitlist: false,
      allowsWaitlist: false,
      judgeId: null,
      judgeDayFull: false,
      judgeDayAvailable: 0,
    };
    const state = getRegistrationCapacityState(
      [{ dogId: 'dog-1', trialId: 'trial-1', selectedClasses: [{ classId: 'waitlist' }] }],
      [full],
      new Set(['dog-1']),
      true
    );
    expect(state.blockedClassIds.size).toBe(0);
    expect(state.waitlistClassIds.size).toBe(0);
    expect(state.waitlistOnly).toBe(false);
  });
});
