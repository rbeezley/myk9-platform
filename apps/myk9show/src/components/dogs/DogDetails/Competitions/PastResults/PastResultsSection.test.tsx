/**
 * MYK9-263/MYK9-805/MYK9-2709: the dog Results tab list withholds an
 * unposted class's result and reads "preliminary" from posting until the judge
 * initials: the same rule My Shows enforces via `deriveResultReleaseDisplay`.
 *
 * MYK9-2766: fixtures follow `view_authenticated_entry_results` as it is. For a
 * scored row in an unposted class the view returns the result fields as null.
 */
import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { ExhibitorResult } from '@/hooks/queries/useExhibitorResults';
import PastResultsSection from './PastResultsSection';

const { mockExhibitorResults } = vi.hoisted(() => ({
  mockExhibitorResults: vi.fn(),
}));

vi.mock('@/hooks/queries/useExhibitorResults', () => ({
  useExhibitorResults: mockExhibitorResults,
}));
const { mockManualResults, mockJudges, mockRefetchJudges, mockManualState } = vi.hoisted(() => ({
  mockRefetchJudges: vi.fn(),
  mockManualState: vi.fn((): Record<string, unknown> => ({})),
  mockManualResults: vi.fn((): unknown[] => []),
  mockJudges: vi.fn((): string => 'ready'),
}));
vi.mock('@/hooks/queries/useManualResultsDatabase', () => ({
  useManualResultsQuery: () => ({ data: mockManualResults(), ...mockManualState() }),
  useCreateManualResultMutation: () => ({ mutate: vi.fn() }),
  useUpdateManualResultMutation: () => ({ mutate: vi.fn() }),
  useDeleteManualResultMutation: () => ({ mutate: vi.fn() }),
}));
vi.mock('@/hooks/queries/useResultJudgeNames', () => ({
  useResultJudgeNames: () => ({
    judgeByClass: new Map([['class-1', { id: 'judge-1', name: 'Pat Donovan' }]]),
    status: mockJudges(),
    refetch: mockRefetchJudges,
  }),
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'user-1' } }),
}));

/** A scored row in a posted class, as the view returns it to the dog's owner. */
function platformResult(overrides: Partial<ExhibitorResult> = {}): ExhibitorResult {
  return {
    id: 'result-1',
    dogId: 'dog-willow',
    dogName: 'Willow',
    dogCallName: 'Willow',
    showId: 'show-1',
    classId: 'class-1',
    trialId: 'trial-1',
    className: 'Interior Advanced',
    classLevel: 'Advanced',
    classElement: 'Interior',
    resultText: 'Q',
    resultStatus: 'qualified',
    searchTimeSeconds: 52.4,
    totalFaults: 0,
    finalPlacement: 1,
    scoringCompletedAt: '2026-11-09T15:00:00Z',
    showName: 'Heartland Scent Work Classic',
    showDate: '2026-11-09',
    resultsReleasedAt: '2026-11-09T18:00:00Z',
    judgeSignedOffAt: null,
    ...overrides,
  };
}

/** A scored row in a class not posted yet: the view nulls every result field (MYK9-2709). */
function unpostedResult(overrides: Partial<ExhibitorResult> = {}): ExhibitorResult {
  return platformResult({
    resultText: null,
    resultStatus: null,
    searchTimeSeconds: null,
    totalFaults: null,
    finalPlacement: null,
    resultsReleasedAt: null,
    ...overrides,
  });
}

function renderSection(results: ExhibitorResult[]) {
  mockExhibitorResults.mockReturnValue({ data: results });
  return render(
    <PastResultsSection
      dogId="dog-willow"
      isPremium={false}
      addDialogOpen={false}
      setAddDialogOpen={vi.fn()}
    />
  );
}

