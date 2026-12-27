import { describe, expect, it } from 'vitest';
import { countOfflineEntry } from './offlineCapacityOverride';

const calculateOfflineCapacityOverrides = (input: Parameters<typeof countOfflineEntry>[0]) =>
  countOfflineEntry(input).overrides;

const classes = [
  { id: 'class-1', trialId: 'trial-1', maxEntries: 10 },
  { id: 'class-2', trialId: 'trial-1', maxEntries: 10 },
];
const trials = [{ id: 'trial-1', date: '2026-07-13' }];
const assignments = [
  {
    classId: 'class-1',
    personId: 'judge-1',
    status: 'confirmed',
    dayCapacityOverride: 2,
  },
  {
    classId: 'class-2',
    personId: 'judge-1',
    status: 'confirmed',
    dayCapacityOverride: 2,
  },
];

describe('calculateOfflineCapacityOverrides', () => {
  it('marks a class full using every authoritative capacity-consuming status', () => {
    const overrides = calculateOfflineCapacityOverrides({
      selections: [{ key: 'dog-1|class-1', classId: 'class-1' }],
      classes: [{ ...classes[0], maxEntries: 1 }],
      trials,
      assignments: [],
      entries: [{ classId: 'class-1', entryStatus: 'submitted' }],
      defaultJudgeDayCapacity: 125,
    });

    expect(overrides['dog-1|class-1']).toBe(true);
  });

  // MYK9-2846: a waitlisted entry keeps its spot, offline as on the server.
  it('counts a waitlisted entry as holding its spot', () => {
    const overrides = calculateOfflineCapacityOverrides({
      selections: [{ key: 'dog-1|class-1', classId: 'class-1' }],
      classes: [{ ...classes[0], maxEntries: 1 }],
      trials,
      assignments: [],
      entries: [{ classId: 'class-1', entryStatus: 'waitlisted' }],
      defaultJudgeDayCapacity: 125,
    });

    expect(overrides['dog-1|class-1']).toBe(true);
  });

  it('marks a class with room overridden when its shared judge-day is full', () => {
    const overrides = calculateOfflineCapacityOverrides({
      selections: [{ key: 'dog-1|class-1', classId: 'class-1' }],
      classes,
      trials,
      assignments,
      entries: [
        { classId: 'class-1', entryStatus: 'confirmed' },
        { classId: 'class-2', entryStatus: 'paid' },
      ],
      defaultJudgeDayCapacity: 125,
    });

    expect(overrides['dog-1|class-1']).toBe(true);
  });

  // MYK9-3666: as show_entry_total_reached does on the server.
  it.each([
    ['at', 2, true],
    ['below', 3, false],
    ['with no', undefined, false],
  ])(
    '%s the show total, a class with room of its own reads full: %#',
    (_l, maxTotalEntries, full) => {
      const overrides = calculateOfflineCapacityOverrides({
        selections: [{ key: 'dog-1|class-1', classId: 'class-1' }],
        classes: [...classes, { id: 'other-show', trialId: 'trial-9' }],
        trials,
        assignments: [],
        entries: [
          { classId: 'class-1', entryStatus: 'confirmed' },
          { classId: 'class-2', entryStatus: 'paid' },
          { classId: 'class-2', entryStatus: 'withdrawn' },
          { classId: 'removed-class', entryStatus: 'paid' },
          { classId: 'other-show', entryStatus: 'paid' },
        ],
        defaultJudgeDayCapacity: 125,
        maxTotalEntries,
      });

      expect(overrides['dog-1|class-1']).toBe(full);
    }
  );

  it('the entries of one save use up the show total between them', () => {
    const overrides = calculateOfflineCapacityOverrides({
      selections: [
        { key: 'a', classId: 'class-1' },
        { key: 'b', classId: 'class-2' },
      ],
      classes,
      trials,
      assignments: [],
      entries: [],
      defaultJudgeDayCapacity: 125,
      maxTotalEntries: 1,
    });

    expect(overrides).toEqual({ a: false, b: true });
  });

  it('does not mark an available class or count inactive entries', () => {
    const overrides = calculateOfflineCapacityOverrides({
      selections: [{ key: 'dog-1|class-1', classId: 'class-1' }],
      classes,
      trials,
      assignments,
      entries: [{ classId: 'class-1', entryStatus: 'withdrawn' }],
      defaultJudgeDayCapacity: 2,
    });

    expect(overrides['dog-1|class-1']).toBe(false);
  });

  it('marks only the later selection when a batch consumes the final class spot', () => {
    const overrides = calculateOfflineCapacityOverrides({
      selections: [
        { key: 'dog-1|class-1', classId: 'class-1' },
        { key: 'dog-2|class-1', classId: 'class-1' },
      ],
      classes: [{ ...classes[0], maxEntries: 1 }],
      trials,
      assignments: [],
      entries: [],
      defaultJudgeDayCapacity: 125,
    });

    expect(overrides).toEqual({
      'dog-1|class-1': false,
      'dog-2|class-1': true,
    });
  });

  it('marks only the later selection when a batch consumes the final judge-day spot', () => {
    const overrides = calculateOfflineCapacityOverrides({
      selections: [
        { key: 'dog-1|class-1', classId: 'class-1' },
        { key: 'dog-2|class-2', classId: 'class-2' },
      ],
      classes,
      trials,
      assignments: assignments.map(assignment => ({
        ...assignment,
        dayCapacityOverride: 1,
      })),
      entries: [],
      defaultJudgeDayCapacity: 125,
    });

    expect(overrides).toEqual({
      'dog-1|class-1': false,
      'dog-2|class-2': true,
    });
  });

  it('ignores capacity overrides on unconfirmed judge assignments', () => {
    const overrides = calculateOfflineCapacityOverrides({
      selections: [{ key: 'dog-1|class-1', classId: 'class-1' }],
      classes,
      trials,
      assignments: [
        ...assignments.map(assignment => ({ ...assignment, dayCapacityOverride: null })),
        {
          classId: 'class-1',
          personId: 'judge-1',
          status: 'pending',
          dayCapacityOverride: 1,
        },
      ],
      entries: [{ classId: 'class-2', entryStatus: 'confirmed' }],
      defaultJudgeDayCapacity: 2,
    });

    expect(overrides['dog-1|class-1']).toBe(false);
  });

  // MYK9-3666: the class step and the save list the lines in their own order.
  it('counts lines chosen over the limit last, whatever order they come in', () => {
    const counts = {
      classes: [{ id: 'class-1', trialId: 'trial-1', maxEntries: 1 }],
      trials,
      assignments: [],
      entries: [],
      defaultJudgeDayCapacity: 125,
    };
    const chosen = { key: 'chosen', classId: 'class-1', overLimitChosen: true };
    const plain = { key: 'plain', classId: 'class-1' };
    for (const selections of [
      [chosen, plain],
      [plain, chosen],
    ]) {
      expect(countOfflineEntry({ ...counts, selections }).overrides).toEqual({
        plain: false,
        chosen: true,
      });
    }
  });

  it('says a class is full once this entry takes its last spot', () => {
    const counts = {
      classes: [{ id: 'class-1', trialId: 'trial-1', maxEntries: 1 }],
      trials,
      assignments: [],
      entries: [],
      defaultJudgeDayCapacity: 125,
    };
    expect(countOfflineEntry({ ...counts, selections: [] }).isFull('class-1')).toBe(false);
    expect(
      countOfflineEntry({ ...counts, selections: [{ key: 'a', classId: 'class-1' }] }).isFull(
        'class-1'
      )
    ).toBe(true);
  });

  it.each([
    ['at', 2, true],
    ['below', 3, false],
    ['with no', undefined, false],
  ])(
    '%s its trial limit, a class with room of its own reads full: %# (MYK9-3672)',
    (_l, maxTotalEntries, full) => {
      const overrides = calculateOfflineCapacityOverrides({
        selections: [{ key: 'dog-1|class-1', classId: 'class-1' }],
        classes: [...classes, { id: 'class-3', trialId: 'trial-2' }],
        trials: [
          { ...trials[0]!, maxTotalEntries },
          { id: 'trial-2', date: '2026-07-13' },
        ],
        assignments: [],
        entries: [
          { classId: 'class-1', entryStatus: 'confirmed' },
          { classId: 'class-2', entryStatus: 'paid' },
          { classId: 'class-2', entryStatus: 'withdrawn' },
          { classId: 'class-3', entryStatus: 'paid' },
        ],
        defaultJudgeDayCapacity: 125,
      });

      expect(overrides['dog-1|class-1']).toBe(full);
    }
  );
});
