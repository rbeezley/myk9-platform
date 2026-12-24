import { describe, expect, it } from 'vitest';
import { EntryStatus } from '@/types/show-registration-types';
import { day, makeClass, makeRow, toOrders } from '@/test/fixtures/myShowsFixtures';
import type { EntryClass, MyEntry } from './my-entries-types';
import { groupEntriesByShow } from './groupEntriesByShow';
import { buildShowResults, latestResultSummary } from './showResults';

const AFTER = new Date('2026-10-27T17:00:00Z');

const released = {
  isScored: true,
  resultStatus: 'qualified',
  searchTimeSeconds: 52.4,
  finalPlacement: 2,
  classScoredCount: 14,
  resultsReleasedAt: '2026-10-25T22:00:00Z',
  judgeSignedOffAt: '2026-10-25T21:00:00Z',
} satisfies Partial<EntryClass>;

function dogRow(
  dogId: string,
  dogName: string,
  classes: EntryClass[],
  extra: Partial<MyEntry> = {}
) {
  return makeRow({
    id: `e-${dogId}`,
    registrationId: `r-${dogId}`,
    dogId,
    dogName,
    classes,
    ...extra,
  });
}

function build(
  rows: MyEntry[],
  now: Date = AFTER,
  seen: ReadonlySet<string> = new Set(),
  reveal = false
) {
  const [group] = groupEntriesByShow(toOrders(rows, now));
  return group ? buildShowResults(group, seen, reveal) : null;
}

function summary(rows: MyEntry[], seen: ReadonlySet<string> = new Set(), reveal = false) {
  return latestResultSummary(groupEntriesByShow(toOrders(rows, AFTER)), seen, reveal);
}

