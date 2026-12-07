import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const reportRefusedScore = vi.fn();
vi.mock('@/services/observability/refusedScoreReport', () => ({
  reportRefusedScore: (...args: unknown[]) => reportRefusedScore(...args),
}));

import type { UnsentScore, UnsentWork } from '@/services/replication/unsentWork';
import {
  hasRefusedScore,
  resetRefusedScoreReportsForTests,
  scoresToReport,
  sendRefusedScoreReports,
} from './refusedScoreReports';

const FIELDS = { is_scored: true, result_status: 'qualified', search_time_seconds: 0 };

function score(
  id: string,
  state: UnsentScore['state'],
  overrides: Partial<{ error: string; failureKind: string }> = {}
): UnsentScore {
  return {
    entryId: `entry-${id}`,
    showId: 'show-1',
    entry: undefined,
    mutation: {
      id,
      rpc: { name: 'ringside_update_entry', fields: FIELDS },
      error: overrides.error ?? 'non-retryable error: A Qualified needs a time.',
      failureKind: overrides.failureKind ?? 'permanent',
    },
    state,
    retryIds: state === 'refused' ? [id] : [],
    removeIds: state === 'waiting' ? [] : [id],
    hasOtherRefusedChange: false,
  } as unknown as UnsentScore;
}

function work(...scores: UnsentScore[]): UnsentWork {
  return { scores, unsentScoreCount: 0, otherChangeCount: 0, refusedCount: 0, total: 0 };
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('refused score reports (MYK9-2017)', () => {
  beforeEach(() => {
    reportRefusedScore.mockReset();
    reportRefusedScore.mockResolvedValue('done');
  });
  afterEach(() => {
    resetRefusedScoreReportsForTests();
  });

  it('reports only a refused score this session saved, in the judge’s words', () => {
    const reports = scoresToReport(
      work(
        score('m-refused', 'refused'),
        score('m-waiting', 'waiting'),
        score('m-old', 'superseded'),
        score('m-other-sign-in', 'refused')
      ),
      new Set(['m-refused', 'm-waiting', 'm-old'])
    );

    expect(reports).toEqual([
      {
        mutationId: 'm-refused',
        entryId: 'entry-m-refused',
        fields: FIELDS,
        reason: 'A Qualified needs a time.',
        failureKind: 'permanent',
      },
    ]);
  });

  it('sends each refusal once while it is on its way or has arrived', async () => {
    const reports = scoresToReport(work(score('m-1', 'refused')), new Set(['m-1']));
    sendRefusedScoreReports(reports);
    sendRefusedScoreReports(reports);
    await flush();

    expect(reportRefusedScore).toHaveBeenCalledTimes(1);
    expect(scoresToReport(work(score('m-1', 'refused')), new Set(['m-1']))).toEqual([]);
  });

  it('tries again at the next read when the report did not reach the server', async () => {
    reportRefusedScore.mockResolvedValueOnce('retry');
    sendRefusedScoreReports(scoresToReport(work(score('m-1', 'refused')), new Set(['m-1'])));
    await flush();

    const again = scoresToReport(work(score('m-1', 'refused')), new Set(['m-1']));
    expect(again).toHaveLength(1);
    sendRefusedScoreReports(again);
    await flush();
    expect(reportRefusedScore).toHaveBeenCalledTimes(2);
  });

  it('knows when the queue holds a refused score', () => {
    expect(hasRefusedScore(work(score('m-1', 'waiting')))).toBe(false);
    expect(hasRefusedScore(work(score('m-1', 'refused')))).toBe(true);
  });
});
