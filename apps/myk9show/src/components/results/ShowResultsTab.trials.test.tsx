import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { ShowResultsTab } from './ShowResultsTab';
import { useShowResults } from '@/hooks/queries/useShowResults';
import { useShowClassProgress } from '@/hooks/queries/useShowClassProgress';

vi.mock('@/hooks/queries/useShowResults', async () => ({
  ...(await vi.importActual<typeof import('@/hooks/queries/useShowResults')>(
    '@/hooks/queries/useShowResults'
  )),
  useShowResults: vi.fn(),
}));
vi.mock('@/hooks/queries/useShowClassProgress', () => ({ useShowClassProgress: vi.fn() }));
vi.mock('@/hooks/queries/useShowStatsAvailability', () => ({
  useShowStatsAvailability: vi.fn(() => ({ data: undefined })),
}));
vi.mock('@/hooks/queries/useShowJudges', () => ({ useShowJudges: vi.fn(() => ({ data: [] })) }));
vi.mock('@/hooks/queries/useShowsDatabase', () => ({
  useShowQuery: vi.fn(() => ({ data: { status: 'published' } })),
}));
vi.mock('@/hooks/useVisibleResultFields', () => ({
  deriveClassState: vi.fn(() => 'released'),
  useVisibleResultFields: vi.fn(() => ({ showPlacement: true, isLoading: false })),
}));

const SATURDAY = 'Trial 1 · Mar 14';
const SUNDAY = 'Trial 2 · Mar 15';

function progress(classId: string, trial: 'sat' | 'sun', element: string, released: boolean) {
  return {
    classId,
    className: `${element} Novice`,
    trialId: trial,
    element,
    level: 'Novice',
    scoredCount: 0,
    resultsReleasedAt: released ? '2026-03-15T00:00:00Z' : null,
    trialName: '',
    trialNumber: trial === 'sat' ? '1' : '2',
    trialDate: trial === 'sat' ? '2026-03-14' : '2026-03-15',
  };
}

function result(classId: string, trialId: string, element: string) {
  return {
    classId,
    className: `${element} Novice`,
    element,
    level: 'Novice',
    section: null,
    trialId,
    resultsReleasedAt: '2026-03-15T00:00:00Z',
    judgeSignedOffAt: null,
    placements: [],
  };
}

function setup(results: unknown[], classes: unknown[]) {
  vi.mocked(useShowResults).mockReturnValue({
    data: results,
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useShowResults>);
  vi.mocked(useShowClassProgress).mockReturnValue({
    data: classes,
  } as unknown as ReturnType<typeof useShowClassProgress>);
  render(<ShowResultsTab showId="show-1" />);
}

/** Each card heading with the trial line beside it, in page order. */
function cards() {
  return screen
    .getAllByRole('heading', { level: 3, name: /Novice/ })
    .map(h => h.parentElement!.textContent);
}

describe('ShowResultsTab trial names (MYK9-3517)', () => {
  it('names the trial on every card and pending row, Saturday first', () => {
    setup(
      // The database orders by element, so Sunday's Buried arrives ahead of Saturday's Container.
      [
        result('b-sun', 'sun', 'Buried'),
        result('c-sun', 'sun', 'Container'),
        result('c-sat', 'sat', 'Container'),
      ],
      [
        progress('p-sun', 'sun', 'Exterior', false),
        progress('p-sat', 'sat', 'Interior', false),
        progress('b-sun', 'sun', 'Buried', true),
        progress('c-sun', 'sun', 'Container', true),
        progress('c-sat', 'sat', 'Container', true),
      ]
    );

    expect(cards()).toEqual([
      `Container Novice${SATURDAY}`,
      `Buried Novice${SUNDAY}`,
      `Container Novice${SUNDAY}`,
    ]);
    expect(screen.getAllByRole('listitem').map(li => li.textContent)).toEqual([
      `Interior Novice${SATURDAY}Not scored yet`,
      `Exterior Novice${SUNDAY}Not scored yet`,
    ]);
  });

  it('leaves a one-trial show as it was', () => {
    setup(
      [result('b', 'sat', 'Buried'), result('c', 'sat', 'Container')],
      [progress('p', 'sat', 'Interior', false), progress('b', 'sat', 'Buried', true)]
    );

    expect(cards()).toEqual(['Buried Novice', 'Container Novice']);
    expect(screen.getByRole('listitem').textContent).toBe('Interior NoviceNot scored yet');
  });
});
