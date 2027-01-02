import { describe, it, expect, vi } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import PerformanceStatisticsSection from './PerformanceStatisticsSection';
import type { PerformanceStats } from '@/services/performanceStatsEngine';

vi.mock('@/hooks/usePerformanceStatistics', () => ({
  usePerformanceStatistics: vi.fn(),
}));

import { usePerformanceStatistics } from '@/hooks/usePerformanceStatistics';

const mockedUseStats = vi.mocked(usePerformanceStatistics);

function mockStats(overrides: Partial<ReturnType<typeof usePerformanceStatistics>>) {
  mockedUseStats.mockReturnValue({
    stats: null,
    isLoading: false,
    isError: false,
    unreleasedCount: 0,
    refetch: vi.fn(),
    judgeStatus: 'ready',
    retryJudges: vi.fn(),
    ...overrides,
  });
}

const emptyOverall = {
  qualified: 0,
  nq: 0,
  absent: 0,
  excused: 0,
  withdrawn: 0,
  disqualified: 0,
  total: 0,
  qRate: 0,
};

function makeStats(overrides: Partial<PerformanceStats> = {}): PerformanceStats {
  return {
    overall: {
      qualified: 2,
      nq: 0,
      absent: 0,
      excused: 0,
      withdrawn: 0,
      disqualified: 0,
      total: 2,
      qRate: 100,
    },
    byElement: [],
    byLevel: [],
    byJudge: [],
    summary: {
      totalCompetitions: 2,
      showCount: 1,
      fastestTime: null,
      avgTime: null,
      firstDate: '2026-01-01',
      latestDate: '2026-02-01',
    },
    ...overrides,
  };
}

describe('PerformanceStatisticsSection', () => {
  it('says so, with a retry, when judge names could not be read (MYK9-3910)', () => {
    const retryJudges = vi.fn();
    mockStats({ stats: makeStats(), judgeStatus: 'unavailable', retryJudges });
    render(<PerformanceStatisticsSection dogId="dog-1" filter={null} onSelect={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'By judge' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/couldn.?t load judge names/i);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retryJudges).toHaveBeenCalled();
  });

  it('labels two judges who share a name apart', () => {
    const breakdown = { ...emptyOverall, qualified: 1, total: 1, qRate: 100 };
    const byJudge = [1, 2].map(namesake => ({ judge: 'Pat Donovan', namesake, breakdown }));
    mockStats({ stats: makeStats({ byJudge }) });
    render(<PerformanceStatisticsSection dogId="dog-1" filter={null} onSelect={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'By judge' }));
    expect(screen.getByText('Pat Donovan')).toBeInTheDocument();
    expect(screen.getByText('Pat Donovan (2)')).toBeInTheDocument();
  });

  it('holds the chart by judge back while names are loading', () => {
    const stats = makeStats({
      byJudge: [{ judge: 'Hand Added', namesake: 1, breakdown: emptyOverall }],
    });
    mockStats({ stats, judgeStatus: 'loading' });
    render(<PerformanceStatisticsSection dogId="dog-1" filter={null} onSelect={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'By judge' }));
    expect(screen.queryByText('Hand Added')).not.toBeInTheDocument();
  });

  it('shows a loading state', () => {
    mockStats({ isLoading: true });
    render(<PerformanceStatisticsSection dogId="dog-1" filter={null} onSelect={vi.fn()} />);
    expect(
      screen.getByRole('status', { name: /loading performance statistics/i })
    ).toBeInTheDocument();
  });

  it('shows a non-blaming error with Retry that triggers refetch', () => {
    const refetch = vi.fn();
    mockStats({ isError: true, refetch });
    render(<PerformanceStatisticsSection dogId="dog-1" filter={null} onSelect={vi.fn()} />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/couldn.?t load performance statistics/i);
    expect(alert.textContent?.toLowerCase()).not.toMatch(/you (did|caused|made)/);

    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('shows feature-specific empty guidance with no demonstration data when there are no scored results', () => {
    mockStats({ stats: makeStats({ overall: emptyOverall }) });
    render(<PerformanceStatisticsSection dogId="dog-1" filter={null} onSelect={vi.fn()} />);

    expect(screen.getByText(/no scored results yet/i)).toBeInTheDocument();
    expect(screen.queryByText(/\d+%/)).not.toBeInTheDocument();
  });

  it('renders populated state derived only from the mocked hook data (source-grounded)', () => {
    mockStats({ stats: makeStats() });
    render(<PerformanceStatisticsSection dogId="dog-1" filter={null} onSelect={vi.fn()} />);

    expect(screen.queryByText(/no scored results yet/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('names disqualifications as DQ, not folded into NQ (MYK9-1011)', () => {
    const overall = { ...emptyOverall, qualified: 1, disqualified: 2, total: 3, qRate: 33 };
    mockStats({ stats: makeStats({ overall }) });
    render(<PerformanceStatisticsSection dogId="dog-1" filter={null} onSelect={vi.fn()} />);

    expect(screen.getByText('2 DQ')).toBeInTheDocument();
    expect(screen.queryByText(/NQ/)).not.toBeInTheDocument();
  });

  it('picks an element or a level from its bar and marks the picked one', () => {
    const breakdown = { ...emptyOverall, qualified: 1, total: 1, qRate: 100 };
    const onSelect = vi.fn();
    mockStats({
      stats: makeStats({
        byElement: [{ element: 'Exterior', breakdown, avgSearchTime: null }],
        byLevel: [{ level: 'Advanced', breakdown }],
      }),
    });
    render(
      <PerformanceStatisticsSection
        dogId="dog-1"
        filter={{ kind: 'element', value: 'Exterior' }}
        onSelect={onSelect}
      />
    );

    expect(screen.getByRole('button', { name: /Exterior/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    fireEvent.click(screen.getByRole('button', { name: /Advanced/ }));
    expect(onSelect).toHaveBeenCalledWith({ kind: 'level', value: 'Advanced' });
  });

  it('says results are waiting, not "No scored results yet", when every result is preliminary', () => {
    mockStats({ stats: makeStats({ overall: emptyOverall }), unreleasedCount: 2 });
    render(<PerformanceStatisticsSection dogId="dog-1" filter={null} onSelect={vi.fn()} />);
    expect(screen.queryByText(/no scored results yet/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(
      screen.getByText(/2 results are waiting for the secretary to post them/i)
    ).toBeInTheDocument();
  });

  it('shows stats plus the waiting line when some results are preliminary', () => {
    mockStats({ stats: makeStats(), unreleasedCount: 2 });
    render(<PerformanceStatisticsSection dogId="dog-1" filter={null} onSelect={vi.fn()} />);
    expect(
      screen.getByText(/2 results are waiting for the secretary to post them/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/no scored results yet/i)).not.toBeInTheDocument();
  });

  it('uses the singular for one waiting result', () => {
    mockStats({ stats: makeStats(), unreleasedCount: 1 });
    render(<PerformanceStatisticsSection dogId="dog-1" filter={null} onSelect={vi.fn()} />);
    expect(
      screen.getByText(/1 result is waiting for the secretary to post it/i)
    ).toBeInTheDocument();
  });

  it('shows no waiting line when every result is released', () => {
    mockStats({ stats: makeStats(), unreleasedCount: 0 });
    render(<PerformanceStatisticsSection dogId="dog-1" filter={null} onSelect={vi.fn()} />);
    expect(screen.queryByText(/waiting for the secretary/i)).not.toBeInTheDocument();
  });
});
