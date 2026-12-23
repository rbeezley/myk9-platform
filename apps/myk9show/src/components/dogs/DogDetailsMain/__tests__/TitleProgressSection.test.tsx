import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import TitleProgressSection from '../TitleProgressSection';
import { computeTitleProgress } from '@/services/titleEngine';
import { levelResolverForTemplate } from '@/features/registries/elementLevels';
import {
  AKC_FLAT_LEVELS,
  buildAkcScentWorkTitles,
} from '@/services/__tests__/fixtures/akcScentWorkTitles';

// Written from inside tests, so reset from a factory before every test: CI
// shuffles test order within a file (MYK9-669).
const { progress, resetProgress } = vi.hoisted(() => {
  const defaults = () => ({
    value: {
      progressBySport: {} as Record<string, unknown[]>,
      isLoading: false,
    },
  });
  const progress = defaults();
  return { progress, resetProgress: (): void => void Object.assign(progress, defaults()) };
});

beforeEach(resetProgress);

vi.mock('@/hooks/useTitleProgress', () => ({
  useTitleProgress: () => progress.value,
}));

describe('TitleProgressSection', () => {
  const ring = (abbreviation: string, percentage: number, more: object = {}) => ({
    titleId: abbreviation,
    abbreviation,
    fullName: `${abbreviation} full name`,
    earnedLegs: 2,
    requiredLegs: 3,
    percentage,
    requiredElementTitles: [],
    isEarned: false,
    prerequisiteMet: true,
    ...more,
  });

  it('renders nothing when the dog has nothing started', () => {
    const { container } = render(<TitleProgressSection dogId="dog-1" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('tells the owner why a run is missing even when there is no ring to show', () => {
    progress.value = { progressBySport: {}, uncountedCount: 1, isLoading: false } as never;
    render(<TitleProgressSection dogId="dog-1" />);

    expect(screen.getByText(/1 qualifying run is not counted toward titles/i)).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('rings the three titles closest to done, and links to the Titles view', () => {
    progress.value = {
      progressBySport: {
        'scent-work': [
          ring('SCN', 33),
          ring('SIN', 90),
          ring('SEN', 66),
          ring('SBN', 50),
          ring('SWN', 99, { requiredElementTitles: ['SCN', 'SIN'] }),
        ],
      },
      isLoading: false,
    };
    render(<TitleProgressSection dogId="dog-1" />);

    expect(screen.getAllByRole('listitem').map(li => li.textContent)).toEqual([
      '2/3SINSIN full name',
      '2/3SENSEN full name',
      '2/3SBNSBN full name',
    ]);
    expect(screen.getByRole('link', { name: 'All titles' })).toHaveAttribute(
      'href',
      '/?section=titles'
    );
  });

  it('does not ring untouched or prerequisite-locked catalogue titles', () => {
    progress.value = {
      progressBySport: {
        'scent-work': [
          { isEarned: false, isSuperseded: false, prerequisiteMet: true, earnedLegs: 0 },
          { isEarned: false, isSuperseded: false, prerequisiteMet: false, earnedLegs: 2 },
        ],
      },
      isLoading: false,
    };
    const { container } = render(<TitleProgressSection dogId="dog-1" />);
    expect(container).toBeEmptyDOMElement();
  });

  /**
   * The count's whole job is to exclude the catalogue a dog has never touched,
   * and it leans on `prerequisiteMet` / `earnedLegs`. A hand-shaped literal
   * can't catch a projection that drops either field upstream, so these run
   * REAL engine output through the component.
   */
  describe('with real title-engine output', () => {
    const akcLevels = levelResolverForTemplate({ sport_code: 'akc-scent-work' }, AKC_FLAT_LEVELS);

    function renderWithLegs(legs: Parameters<typeof computeTitleProgress>[0]) {
      progress.value = {
        progressBySport: {
          'akc-scent-work': computeTitleProgress(legs, buildAkcScentWorkTitles(), akcLevels),
        },
        isLoading: false,
      };
      return render(<TitleProgressSection dogId="dog-1" />);
    }

    it('rings nothing for a dog that has never trialed', () => {
      // 49 seeded titles, 7 of them immediately pursuable — none of them started.
      const { container } = renderWithLegs([]);
      expect(container).toBeEmptyDOMElement();
    });

    it('rings only the title the dog has actually started', () => {
      renderWithLegs([
        {
          id: 'leg-0',
          source: 'platform' as const,
          element: 'Container',
          level: 'Novice',
          trial_date: '2026-03-01',
          show_name: 'Spring Trial',
        },
      ]);
      expect(screen.getAllByRole('listitem').map(li => li.textContent)).toEqual([
        '1/3SCNScent Work Container Novice',
      ]);
    });
  });
});