describe('buildShowResults (MYK9-3433 step 6)', () => {
  it('lists each dog of a past show with the same result line as the class row', () => {
    const model = build([
      dogRow('hazel', 'Hazel', [
        makeClass({ id: 'h1', classId: 'h1', name: 'Container Novice A', ...released }),
        makeClass({ id: 'h2', classId: 'h2', name: 'Interior Novice A' }),
      ]),
    ]);
    expect(model).toMatchObject({
      showId: 'show-heartland',
      showName: 'Heartland Scent Work Classic',
    });
    expect(model?.dogs).toHaveLength(1);
    expect(model?.dogs[0]).toMatchObject({ dogId: 'hazel', dogName: 'Hazel' });
    expect(model?.dogs[0].rows.map(row => [row.className, row.state])).toEqual([
      [
        'Container Novice A',
        { kind: 'result', text: 'Qualified, 0:52.40, 2nd of 14', official: true },
      ],
      // Not scored: the card row's own word.
      ['Interior Novice A', { kind: 'not-run', text: 'not run' }],
    ]);
    expect(model?.dogs[0].rows[0].when).toBe('Sat, Oct 24');
    expect(model?.hasPreliminary).toBe(false);
  });

  it('marks a result the judge has not signed off as preliminary, with no placement', () => {
    const model = build([
      dogRow('hazel', 'Hazel', [
        makeClass({ ...released, resultsReleasedAt: undefined, judgeSignedOffAt: undefined }),
      ]),
    ]);
    const state = model?.dogs[0].rows[0].state;
    expect(state).toMatchObject({ kind: 'result', official: false });
    expect(state?.kind === 'result' && state.text).toBe('Qualified, 0:52.40');
    expect(model?.hasPreliminary).toBe(true);
  });

  it('keeps an unopened released result behind its reveal, and shows it once seen', () => {
    const rows = [dogRow('hazel', 'Hazel', [makeClass(released)])];
    const unseen = build(rows, AFTER, new Set(), true)?.dogs[0].rows[0].state;
    expect(unseen?.kind).toBe('unseen');
    const key = unseen?.kind === 'unseen' ? unseen.model.releaseKey : '';
    expect(build(rows, AFTER, new Set([key]), true)?.dogs[0].rows[0].state.kind).toBe('result');
  });

  it('names the trial only when the show had more than one', () => {
    const model = build([
      dogRow('hazel', 'Hazel', [
        makeClass({
          id: 'a',
          classId: 'a',
          name: 'Container',
          trialName: 'Trial 1',
          trialNumber: 'Trial 1',
        }),
        makeClass({
          id: 'b',
          classId: 'b',
          name: 'Container',
          trialName: 'Trial 2',
          trialNumber: 'Trial 2',
          trialDate: day('2026-10-25'),
        }),
      ]),
    ]);
    expect(model?.dogs[0].rows.map(row => row.when)).toEqual([
      'Trial 1 · Sat, Oct 24',
      'Trial 2 · Sun, Oct 25',
    ]);
  });

  it('lists a withdrawn class by its word, and nothing for a cancelled show', () => {
    expect(
      build([
        dogRow('hazel', 'Hazel', [
          makeClass({ status: 'withdrawn', entryStatusKind: 'withdrawn' }),
        ]),
      ])?.dogs[0]?.rows[0]?.state
    ).toEqual({ kind: 'not-run', text: 'withdrawn' });
    expect(
      build([dogRow('hazel', 'Hazel', [makeClass(released)], { isShowCancelled: true })])
    ).toBeNull();
  });

  it("reveals a second dog's result with that dog's own name and armband", () => {
    const model = build(
      [
        dogRow('ranger', 'Ranger', [makeClass({ id: 'r1', classId: 'k1', ...released })], {
          registrationId: 'r-shared',
          armband: '107',
        }),
        dogRow('willow', 'Willow', [makeClass({ id: 'w1', classId: 'k2', ...released })], {
          registrationId: 'r-shared',
          armband: '100',
        }),
      ],
      AFTER,
      new Set(),
      true
    );
    const willow = model?.dogs.find(dog => dog.dogName === 'Willow');
    const state = willow?.rows[0].state;
    expect(state?.kind === 'unseen' && state.model).toMatchObject({
      dogName: 'Willow',
      armband: '100',
    });
  });

  it('never reads a wait-list place or an entry still under review as a result', () => {
    const rows = build([
      dogRow('hazel', 'Hazel', [
        makeClass({ id: 'w', classId: 'w', entryStatus: EntryStatus.WAITLIST }),
        makeClass({ id: 'p', classId: 'p', entryStatus: EntryStatus.PENDING }),
      ]),
    ])?.dogs[0]?.rows;
    expect(rows?.map(row => row.state.kind)).toEqual(['not-run', 'not-run']);
  });

  it('shows a recorded outcome over the entry lifecycle, and never counts it as a run', () => {
    const rows = [
      dogRow('hazel', 'Hazel', [
        makeClass({
          id: 'x',
          classId: 'x',
          status: 'withdrawn',
          entryStatusKind: 'withdrawn',
          resultStatus: 'excused',
        }),
        makeClass({ id: 'a', classId: 'a', resultStatus: 'absent' }),
        makeClass({ id: 'q', classId: 'q', ...released }),
      ]),
    ];
    const states = build(rows)?.dogs[0]?.rows.map(row => row.state);
    expect(states?.[0]).toEqual({ kind: 'not-run', text: 'EX' });
    expect(states?.[1]?.kind).toBe('not-run');
    expect(summary(rows)).toBe('Heartland Scent Work Classic, Hazel qualified in 1 of 1');
  });
});

