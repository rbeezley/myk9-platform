import { describe, it, expect, vi } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import TitleProgressSection from './TitleProgressSection';
import type { TitleProgressResult } from '@/services/titleEngine';

vi.mock('@/hooks/useTitleProgress', () => ({
  useTitleProgress: vi.fn(),
}));

import { useTitleProgress } from '@/hooks/useTitleProgress';

const containerNovice = {
  id: 'title-1',
  title_type: 'element',
  required_elements: ['Container'],
} as unknown as ReturnType<typeof useTitleProgress>['titles'][number];

const mockedUseTitleProgress = vi.mocked(useTitleProgress);

function mockTitleProgress(overrides: Partial<ReturnType<typeof useTitleProgress>>) {
  mockedUseTitleProgress.mockReturnValue({
    progressBySport: {},
    templates: [],
    titles: [],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    earnedAbbreviations: [],
    unreleasedCount: 0,
    uncountedCount: 0,
    ...overrides,
  });
}

describe('TitleProgressSection', () => {
  it('shows a loading state', () => {
    mockTitleProgress({ isLoading: true });
    render(<TitleProgressSection dogId="dog-1" ownerId="owner-1" />);
    expect(screen.getByRole('status', { name: /loading title progress/i })).toBeInTheDocument();
  });

  it('shows a non-blaming error with Retry that triggers refetch', () => {
    const refetch = vi.fn();
    mockTitleProgress({ isError: true, refetch });
    render(<TitleProgressSection dogId="dog-1" ownerId="owner-1" />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/couldn.?t load title progress/i);
    // Non-blaming: does not tell the exhibitor they did anything wrong.
    expect(alert.textContent?.toLowerCase()).not.toMatch(/you (did|caused|made)/);

    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('says why a qualifying run is missing instead of claiming there is no progress', () => {
    mockTitleProgress({ uncountedCount: 1 });
    render(<TitleProgressSection dogId="dog-1" ownerId="owner-1" />);

    expect(screen.getByText(/1 qualifying run is not counted toward titles/i)).toBeInTheDocument();
    expect(screen.queryByText(/no title progress yet/i)).not.toBeInTheDocument();
  });

  it('shows feature-specific empty guidance with no demonstration data when there is no progress', () => {
    mockTitleProgress({ progressBySport: {} });
    render(<TitleProgressSection dogId="dog-1" ownerId="owner-1" />);

    expect(screen.getByText(/no title progress yet/i)).toBeInTheDocument();
    // No fabricated numbers/percentages rendered as if they were the dog's data.
    expect(screen.queryByText(/\d+%/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\d+\/\d+ Qs/)).not.toBeInTheDocument();
  });

  it('renders populated state derived only from the mocked hook data (source-grounded)', () => {
    const progress: TitleProgressResult = {
      titleId: 'title-1',
      abbreviation: 'SCN',
      fullName: 'Scent Work Container Novice',
      titleType: 'element',
      sportTemplateId: 'sport-1',
      earnedLegs: 2,
      requiredLegs: 3,
      percentage: 66,
      isEarned: false,
      earnedDate: null,
      requiredElementTitles: [],
      earnedElementTitles: [],
      prerequisiteMet: true,
      isSuperseded: false,
      legs: [],
      sortOrder: 1,
    };
    mockTitleProgress({
      progressBySport: { 'sport-1': [progress] },
      titles: [containerNovice],
      templates: [
        {
          id: 'sport-1',
          organization: 'AKC',
          sport_code: 'scent-work',
          sport_name: 'Scent Work',
          levels: [],
        } as unknown as ReturnType<typeof useTitleProgress>['templates'][number],
      ],
    });
    render(<TitleProgressSection dogId="dog-1" ownerId="owner-1" />);

    expect(screen.getByRole('heading', { name: 'AKC Scent Work: Container' })).toBeInTheDocument();
    expect(screen.getByText('1 more qualifying run to earn SCN')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'SCN, Scent Work Container Novice: In progress, 2 of 3' })
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows the waiting note above the trails when progress exists too', () => {
    const progress: TitleProgressResult = {
      titleId: 'title-1',
      abbreviation: 'SCN',
      fullName: 'Scent Work Container Novice',
      titleType: 'element',
      sportTemplateId: 'sport-1',
      earnedLegs: 2,
      requiredLegs: 3,
      percentage: 66,
      isEarned: false,
      earnedDate: null,
      requiredElementTitles: [],
      earnedElementTitles: [],
      prerequisiteMet: true,
      isSuperseded: false,
      legs: [],
      sortOrder: 1,
    };
    mockTitleProgress({
      progressBySport: { 'sport-1': [progress] },
      titles: [containerNovice],
      templates: [
        {
          id: 'sport-1',
          organization: 'AKC',
          sport_code: 'scent-work',
          sport_name: 'Scent Work',
          levels: [],
        } as unknown as ReturnType<typeof useTitleProgress>['templates'][number],
      ],
      unreleasedCount: 2,
    });
    render(<TitleProgressSection dogId="dog-1" ownerId="owner-1" />);

    const note = screen.getByText(/2 results are waiting for the secretary to post them/i);
    const trail = screen.getByRole('heading', { name: 'AKC Scent Work: Container' });
    expect(note.compareDocumentPosition(trail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('tells the exhibitor preliminary results are waiting instead of "No title progress yet"', () => {
    mockTitleProgress({ progressBySport: {}, unreleasedCount: 2 });
    render(<TitleProgressSection dogId="dog-1" ownerId="owner-1" />);
    expect(screen.queryByText(/no title progress yet/i)).not.toBeInTheDocument();
    expect(
      screen.getByText(/2 results are waiting for the secretary to post them/i)
    ).toBeInTheDocument();
  });

  it('shows no waiting line when nothing is preliminary', () => {
    mockTitleProgress({ progressBySport: {}, unreleasedCount: 0 });
    render(<TitleProgressSection dogId="dog-1" ownerId="owner-1" />);
    expect(screen.queryByText(/waiting for the secretary/i)).not.toBeInTheDocument();
  });
});
