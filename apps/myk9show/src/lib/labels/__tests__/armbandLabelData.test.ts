import {
  prepareArmbandLabelItems,
  filterEntries,
  selectArmbandLabelEntries,
} from '../armbandLabelData';
import type { ArmbandLabelEntry } from '../armbandLabelTypes';

const entries: ArmbandLabelEntry[] = [
  {
    id: '1',
    dogId: 'dog-1',
    trialId: 'trial-1',
    classId: 'class-1',
    calendarDay: '2025-06-11',
    armband: 101,
    callName: 'Storm',
    breed: 'Beagle',
    handler: 'Jane Doe',
    trialDate: '6/11/2025',
    isDayOfShow: false,
  },
  {
    id: '2',
    dogId: 'dog-2',
    trialId: 'trial-1',
    classId: 'class-1',
    calendarDay: '2025-06-11',
    armband: 102,
    callName: 'Jewels',
    breed: 'Beagle',
    handler: 'Bob Smith',
    trialDate: '6/11/2025',
    isDayOfShow: false,
  },
  {
    id: '3',
    dogId: 'dog-3',
    trialId: 'trial-2',
    classId: 'class-3',
    calendarDay: '2025-06-12',
    armband: 201,
    callName: 'Crash',
    breed: 'Beagle',
    handler: 'Sue Lee',
    trialDate: '6/12/2025',
    isDayOfShow: true,
  },
];

describe('filterEntries', () => {
  it('returns early entries only', () => {
    const result = filterEntries(entries, {
      earlyEntries: true,
      dayOfShowEntries: false,
    });
    expect(result).toHaveLength(2);
    expect(result.every(e => !e.isDayOfShow)).toBe(true);
  });

  it('returns day-of-show entries only', () => {
    const result = filterEntries(entries, {
      earlyEntries: false,
      dayOfShowEntries: true,
    });
    expect(result).toHaveLength(1);
    expect(result[0].callName).toBe('Crash');
  });

  it('returns both when both checked', () => {
    const result = filterEntries(entries, {
      earlyEntries: true,
      dayOfShowEntries: true,
    });
    expect(result).toHaveLength(3);
  });

  it('returns empty when neither checked', () => {
    const result = filterEntries(entries, {
      earlyEntries: false,
      dayOfShowEntries: false,
    });
    expect(result).toHaveLength(0);
  });

  it('filters to specific armband number', () => {
    const result = filterEntries(entries, {
      earlyEntries: true,
      dayOfShowEntries: true,
      specificArmbands: [[102, 102]],
    });
    expect(result).toHaveLength(1);
    expect(result[0].callName).toBe('Jewels');
  });

  it('filters to a list and a range of armbands', () => {
    const result = filterEntries(entries, {
      earlyEntries: true,
      dayOfShowEntries: true,
      specificArmbands: [
        [101, 101],
        [200, 250],
      ],
    });
    expect(result.map(e => e.armband).sort()).toEqual([101, 201]);
  });

  it('prints listed armbands whether or not Early or Day of Show is ticked', () => {
    const result = filterEntries(entries, {
      earlyEntries: false,
      dayOfShowEntries: false,
      specificArmbands: [
        [101, 101],
        [201, 201],
      ],
    });
    expect(result.map(e => e.armband).sort()).toEqual([101, 201]);
  });
});

describe('prepareArmbandLabelItems', () => {
  it('sorts by armband number ascending', () => {
    const items = prepareArmbandLabelItems(entries);
    expect(items[0].armband).toBe(101);
    expect(items[1].armband).toBe(102);
    expect(items[2].armband).toBe(201);
  });

  it('picks the same entry per dog and day whatever order the rows arrive in', () => {
    const entry = (id: string, handler: string): ArmbandLabelEntry => ({
      id,
      dogId: 'dog-1',
      trialId: 't1',
      classId: `class-${id}`,
      calendarDay: '2025-06-11',
      armband: 101,
      callName: 'Storm',
      breed: 'Beagle',
      handler,
      trialDate: '6/11/2025',
      isDayOfShow: false,
    });
    const rows = [entry('b', 'Bob'), entry('a', 'Jane')];
    const scope = { kind: 'show' as const, showId: 'show-1' };
    expect(selectArmbandLabelEntries(rows, scope)[0].handler).toBe('Jane');
    expect(selectArmbandLabelEntries([...rows].reverse(), scope)[0].handler).toBe('Jane');
  });

  it('carries the breed through to the printed item', () => {
    expect(prepareArmbandLabelItems(entries).every(item => item.breed === 'Beagle')).toBe(true);
  });
});

