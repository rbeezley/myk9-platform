import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { computePerformanceStats } from '@/services/performanceStatsEngine';
import type { PostedExhibitorResult } from '@/hooks/queries/releasedExhibitorResults';
import { judgeLabel } from '@/components/dogs/DogDetails/Statistics/charts';
import StatisticsCard from './StatisticsCard';

const mockStats = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/usePerformanceStatistics', () => ({ usePerformanceStatistics: mockStats }));

const run = (id: string, resultStatus: string) =>
  ({
    id,
    classId: id,
    classElement: 'Interior',
    classLevel: 'Novice',
    className: 'Interior Novice',
    showName: 'Show',
    showDate: '2026-11-09',
    resultStatus,
    searchTimeSeconds: 18.42,
  }) as PostedExhibitorResult;

describe('StatisticsCard', () => {
  it('summarises the counted results and links to the Statistics view', () => {
    mockStats.mockReturnValue({
      stats: computePerformanceStats([run('a', 'qualified'), run('b', 'nq')], []),
    });
    render(<StatisticsCard dogId="dog-1" />);
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('18.42s')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See charts' })).toHaveAttribute(
      'href',
      expect.stringContaining('section=titles&view=statistics')
    );
  });

  it('shows nothing before there is a result to count', () => {
    mockStats.mockReturnValue({ stats: computePerformanceStats([], []) });
    render(<StatisticsCard dogId="dog-1" />);
    expect(screen.queryByRole('link', { name: 'See charts' })).not.toBeInTheDocument();
  });
});

describe('judge breakdown (MYK9-3910)', () => {
  it('counts a myK9 result under its class judge', () => {
    const stats = computePerformanceStats(
      [run('a', 'qualified'), run('b', 'nq')],
      [],
      new Map([['a', { id: 'p1', name: 'Pat Donovan' }]])
    );
    expect(stats.byJudge).toEqual([
      expect.objectContaining({
        judge: 'Pat Donovan',
        breakdown: expect.objectContaining({ qualified: 1, total: 1 }),
      }),
    ]);
  });

  it('keeps two judges who share a name apart', () => {
    const stats = computePerformanceStats(
      [run('a', 'qualified'), run('b', 'nq')],
      [],
      new Map([
        ['a', { id: 'p1', name: 'Pat Donovan' }],
        ['b', { id: 'p2', name: 'Pat Donovan' }],
      ])
    );
    expect(stats.byJudge.map(j => [j.judge, j.breakdown.total])).toEqual([
      ['Pat Donovan', 1],
      ['Pat Donovan', 1],
    ]);
    const labels = stats.byJudge.map(j => judgeLabel('Patricia Donovan-Smith', j.namesake));
    expect(new Set(labels).size).toBe(2);
  });
});
