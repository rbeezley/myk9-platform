import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { computePerformanceStats } from '@/services/performanceStatsEngine';
import type { PostedExhibitorResult } from '@/hooks/queries/releasedExhibitorResults';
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
  it('summarises the counted results and links to the Results tab', () => {
    mockStats.mockReturnValue({
      stats: computePerformanceStats([run('a', 'qualified'), run('b', 'nq')], []),
    });
    render(<StatisticsCard dogId="dog-1" />);
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('Shows')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All results' })).toHaveAttribute(
      'href',
      expect.stringContaining('section=results')
    );
  });

  it('shows nothing before there is a result to count', () => {
    mockStats.mockReturnValue({ stats: computePerformanceStats([], []) });
    render(<StatisticsCard dogId="dog-1" />);
    expect(screen.queryByRole('link', { name: 'All results' })).not.toBeInTheDocument();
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
    expect(stats.byJudge.map(j => j.namesake)).toEqual([1, 2]);
  });
});