describe('latestResultSummary (MYK9-3433 step 6)', () => {
  it('reads the show that ended last', () => {
    const line = summary([
      dogRow('hazel', 'Hazel', [makeClass(released)]),
      dogRow('bear', 'Bear', [makeClass({ ...released, trialDate: day('2026-10-26') })], {
        id: 'e-later',
        registrationId: 'r-later',
        showId: 'show-later',
        showName: 'Later Show',
        showDate: day('2026-10-26'),
        showEndDate: day('2026-10-26'),
      }),
    ]);
    expect(line).toBe('Later Show, Bear qualified in 1 of 1');
  });
  it('skips a newer show where no class ran, keeping the earlier one', () => {
    const line = summary([
      dogRow('hazel', 'Hazel', [makeClass(released)]),
      dogRow(
        'bear',
        'Bear',
        [
          makeClass({
            trialDate: day('2026-10-26'),
            status: 'withdrawn',
            entryStatusKind: 'withdrawn',
          }),
        ],
        {
          id: 'e-later',
          registrationId: 'r-later',
          showId: 'show-later',
          showName: 'Later Show',
          showDate: day('2026-10-26'),
          showEndDate: day('2026-10-26'),
        }
      ),
    ]);
    expect(line).toBe('Heartland Scent Work Classic, Hazel qualified in 1 of 1');
  });

  it('counts qualifying results per dog, among posted ones only', () => {
    expect(
      summary([
        dogRow('willow', 'Willow', [
          makeClass({ id: 'a', classId: 'a', ...released }),
          makeClass({ id: 'b', classId: 'b', ...released, resultStatus: 'nq' }),
          makeClass({ id: 'c', classId: 'c', ...released }),
          makeClass({ id: 'd', classId: 'd' }),
        ]),
      ])
    ).toBe('Heartland Scent Work Classic, Willow qualified in 2 of 3');
  });

  it('says results are not posted yet before any is', () => {
    expect(summary([dogRow('willow', 'Willow', [makeClass({ isScored: true })])])).toBe(
      'Heartland Scent Work Classic, results not posted yet'
    );
  });

  it('never spoils a result still behind its reveal', () => {
    expect(summary([dogRow('willow', 'Willow', [makeClass(released)])], new Set(), true)).toBe(
      'Heartland Scent Work Classic, results to open'
    );
  });

  it('says nothing when no past show had a class run', () => {
    expect(
      summary([
        dogRow('hazel', 'Hazel', [
          makeClass({ status: 'withdrawn', entryStatusKind: 'withdrawn' }),
        ]),
      ])
    ).toBeNull();
  });

  it('says the count is preliminary while a counted result is not final', () => {
    expect(
      summary([
        dogRow('willow', 'Willow', [
          makeClass({ ...released, resultsReleasedAt: undefined, judgeSignedOffAt: undefined }),
        ]),
      ])
    ).toBe('Heartland Scent Work Classic, Willow qualified in 1 of 1 (preliminary)');
  });
});

describe('buildShowResults, classes that did not run (MYK9-3433 step 6)', () => {
  it('lists a withdrawn or unresolved class beside the results, in its own words', () => {
    const model = build([
      dogRow('hazel', 'Hazel', [
        makeClass({ id: 'h1', classId: 'h1', name: 'Container Novice A', ...released }),
        makeClass({
          id: 'h2',
          classId: 'h2',
          name: 'Interior Novice A',
          status: 'withdrawn',
          entryStatusKind: 'withdrawn',
        }),
        makeClass({
          id: 'h3',
          classId: 'h3',
          name: 'Exterior Novice A',
          entryStatus: EntryStatus.PENDING,
        }),
        makeClass({
          id: 'h4',
          classId: 'h4',
          name: 'Buried Novice A',
          entryStatus: EntryStatus.WAITLIST,
        }),
      ]),
    ]);
    const rows = model?.dogs[0]?.rows ?? [];
    expect(rows.map(row => row.state)).toEqual([
      expect.objectContaining({ kind: 'result' }),
      { kind: 'not-run', text: 'withdrawn' },
      // An entry that never got in keeps its own state, not "not run".
      { kind: 'not-run', text: 'review incomplete' },
      { kind: 'not-run', text: 'waitlisted' },
    ]);
  });

  it('carries the recorded faults, and none when there were none', () => {
    const rows =
      build([
        dogRow('hazel', 'Hazel', [
          makeClass({ id: 'f1', classId: 'f1', ...released, totalFaults: 2 }),
          makeClass({ id: 'f2', classId: 'f2', ...released, totalFaults: 0 }),
        ]),
      ])?.dogs[0]?.rows ?? [];
    expect(rows.map(row => row.faults)).toEqual([2, undefined]);
  });

  it('keeps an opened result card on the row', () => {
    const rows = [dogRow('hazel', 'Hazel', [makeClass(released)])];
    const unseen = build(rows, AFTER, new Set(), true)?.dogs[0]?.rows[0]?.state;
    const key = unseen?.kind === 'unseen' ? unseen.model.releaseKey : '';
    const seen = build(rows, AFTER, new Set([key]), true)?.dogs[0]?.rows[0]?.state;
    expect(seen?.kind === 'result' && seen.model?.releaseKey).toBe(key);
  });
});