describe('PastResultsSection — platform results release gate', () => {
  it('labels a result with no known date instead of leaving it blank', () => {
    renderSection([platformResult({ showDate: '' })]);
    expect(screen.getByText('Date unavailable')).toBeInTheDocument();
  });

  it('does not claim there are no results while the dog roster is loading', () => {
    mockExhibitorResults.mockReturnValue({
      data: [],
      isError: false,
      isLoading: true,
      retry: vi.fn(),
    });
    render(
      <PastResultsSection
        dogId="dog-willow"
        isPremium={false}
        addDialogOpen={false}
        setAddDialogOpen={vi.fn()}
      />
    );
    expect(screen.getByText('Loading results…')).toBeInTheDocument();
    expect(screen.queryByText(/No results yet/)).not.toBeInTheDocument();
  });

  it('shows retry instead of a false no-results claim when the result read fails', () => {
    mockExhibitorResults.mockReturnValue({
      data: [],
      isError: true,
      isLoading: false,
      refetch: vi.fn(),
    });
    render(
      <PastResultsSection
        dogId="dog-willow"
        isPremium={false}
        addDialogOpen={false}
        setAddDialogOpen={vi.fn()}
      />
    );
    expect(screen.getByText(/Results could not be loaded/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByText(/No results yet/)).not.toBeInTheDocument();
  });

  it("links today's platform result to its class detail", () => {
    renderSection([platformResult({ showDate: '2026-09-28' })]);
    expect(screen.getByRole('link', { name: 'Heartland Scent Work Classic' })).toHaveAttribute(
      'href',
      '/shows/show-1/trials/trial-1/classes/class-1'
    );
  });

  // MYK9-2766: this row crashed the page (`resultStatusLabel(null)`) before the fix.
  it('shows the waiting line, and no result, for a scored class not posted yet', () => {
    renderSection([unpostedResult()]);

    expect(screen.getByText('Results not posted yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Heartland Scent Work Classic' })).toBeInTheDocument();
    for (const leaked of ['Q', 'NQ', '#1', 'preliminary']) {
      expect(screen.queryByText(leaked)).not.toBeInTheDocument();
    }
  });

  // MYK9-263/MYK9-805: staff read through the posting mask, so the row carries a Q and a placement.
  it('withholds the placement of a readable result and labels it not counted before posting', () => {
    renderSection([
      unpostedResult({ resultStatus: 'qualified', resultText: 'Q', finalPlacement: 1 }),
    ]);

    expect(screen.getByText('Q')).toBeInTheDocument();
    expect(screen.getByText('not posted, not counted yet')).toBeInTheDocument();
    expect(screen.queryByText('preliminary')).not.toBeInTheDocument();
    expect(screen.queryByText('#1')).not.toBeInTheDocument();
    expect(screen.queryByText('Results not posted yet')).not.toBeInTheDocument();
  });

  // MYK9-2709: the placement shows from posting; "preliminary" lasts until the initials.
  it('shows the placement once posted, still preliminary until the judge initials', () => {
    renderSection([platformResult()]);

    expect(screen.getByText('Q')).toBeInTheDocument();
    expect(screen.getByText('#1')).toBeInTheDocument();
    expect(screen.getByText('preliminary')).toBeInTheDocument();
    expect(screen.queryByText('Results not posted yet')).not.toBeInTheDocument();
  });

  it('shows the placement and says nothing about "preliminary" once posted and initialled', () => {
    renderSection([platformResult({ judgeSignedOffAt: '2026-11-09T21:00:00Z' })]);

    expect(screen.getByText('#1')).toBeInTheDocument();
    expect(screen.queryByText('preliminary')).not.toBeInTheDocument();
  });

  it('never shows a placement for a non-qualifying result', () => {
    renderSection([
      platformResult({
        resultStatus: 'nq',
        resultText: 'NQ',
        finalPlacement: 2,
      }),
    ]);

    expect(screen.queryByText('#2')).not.toBeInTheDocument();
  });
});

