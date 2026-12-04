import { describe, expect, it } from 'vitest';
import type { ExhibitorResult } from './useExhibitorResults';
import { countUnreleased, onlyReleasedResults } from './releasedExhibitorResults';
import { computePerformanceStats } from '@/services/performanceStatsEngine';
import { mapExhibitorResultToLeg } from '@/services/titleEngine';

/** A scored row as the view returns it: an unposted class's result fields come back null (MYK9-2766). */
function row(
  id: string,
  resultsReleasedAt: string | null,
  overrides: Partial<ExhibitorResult> = {}
): ExhibitorResult {
  const withheld = resultsReleasedAt == null;
  return {
    id,
    dogId: 'dog-a',
    dogName: 'Willow',
    dogCallName: 'Willow',
    showId: 's',
    classId: 'c',
    trialId: 't',
    className: 'Interior Advanced',
    classLevel: 'Advanced',
    classElement: 'Interior',
    resultText: withheld ? null : 'Q',
    resultStatus: withheld ? null : 'qualified',
    searchTimeSeconds: withheld ? null : 30,
    totalFaults: withheld ? null : 0,
    finalPlacement: withheld ? null : 1,
    scoringCompletedAt: '2026-10-01T00:00:00Z',
    showName: 'Show',
    showDate: '2026-10-01',
    resultsReleasedAt,
    ...overrides,
  };
}

describe('onlyReleasedResults (MYK9-1178)', () => {
  const rows = [
    row('released', '2026-10-02T00:00:00Z'),
    row('prelim-1', null),
    row('prelim-2', null),
  ];

  it('counts exactly the rows the released gate drops', () => {
    expect(countUnreleased(rows)).toBe(2);
    expect(countUnreleased(rows.slice(0, 1))).toBe(0);
  });

  it('keeps released rows and drops unreleased ones', () => {
    expect(onlyReleasedResults(rows).map(r => r.id)).toEqual(['released']);
  });

  it('gives statistics a Q count of 1 for one released and two unreleased Qs', () => {
    const stats = computePerformanceStats(onlyReleasedResults(rows), []);
    expect(stats.overall.total).toBe(1);
    expect(stats.overall.qualified).toBe(1);
  });

  it('gives title progress one leg for one released and two unreleased Qs', () => {
    const legs = onlyReleasedResults(rows)
      .map(mapExhibitorResultToLeg)
      .filter(l => l !== null);
    expect(legs).toHaveLength(1);
  });

  // Staff read through the posting mask (can_view_scores): a readable but unposted Q still waits.
  it('drops a readable result whose class is not posted yet', () => {
    const staffRead = row('staff-unposted', null, {
      resultStatus: 'qualified',
      resultText: 'Q',
      finalPlacement: 1,
    });
    expect(onlyReleasedResults([staffRead])).toEqual([]);
    expect(countUnreleased([staffRead])).toBe(1);
    expect(computePerformanceStats(onlyReleasedResults([staffRead]), []).overall.total).toBe(0);
    expect(onlyReleasedResults([staffRead]).map(mapExhibitorResultToLeg)).toEqual([]);
  });

  // MYK9-2766: a status the view withholds must never count, or statistics read it as an NQ.
  it('does not count a posted row whose status the view still withholds', () => {
    const masked = row('masked', '2026-10-02T00:00:00Z', { resultStatus: null, resultText: null });
    expect(onlyReleasedResults([masked])).toEqual([]);
    expect(countUnreleased([masked])).toBe(1);
    expect(computePerformanceStats(onlyReleasedResults([masked]), []).overall.total).toBe(0);
  });
});
