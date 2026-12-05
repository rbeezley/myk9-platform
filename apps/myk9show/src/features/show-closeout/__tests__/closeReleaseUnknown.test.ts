import { fromAny } from '@total-typescript/shoehorn';
import { describe, expect, it } from 'vitest';

import type { ResultsClassRow } from '@/features/results-tab/buildResultsClassRows';
import type { ResultsClassPhase } from '@/features/results-tab/resultsNextAction';
import { buildCloseoutReadiness } from '@/features/show-workbench/showCloseOutShow';

/**
 * MYK9-2810: a release fact the Finish list rows do not know stays unknown in the close step, and
 * the judge's sign-off is worded per registry.
 */

const RELEASED = '2026-11-01T20:00:00Z';
const UNKNOWN = 'could not be checked';

function row(
  id: string,
  phase: ResultsClassPhase,
  overrides: Partial<ResultsClassRow> & { trialId?: string } = {}
): ResultsClassRow {
  return fromAny<ResultsClassRow, unknown>({
    id,
    trialId: 't1',
    phase,
    expectedCount: 4,
    scoredCount: 4,
    releasedAt: phase === 'ready-to-release' || phase === 'release-unknown' ? null : RELEASED,
    paperworkAvailable: true,
    judgeSignedOffAt: null,
    takesJudgeSignOff: true,
    ...overrides,
  });
}

function close(
  rows: ResultsClassRow[],
  trials: { id: string; registryId: string }[] = [{ id: 't1', registryId: 'AKC' }]
) {
  return buildCloseoutReadiness({
    classes: rows.map(r => ({
      id: r.id,
      trialId: r.trialId,
      status: 'completed',
      entryCount: 4,
      scoredCount: 4,
    })),
    trials,
    entries: [],
    incidents: { reportableCount: 0, urgentCount: 0 },
    submissions: [{ status: 'sent' }],
    resultsRows: rows,
  });
}

describe('close step: release facts the rows do not know', () => {
  it('keeps a class with no release record unknown, not unposted', () => {
    const readiness = close([row('norecord', 'release-unknown')]);
    expect(readiness.openLines).toEqual([{ key: 'release-unknown', count: null }]);
    expect(readiness.concerns.join(' ')).toContain(UNKNOWN);
    expect(readiness.concerns).not.toContain('1 class is not posted yet.');
  });

  it('still counts the classes it does know beside one with no record', () => {
    const readiness = close([row('norecord', 'release-unknown'), row('open', 'ready-to-release')]);
    expect(readiness.openLines).toEqual([
      { key: 'unreleased', count: 1 },
      { key: 'release-unknown', count: null },
    ]);
  });

  it('keeps to-print and initials unknown while the print history is unreadable', () => {
    const readiness = close([
      row('unposted', 'ready-to-release', { paperworkAvailable: false }),
      row('printed', 'released', { paperworkAvailable: false }),
      row('signed', 'needs-initials', { paperworkAvailable: false }),
    ]);
    expect(readiness.openLines).toEqual([
      { key: 'unreleased', count: 1 },
      { key: 'release-unknown', count: null },
    ]);
    expect(readiness.concerns.join(' ')).toContain(UNKNOWN);
  });
});

describe('close step: the judge sign-off in the registry words', () => {
  it('says initials for AKC and signature for UKC and ASCA, one sentence per wording', () => {
    const akc = close([row('a', 'needs-initials')]);
    expect(akc.concerns).toContain("1 class needs judge's initials.");

    const rows = [
      row('u', 'needs-initials', { trialId: 'tu' }),
      row('s', 'needs-initials', { trialId: 'ts' }),
      row('k', 'needs-initials', { trialId: 'tk' }),
    ];
    const mixed = close(rows, [
      { id: 'tu', registryId: 'UKC' },
      { id: 'ts', registryId: 'ASCA' },
      { id: 'tk', registryId: 'AKC' },
    ]);
    expect(
      mixed.concernItems.filter(item => item.kind === 'judge-sign-off').map(i => i.text)
    ).toEqual(['2 classes need judge signature.', "1 class needs judge's initials."]);
  });
});