describe('PastResultsSection — time and faults (MYK9-3910)', () => {
  it('shows a scored run’s time and faults', () => {
    renderSection([platformResult({ resultStatus: 'nq', totalFaults: 2 })]);
    expect(screen.getByText(/^Time .*52.* 2 faults$/)).toBeInTheDocument();
  });

  it('says why a run did not qualify when the view released the reason', () => {
    renderSection([
      platformResult({ resultStatus: 'nq', disqualificationReason: 'Incorrect alert' }),
    ]);
    expect(screen.getByText('Judge’s reason: Incorrect alert')).toBeInTheDocument();
  });

  it('shows neither for a class not posted yet', () => {
    renderSection([unpostedResult()]);
    expect(screen.queryByText(/^Time |fault/)).not.toBeInTheDocument();
  });
});

describe('PastResultsSection — judge (MYK9-3910)', () => {
  it('names the class judge on a myK9 run', () => {
    renderSection([platformResult()]);
    expect(screen.getByText(/Judge: Pat Donovan/)).toBeInTheDocument();
  });
});

describe('PastResultsSection — narrowed from the charts (MYK9-3910)', () => {
  it('lists only the runs of the picked level', () => {
    mockExhibitorResults.mockReturnValue({
      data: [
        platformResult(),
        platformResult({ id: 'result-2', classLevel: 'Novice', className: 'Interior Novice' }),
      ],
    });
    render(
      <PastResultsSection
        dogId="dog-willow"
        isPremium={false}
        addDialogOpen={false}
        setAddDialogOpen={vi.fn()}
        filter={{ kind: 'level', value: 'Novice' }}
      />
    );
    expect(screen.getByText(/Interior Novice/)).toBeInTheDocument();
    expect(screen.queryByText(/Interior Advanced/)).not.toBeInTheDocument();
  });
});

describe('PastResultsSection — same rows as the charts (MYK9-3910)', () => {
  it('lists hand-added results for a viewer who cannot edit them', () => {
    mockManualResults.mockReturnValueOnce([
      {
        id: 'm1',
        show_name: 'Outside Trial',
        trial_date: '2026-02-01',
        element: 'Container',
        level: 'Novice',
        result_status: 'qualified',
        search_time_seconds: 30,
        placement: null,
        points_earned: 0,
        judge: null,
      },
    ]);
    renderSection([]);
    expect(screen.getByText('Outside Trial')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /actions|menu/i })).not.toBeInTheDocument();
  });

  it('says so, with a retry, when judge names could not be read', () => {
    mockJudges.mockReturnValueOnce('unavailable');
    renderSection([platformResult()]);
    expect(screen.getByText(/Judge names could not be loaded/)).toBeInTheDocument();
    screen.getByRole('button', { name: 'Try again' }).click();
    expect(mockRefetchJudges).toHaveBeenCalledTimes(1);
  });

  it('does not call the list empty while hand-added results are still loading', () => {
    mockManualState.mockReturnValueOnce({ data: undefined, isLoading: true });
    renderSection([]);
    expect(screen.getByText('Loading results…')).toBeInTheDocument();
    expect(screen.queryByText(/No results yet/)).not.toBeInTheDocument();
  });

  it.each([
    ['failed', { isError: true }],
    ['paused offline', { isPending: true, fetchStatus: 'paused' }],
  ])('offers a retry when the hand-added read %s', (_, state) => {
    const refetch = vi.fn();
    mockManualState.mockReturnValueOnce({ data: undefined, refetch, ...state });
    mockExhibitorResults.mockReturnValue({ data: [], retry: vi.fn() });
    render(
      <PastResultsSection
        dogId="dog-willow"
        isPremium={false}
        addDialogOpen={false}
        setAddDialogOpen={vi.fn()}
      />
    );
    expect(screen.queryByText(/No results yet/)).not.toBeInTheDocument();
    screen.getByRole('button', { name: 'Try again' }).click();
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('says a picked level has no runs left instead of going blank', () => {
    mockExhibitorResults.mockReturnValue({ data: [platformResult()] });
    render(
      <PastResultsSection
        dogId="dog-willow"
        isPremium={false}
        addDialogOpen={false}
        setAddDialogOpen={vi.fn()}
        filter={{ kind: 'level', value: 'Master' }}
      />
    );
    expect(screen.getByText('No Master results.')).toBeInTheDocument();
  });
});
