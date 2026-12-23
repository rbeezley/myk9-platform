import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { ShowResultsTab } from './ShowResultsTab';
import { useShowResults } from '@/hooks/queries/useShowResults';
import { useShowStats } from '@/hooks/queries/useShowStats';
import { useShowJudges } from '@/hooks/queries/useShowJudges';
import { useShowClassProgress } from '@/hooks/queries/useShowClassProgress';
import { useShowQuery } from '@/hooks/queries/useShowsDatabase';
import type { StatsEntry } from '@/components/analytics/analytics-utils';

vi.mock('@/hooks/queries/useShowResults', async () => {
  const actual = await vi.importActual<typeof import('@/hooks/queries/useShowResults')>(
    '@/hooks/queries/useShowResults'
  );
  return {
    ...actual,
    useShowResults: vi.fn(),
  };
});

vi.mock('@/hooks/queries/useShowClassProgress', () => ({
  useShowClassProgress: vi.fn(() => ({ data: [] })),
}));

vi.mock('@/hooks/queries/useShowStats', () => ({
  useShowStats: vi.fn(),
}));

vi.mock('@/hooks/queries/useShowJudges', () => ({
  useShowJudges: vi.fn(),
}));

vi.mock('@/hooks/queries/useShowsDatabase', () => ({
  useShowQuery: vi.fn(() => ({ data: undefined })),
}));

const baseStatsEntry: StatsEntry = {
  id: 'entry-1',
  dogId: 'dog-1',
  dogCallName: 'Rex',
  showId: 'show-1',
  showName: 'Spring Trial',
  showDate: '2026-05-01',
  classId: 'class-1',
  className: 'Container Novice',
  classElement: 'Container',
  classLevel: 'Novice',
  resultText: 'pending',
  searchTimeSeconds: null,
  totalFaults: null,
  finalPlacement: null,
};

function mockShow(status: string, isLoading = false) {
  vi.mocked(useShowQuery).mockReturnValue({
    data: isLoading ? undefined : { status },
    isLoading,
  } as unknown as ReturnType<typeof useShowQuery>);
}

function mockClassProgress(data: unknown[]) {
  vi.mocked(useShowClassProgress).mockReturnValue({
    data,
  } as unknown as ReturnType<typeof useShowClassProgress>);
}

function mockResultsTab(statsEntries: StatsEntry[]) {
  // clearAllMocks keeps return values, so every mock is set again here.
  mockShow('published');
  mockClassProgress([]);
  vi.mocked(useShowResults).mockReturnValue({
    data: [],
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useShowResults>);
  vi.mocked(useShowStats).mockReturnValue({
    data: statsEntries,
  } as unknown as ReturnType<typeof useShowStats>);
  vi.mocked(useShowJudges).mockReturnValue({
    data: [],
  } as unknown as ReturnType<typeof useShowJudges>);
}

describe('ShowResultsTab empty-state clarity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('explains when entries exist but scoring has not posted yet', () => {
    mockResultsTab([{ ...baseStatsEntry, resultText: 'pending' }]);

    render(<ShowResultsTab showId="show-1" />);

    expect(screen.getByText('Scoring has not posted yet')).toBeInTheDocument();
    expect(
      screen.getByText(/This show has entries, but no scored runs are available yet/i)
    ).toBeInTheDocument();
  });

  it('explains when scoring exists but placements are still under review or unreleased', () => {
    mockResultsTab([
      {
        ...baseStatsEntry,
        resultText: 'Q',
        searchTimeSeconds: 42.3,
        finalPlacement: null,
      },
    ]);

    render(<ShowResultsTab showId="show-1" />);

    expect(screen.getByText('Placements are being reviewed')).toBeInTheDocument();
    expect(screen.getByText(/after the secretary posts them/i)).toBeInTheDocument();
  });
});

describe('ShowResultsTab on a cancelled show', () => {
  const classes = [
    { classId: 'a', className: 'Scored Novice', element: 'A', level: 'N', scoredCount: 2 },
    { classId: 'b', className: 'Unrun Master', element: 'B', level: 'M', scoredCount: 0 },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each<[string, StatsEntry[]]>([
    ['no entries', []],
    ['unscored entries', [{ ...baseStatsEntry, resultText: 'pending' }]],
  ])('does not promise results with %s', (_label, entries) => {
    mockResultsTab(entries);
    mockShow('cancelled');
    mockClassProgress(classes);
    vi.mocked(useShowJudges).mockReturnValue({
      data: [{ id: 'judge-1' }],
    } as unknown as ReturnType<typeof useShowJudges>);

    render(<ShowResultsTab showId="show-1" />);

    expect(screen.getByText('This show was cancelled')).toBeInTheDocument();
    expect(screen.getByText('No placements are available for this show.')).toBeInTheDocument();
    expect(screen.queryByText(/will appear/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Pending classes')).not.toBeInTheDocument();
    expect(screen.queryByText('Judge Stats')).not.toBeInTheDocument();
  });

  it('keeps the pending list and Judge Stats on a show that is not cancelled', () => {
    mockResultsTab([]);
    mockClassProgress(classes);
    vi.mocked(useShowJudges).mockReturnValue({
      data: [{ id: 'judge-1' }],
    } as unknown as ReturnType<typeof useShowJudges>);

    render(<ShowResultsTab showId="show-1" />);

    expect(screen.getByText('Unrun Master')).toBeInTheDocument();
    expect(screen.getByText('Judge Stats')).toBeInTheDocument();
  });

  it('promises nothing when the show cannot be read', () => {
    mockResultsTab([]);
    vi.mocked(useShowQuery).mockReturnValue({
      data: undefined,
      isLoading: false,
    } as unknown as ReturnType<typeof useShowQuery>);

    render(<ShowResultsTab showId="show-1" />);

    expect(screen.getByText('No results yet')).toBeInTheDocument();
    expect(screen.queryByText(/will appear/i)).not.toBeInTheDocument();
  });

  it('takes the status from the page when its own show read is unavailable', () => {
    mockResultsTab([]);
    vi.mocked(useShowQuery).mockReturnValue({
      data: undefined,
      isLoading: false,
    } as unknown as ReturnType<typeof useShowQuery>);

    render(<ShowResultsTab showId="show-1" showStatus="cancelled" />);

    expect(screen.getByText('This show was cancelled')).toBeInTheDocument();
  });

  it('does not hold Judge Stats once the page has given the status', () => {
    mockResultsTab([]);
    mockShow('published', true);
    vi.mocked(useShowJudges).mockReturnValue({
      data: [{ id: 'judge-1' }],
    } as unknown as ReturnType<typeof useShowJudges>);

    render(<ShowResultsTab showId="show-1" showStatus="published" />);

    expect(screen.getByText('Judge Stats')).toBeInTheDocument();
  });

  it('says nothing about results until the show has loaded', () => {
    mockResultsTab([]);
    mockShow('cancelled', true);
    vi.mocked(useShowJudges).mockReturnValue({
      data: [{ id: 'judge-1' }],
    } as unknown as ReturnType<typeof useShowJudges>);

    render(<ShowResultsTab showId="show-1" />);

    expect(screen.getByText('Loading results...')).toBeInTheDocument();
    expect(screen.queryByText('No results yet')).not.toBeInTheDocument();
    expect(screen.queryByText('Judge Stats')).not.toBeInTheDocument();
  });
});
