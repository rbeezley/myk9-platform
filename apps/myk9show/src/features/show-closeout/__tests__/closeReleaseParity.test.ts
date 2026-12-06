import { fromAny } from '@total-typescript/shoehorn';
import { describe, expect, it } from 'vitest';

import type { ResultsClassRow } from '@/features/results-tab/buildResultsClassRows';
import type { ResultsClassPhase } from '@/features/results-tab/resultsNextAction';
import { buildCloseoutReadiness } from '@/features/show-workbench/showCloseOutShow';
import { calculateResultsRowsLeft } from '../fromResultsRows';

/**
 * MYK9-2810: the Finish list and the close step read one set of release facts, so for one show
 * they list the same lines with the same counts, and closing records every one of them.
 */

const RELEASED = '2026-11-01T20:00:00Z';

function row(
  id: string,
  phase: ResultsClassPhase,
  releasedAt: string | null,
  overrides: Partial<ResultsClassRow> = {}
): ResultsClassRow {
  return fromAny<ResultsClassRow, unknown>({
    id,
    trialId: 't1',
    phase,
    expectedCount: 4,
    scoredCount: 4,
    releasedAt,
    paperworkAvailable: true,
    judgeSignedOffAt: null,
    takesJudgeSignOff: true,
    state: { classStatus: 'Completed' },
    ...overrides,
  });
}

// One class not posted, one posted but not printed, one printed but missing the judge's initials.
const rows = [
  row('unposted', 'ready-to-release', null),
  row('unprinted', 'released', RELEASED),
  row('uninitialed', 'needs-initials', RELEASED),
];
const trials = [{ id: 't1', registryId: 'AKC' }];
const submissions = [{ status: 'sent' }];

describe('the close step reads the Finish list release data', () => {
  const finish = calculateResultsRowsLeft(rows, trials, { submissions });
  const close = buildCloseoutReadiness({
    classes: rows.map(r => ({
      id: r.id,
      trialId: 't1',
      status: 'completed',
      entryCount: 4,
      scoredCount: 4,
    })),
    trials,
    entries: [],
    incidents: { reportableCount: 0, urgentCount: 0 },
    submissions,
    resultsRows: rows,
  });
  const pick = (lines: readonly { key: string; count: number | null }[]) =>
    lines
      .filter(line => ['unreleased', 'to-print', 'akc-judge-initials'].includes(line.key))
      .map(line => ({ key: line.key, count: line.count }));

  it('lists the unposted, unprinted and uninitialed lines with the Finish list counts', () => {
    const open = finish.lines.filter(line => line.open === true);
    expect(pick(open)).toEqual([
      { key: 'unreleased', count: 1 },
      { key: 'to-print', count: 1 },
      { key: 'akc-judge-initials', count: 1 },
    ]);
    expect(pick(close.openLines)).toEqual(pick(open));
  });

  it('warns about the unposted, unprinted and uninitialed classes', () => {
    expect(close.concerns).toEqual(
      expect.arrayContaining([
        '1 class is not posted yet.',
        '1 class has results to print.',
        "1 class needs judge's initials.",
      ])
    );
  });

  it('records every open Finish line in what the close step saves', () => {
    const openKeys = finish.lines.filter(line => line.open === true).map(line => line.key);
    expect(close.openLines.map(line => line.key)).toEqual(openKeys);
  });
});

describe('close step lines and counts equal the Finish list by construction', () => {
  const cancelled = (id: string) =>
    row(id, 'cancelled', null, { expectedCount: 0, scoredCount: 0 });
  const withoutUnknown = (lines: readonly { key: string; count: number | null }[]) =>
    lines.filter(line => line.key !== 'release-unknown');
  const cases: [string, ResultsClassRow[], boolean][] = [
    ['the three open lines', rows, false],
    [
      'a cancelled class beside an unposted one',
      [cancelled('c'), row('u', 'ready-to-release', null)],
      false,
    ],
    [
      'a class with no release record',
      [row('n', 'release-unknown', null), row('u', 'ready-to-release', null)],
      true,
    ],
    [
      'an unreadable print history',
      [
        row('p', 'released', RELEASED, { paperworkAvailable: false }),
        row('s', 'needs-initials', RELEASED, { paperworkAvailable: false }),
      ],
      true,
    ],
  ];

  it.each(cases)('%s', (_name, set, unknown) => {
    const finish = calculateResultsRowsLeft(set, trials, { submissions });
    const close = buildCloseoutReadiness({
      classes: set.map(r => ({
        id: r.id,
        trialId: 't1',
        status: 'completed',
        entryCount: 4,
        scoredCount: 4,
      })),
      trials,
      entries: [],
      incidents: { reportableCount: 0, urgentCount: 0 },
      submissions,
      resultsRows: set,
    });
    const expected = finish.lines
      .filter(line => line.open === true)
      .map(line => ({ key: line.key, count: line.count }));
    expect(withoutUnknown(close.openLines)).toEqual(expected);
    expect(close.openLines.some(line => line.key === 'release-unknown')).toBe(unknown);
    expect(close.concernItems.some(item => item.kind === 'release-unknown')).toBe(unknown);
  });
});