describe('selectArmbandLabelEntries', () => {
  it('prints one Armband Label per Dog per Show day across eight Class entries', () => {
    const sameDogEntries: ArmbandLabelEntry[] = Array.from({ length: 8 }, (_, index) => ({
      id: `entry-${index + 1}`,
      dogId: 'dog-1',
      trialId: index < 4 ? 'trial-1' : 'trial-2',
      classId: `class-${index + 1}`,
      calendarDay: '2025-06-11',
      armband: 101,
      callName: 'Storm',
      breed: 'Beagle',
      handler: 'Jane Doe',
      trialDate: '6/11/2025',
      isDayOfShow: false,
    }));

    expect(
      selectArmbandLabelEntries(sameDogEntries, {
        kind: 'show',
        showId: 'show-1',
      })
    ).toHaveLength(1);
  });

  it('prints the same Dog once on each Show day while retaining one Show armband number', () => {
    const twoDayEntries: ArmbandLabelEntry[] = [
      {
        ...entries[0],
        id: 'day-1-a',
        dogId: 'dog-1',
        classId: 'class-1',
        calendarDay: '2025-06-11',
        trialDate: '6/11/2025',
      },
      {
        ...entries[0],
        id: 'day-1-b',
        dogId: 'dog-1',
        classId: 'class-2',
        calendarDay: '2025-06-11',
        trialDate: '6/11/2025',
      },
      {
        ...entries[0],
        id: 'day-2',
        dogId: 'dog-1',
        trialId: 'trial-3',
        classId: 'class-3',
        calendarDay: '2025-06-12',
        trialDate: '6/12/2025',
      },
    ];

    const selected = selectArmbandLabelEntries(twoDayEntries, {
      kind: 'show',
      showId: 'show-1',
    });
    expect(selected).toHaveLength(2);
    expect(selected.map(item => item.armband)).toEqual([101, 101]);
  });

  it('keeps separate Dogs handled by the same person', () => {
    const selected = selectArmbandLabelEntries(
      [
        { ...entries[0], dogId: 'dog-1', handler: 'Jane Doe' },
        { ...entries[1], dogId: 'dog-2', handler: 'Jane Doe' },
      ],
      { kind: 'show', showId: 'show-1' }
    );
    expect(selected.map(item => item.dogId)).toEqual(['dog-1', 'dog-2']);
  });

  describe('leaves out entries the show no longer expects (MYK9-2684)', () => {
    const scope = { kind: 'show' as const, showId: 'show-1' };

    it('prints no label for a withdrawn entry', () => {
      const selected = selectArmbandLabelEntries(
        [{ ...entries[0], id: 'w', entryStatus: 'withdrawn' }, entries[1]],
        scope
      );
      expect(selected.map(item => item.id)).toEqual(['2']);
    });

    it('prints one label from the live entry when the same dog has a withdrawn one that day', () => {
      const selected = selectArmbandLabelEntries(
        [
          // Sorts first by id, so it would win if withdrawn entries were not filtered out.
          { ...entries[0], id: 'a-withdrawn', entryStatus: 'withdrawn', handler: 'Withdrawn' },
          { ...entries[0], id: 'b-live', entryStatus: 'entered', handler: 'Live' },
        ],
        scope
      );
      expect(selected).toHaveLength(1);
      expect(selected[0].id).toBe('b-live');
    });

    it('prints no label for a moved entry or a pulled entry', () => {
      const selected = selectArmbandLabelEntries(
        [
          { ...entries[0], id: 'moved', entryStatus: 'moved' },
          { ...entries[1], id: 'pulled', checkInStatus: 'pulled' },
        ],
        scope
      );
      expect(selected).toEqual([]);
    });
  });

  it('narrows before deduplicating for Trial and Class scope', () => {
    const candidates: ArmbandLabelEntry[] = [
      { ...entries[0], id: 't1-c1', dogId: 'dog-1', trialId: 'trial-1', classId: 'class-1' },
      { ...entries[0], id: 't1-c2', dogId: 'dog-1', trialId: 'trial-1', classId: 'class-2' },
      { ...entries[1], id: 't1-c2-d2', dogId: 'dog-2', trialId: 'trial-1', classId: 'class-2' },
      { ...entries[2], id: 't2-c3', dogId: 'dog-3', trialId: 'trial-2', classId: 'class-3' },
    ];

    expect(
      selectArmbandLabelEntries(candidates, {
        kind: 'trial',
        showId: 'show-1',
        trialId: 'trial-1',
      }).map(item => item.dogId)
    ).toEqual(['dog-1', 'dog-2']);
    expect(
      selectArmbandLabelEntries(candidates, {
        kind: 'class',
        showId: 'show-1',
        trialId: 'trial-1',
        classId: 'class-2',
      }).map(item => item.id)
    ).toEqual(['t1-c2', 't1-c2-d2']);
  });
});
