import { describe, expect, it } from 'vitest';
import { day, makeClass, makeRow, toOrders } from '@/test/fixtures/myShowsFixtures';
import type { EntryClass, MyEntry } from './my-entries-types';
import { groupEntriesByShow } from './groupEntriesByShow';
import { buildRecentResults } from './recentResults';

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
  return buildRecentResults(groupEntriesByShow(toOrders(rows, now)), now, seen, reveal);
}

describe('buildRecentResults (MYK9-3294 phase 6)', () => {
  it('lists each dog of the show that just ended with the same result line as the class row', () => {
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
      ['Interior Novice A', { kind: 'not-posted' }],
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

  it('shows nothing during the show, or once the window after it has passed', () => {
    const rows = [dogRow('hazel', 'Hazel', [makeClass(released)])];
    expect(build(rows, new Date('2026-10-25T17:00:00Z'))).toBeNull();
    expect(build(rows, new Date('2026-11-01T17:00:00Z'))).not.toBeNull();
    expect(build(rows, new Date('2026-11-02T17:00:00Z'))).toBeNull();
  });

  it('leaves out withdrawn classes and a cancelled show', () => {
    expect(
      build([
        dogRow('hazel', 'Hazel', [
          makeClass({ ...released, status: 'withdrawn', entryStatusKind: 'withdrawn' }),
        ]),
      ])
    ).toBeNull();
    expect(
      build([dogRow('hazel', 'Hazel', [makeClass(released)], { isShowCancelled: true })])
    ).toBeNull();
  });

  it('picks the show that ended last when two ended in the window', () => {
    const model = build([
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
    expect(model?.showName).toBe('Later Show');
  });
});
