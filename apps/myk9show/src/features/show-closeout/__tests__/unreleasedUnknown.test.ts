import { fromAny } from '@total-typescript/shoehorn';
import { describe, expect, it } from 'vitest';

import type { ResultsClassRow } from '@/features/results-tab/buildResultsClassRows';
import type { ResultsClassPhase } from '@/features/results-tab/resultsNextAction';
import { buildCloseoutReadiness } from '@/features/show-workbench/showCloseOutShow';
import { buildFinishList } from '../finishList';
import { calculateResultsRowsLeft } from '../fromResultsRows';
import { calculateWhatIsLeft } from '../whatIsLeft';

/**
 * MYK9-2817: a class with no release record is unknown on the "to post" line, never unposted, and
 * never ticked. The three regressions that reverted the first attempt are pinned here.
 */

const RELEASED = '2026-11-01T20:00:00Z';
const trials = [{ id: 't1', registryId: 'AKC' }];
const submissions = [{ status: 'sent' }];

function row(
  id: string,
  phase: ResultsClassPhase,
  overrides: Partial<ResultsClassRow> = {}
): ResultsClassRow {
  const cancelled = phase === 'cancelled';
  return fromAny<ResultsClassRow, unknown>({
    id,
    trialId: 't1',
    phase,
    expectedCount: cancelled ? 0 : 4,
    scoredCount: cancelled ? 0 : 4,
    releasedAt: ['released', 'needs-initials', 'done'].includes(phase) ? RELEASED : null,
    paperworkAvailable: true,
    judgeSignedOffAt: null,
    takesJudgeSignOff: !cancelled,
    state: { classStatus: cancelled ? 'Cancelled' : 'Completed' },
    ...overrides,
  });
}

const line = (rows: ResultsClassRow[]) =>
  calculateResultsRowsLeft(rows, trials, { submissions }).lines.find(l => l.key === 'unreleased');

describe('the "to post" line with a class that has no release record', () => {
  it('does not count the class as unposted; it is unknown', () => {
    const unknown = line([row('n', 'release-unknown')]);
    expect(unknown).toMatchObject({ count: 0, open: null, classIds: ['n'] });
    expect(unknown?.closeConcern).toBeUndefined();
  });

  it('counts only the known unposted class beside an unknown one, and stays open', () => {
    const mixed = line([row('n', 'release-unknown'), row('u', 'ready-to-release')]);
    expect(mixed).toMatchObject({ count: 1, open: true, classIds: ['u', 'n'] });
    expect(mixed?.label).toBe(
      '1 class: results not shown to exhibitors yet, and 1 class whose posting could not be checked'
    );
  });

  it('never ticks "Every class is posted" while one class is unknown', () => {
    for (const rows of [
      [row('n', 'release-unknown')],
      [row('p', 'released'), row('n', 'release-unknown')],
    ]) {
      const left = calculateResultsRowsLeft(rows, trials, { submissions });
      const item = buildFinishList('show-1', left).find(i => i.key === 'unreleased');
      expect(item?.state).toBe('unknown');
      expect(item?.label).not.toBe('Every class is posted');
      expect(item?.href).not.toBeNull();
    }
  });

  it('still ticks when every class is posted', () => {
    const left = calculateResultsRowsLeft([row('p', 'released')], trials, { submissions });
    expect(buildFinishList('show-1', left).find(i => i.key === 'unreleased')).toMatchObject({
      state: 'done',
      label: 'Every class is posted',
    });
  });

  it('regression: a cancelled class is not counted as unposted or unknown', () => {
    expect(line([row('c', 'cancelled'), row('u', 'ready-to-release')])).toMatchObject({
      count: 1,
      classIds: ['u'],
    });
    expect(line([row('c', 'cancelled'), row('p', 'released')])?.open).toBe(false);
  });

  it('regression: the judge-day sign-off line keeps its release facts', () => {
    const left = calculateResultsRowsLeft(
      [row('n', 'release-unknown'), row('i', 'needs-initials')],
      trials,
      { submissions }
    );
    expect(left.needsInitialsClassIds).toEqual(['i']);
    const list = buildFinishList('show-1', left, { judgeDayKeys: new Map([['i', 'day-1']]) });
    expect(list.find(i => i.isJudgeSignOff)).toMatchObject({ state: 'open' });
  });

  it('close step: matches the Finish list and records only the release-unknown concern', () => {
    const rows = [row('n', 'release-unknown'), row('c', 'cancelled')];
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
    const finish = calculateResultsRowsLeft(rows, trials, { submissions });
    expect(finish.lines.filter(l => l.open === true)).toEqual([]);
    expect(close.openLines).toEqual([{ key: 'release-unknown', count: null }]);
  });
});

describe('a cancelled class with registered, unscored dogs (MYK9-2817)', () => {
  it('is not counted as unscored or unknown-count, on any caller', () => {
    const left = calculateWhatIsLeft({
      classes: [
        { id: 'a', status: 'in_progress', expectedCount: 3, scoredCount: 0, phase: 'cancelled' },
        {
          id: 'b',
          status: 'in_progress',
          expectedCount: null,
          scoredCount: null,
          phase: 'cancelled',
        },
        { id: 'c', status: 'in_progress', expectedCount: 3, scoredCount: 1 },
      ],
      trials,
      entries: [],
      incidents: null,
      submissions: null,
    });
    expect(left.unscoredClassIds).toEqual(['c']);
    expect(left.unknownCountClassIds).toEqual([]);
  });

  it('is excluded when the Results row says cancelled with a nonzero entry count', () => {
    const left = calculateResultsRowsLeft(
      [row('c', 'cancelled', { expectedCount: 3, scoredCount: 0 })],
      trials,
      { submissions }
    );
    expect(left.unscoredClassIds).toEqual([]);
  });
});
