import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { Routes, Route } from 'react-router-dom';
import { render } from '@/test/utils/testUtils';
import DogDetailsTabs from './DogDetailsTabs';
import type { Dog } from '@/types/dog-types';

// Mock all lazy-loaded section components — they make real API calls
vi.mock('@/components/dogs/DogDetails/TrainingJournal/TrainingSection', () => ({
  default: () => <div>training section</div>,
}));
vi.mock('@/components/dogs/DogDetails/HealthRecords/HealthRecordsSection', () => ({
  default: () => <div>health records section</div>,
}));
vi.mock('@/components/dogs/DogDetails/Competitions/UpcomingShows/UpcomingShowsSection', () => ({
  default: () => <div>upcoming shows section</div>,
}));
vi.mock('@/components/dogs/DogDetails/Competitions/PastResults/PastResultsSection', () => ({
  default: () => <div>past results section</div>,
}));
vi.mock('@/components/dogs/DogDetails/Competitions/Achievements/AchievementsSection', () => ({
  default: () => <div>achievements section</div>,
}));
vi.mock('@/components/dogs/DogDetails/TitleTracking/TitleProgressSection', () => ({
  default: () => <div>title progress section</div>,
}));
vi.mock('@/components/dogs/DogDetails/Pedigree/PedigreeSection', () => ({
  default: () => <div>pedigree section</div>,
}));
vi.mock('@/components/common/ActivityTimeline', () => ({
  default: () => <div>activity timeline</div>,
}));
vi.mock('@/components/dogs/DogDetails/Statistics/PerformanceStatisticsSection', () => ({
  default: () => <div>statistics section</div>,
}));

vi.mock('@/hooks/useSubscriptionGate', () => ({
  useSubscriptionGate: vi.fn(),
}));

// PremiumReadOnlyNotice reads the switch itself: it offers an upgrade only
// while the switch is known to be off (MYK9-2598).
const switchState = vi.hoisted(() => ({ included: false as boolean | null }));
vi.mock('@/features/entitlement/usePremiumIncluded', () => ({
  usePremiumIncluded: () => ({ included: switchState.included, readAt: null }),
}));

// The real useEntitlement runs; only the query layer under it is mocked, and it
// answers, because the notice waits for a real account answer (MYK9-2598).
vi.mock('@/services/database/entitlement/context', () => ({
  fetchOwnEntitlementContext: () =>
    Promise.resolve({
      evaluated_at: new Date().toISOString(),
      paid_tier: 'free',
      paid_expires_at: null,
      grant_type: null,
      grant_status: null,
      grant_starts_at: null,
      grant_ends_at: null,
      scored_show_count: 0,
    }),
}));
vi.mock('@/services/database/entitlement/premiumIncluded', () => ({
  fetchPremiumIncluded: () => Promise.resolve(false),
}));
vi.mock('@/hooks/useAuthContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/hooks/useAuthContext')>();
  return {
    ...actual,
    useAuthContext: () => ({ ...actual.useAuthContext(), user: { id: 'user-1' } }),
  };
});

// Enable all tabs so BlurGate behavior is tested regardless of release flags
vi.mock('@/config/features', () => ({
  features: {
    titleTracking: true,
    trainingJournal: true,
    healthRecords: true,
    pedigree: true,
    showRegistration: false,
    myEntries: false,
    calendar: false,
    showDay: false,
    analytics: false,
  },
}));

import { useSubscriptionGate } from '@/hooks/useSubscriptionGate';
import { fromPartial } from '@total-typescript/shoehorn';

const mockDog = fromPartial<Dog>({
  id: 'dog-1',
  name: 'Buddy',
  callName: 'Buddy',
  breed: 'Border Collie',
  dateOfBirth: '2020-01-01',
  sex: 'male',
  ownerId: 'user-1',
});

function setFree() {
  vi.mocked(useSubscriptionGate).mockReturnValue({
    isPremium: false,
    canAuthorizePremium: false,
    tier: 'free',
    isExpired: false,
    isInTrial: false,
    isEarlyAdopter: false,
    foundingUntil: null,
    premiumIncluded: false,
    hasPaidSubscription: false,
    isLoading: false,
  });
}

function setPremium() {
  vi.mocked(useSubscriptionGate).mockReturnValue({
    isPremium: true,
    canAuthorizePremium: true,
    tier: 'premium',
    isExpired: false,
    isInTrial: false,
    isEarlyAdopter: false,
    foundingUntil: null,
    premiumIncluded: false,
    hasPaidSubscription: false,
    isLoading: false,
  });
}

/** Display tier says Premium, but the entitlement read is not trusted. */
function setUntrustedPremium() {
  vi.mocked(useSubscriptionGate).mockReturnValue({
    isPremium: true,
    canAuthorizePremium: false,
    tier: 'premium',
    isExpired: false,
    isInTrial: false,
    isEarlyAdopter: false,
    foundingUntil: null,
    premiumIncluded: false,
    hasPaidSubscription: false,
    isLoading: false,
  });
}

/** The `premium_included` switch is unknown: no successful read yet. */
function setSwitchUnknown() {
  vi.mocked(useSubscriptionGate).mockReturnValue({
    isPremium: false,
    canAuthorizePremium: false,
    tier: 'free',
    isExpired: false,
    isInTrial: false,
    isEarlyAdopter: false,
    foundingUntil: null,
    premiumIncluded: null,
    hasPaidSubscription: false,
    isLoading: true,
  });
  switchState.included = null;
}

/** Renders DogDetailsTabs behind a route so location/back/forward work. */
function renderAt(initialRoute: string, dog: Dog = mockDog) {
  return render(
    <Routes>
      <Route path="/dogs/:id" element={<DogDetailsTabs dog={dog} canEditRegistrations={false} />} />
    </Routes>,
    { initialRoute }
  );
}

describe('DogDetailsTabs navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    switchState.included = false;
    setFree();
  });

  describe('default Overview', () => {
    it('selects Overview with no section state in the URL', () => {
      renderAt('/dogs/dog-1');
      expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
        'aria-selected',
        'true'
      );
    });

    it('starts Overview with the next show and no duplicate registration empty state', async () => {
      renderAt('/dogs/dog-1');
      expect(await screen.findByRole('heading', { name: 'Next show' })).toBeInTheDocument();
      expect(screen.queryByText('No Registrations Found')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: 'Manage registrations' })
      ).not.toBeInTheDocument();
      expect(screen.queryByRole('tab', { name: /activity/i })).not.toBeInTheDocument();
    });

    it('renders exactly one Next show heading (not repeated per view)', async () => {
      renderAt('/dogs/dog-1');
      expect(await screen.findAllByRole('heading', { name: 'Next show' })).toHaveLength(1);
    });

    // MYK9-478: registrations are consulted rarely and the identity rail
    // already summarises them, so Overview carries none of it.
    it('carries no registrations section', () => {
      renderAt('/dogs/dog-1');
      expect(screen.queryByRole('heading', { name: /registration/i })).toBeNull();
      expect(screen.queryByText('No Registrations Found')).toBeNull();
    });
  });

  describe('Shows and Titles', () => {
    it('opens Shows with upcoming shows only', async () => {
      renderAt('/dogs/dog-1?section=shows');
      expect(screen.getByRole('tab', { name: 'Shows' })).toHaveAttribute('aria-selected', 'true');
      expect(await screen.findByText('upcoming shows section')).toBeInTheDocument();
      expect(screen.queryByText('past results section')).not.toBeInTheDocument();
    });

    it('opens Titles with title progress and achievements', async () => {
      setPremium();
      renderAt('/dogs/dog-1?section=titles');
      expect(await screen.findByText('title progress section')).toBeInTheDocument();
      expect(await screen.findByText('achievements section')).toBeInTheDocument();
    });

    it.each(['section=statistics', 'section=titles&view=statistics'])(
      'opens charts and every result together from ?%s',
      async query => {
        setPremium();
        renderAt(`/dogs/dog-1?${query}`);
        expect(screen.getByRole('tab', { name: 'Statistics' })).toHaveAttribute(
          'aria-selected',
          'true'
        );
        expect(await screen.findByText('statistics section')).toBeInTheDocument();
        expect(await screen.findByText('past results section')).toBeInTheDocument();
      }
    );

    it('lists the five tabs in order', () => {
      renderAt('/dogs/dog-1');
      expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual([
        'Overview',
        'Shows',
        'Titles',
        'Statistics',
        'Records',
      ]);
    });
  });

  describe('Records secondary views', () => {
    it('opens Records with Health as the default secondary view', async () => {
      renderAt('/dogs/dog-1?section=records');
      expect(screen.getByRole('tab', { name: 'Records' })).toHaveAttribute('aria-selected', 'true');
      expect(
        await screen.findByRole('heading', { name: 'Records are read-only' })
      ).toBeInTheDocument();
      expect(await screen.findByText('health records section')).toBeInTheDocument();
    });

    it('opens the requested Records secondary view (Training)', async () => {
      renderAt('/dogs/dog-1?section=records&view=training');
      expect(
        await screen.findByRole('heading', { name: 'Records are read-only' })
      ).toBeInTheDocument();
      expect(await screen.findByText('training section')).toBeInTheDocument();
    });

    it('opens the requested Records secondary view (Pedigree)', async () => {
      renderAt('/dogs/dog-1?section=records&view=pedigree');
      expect(
        await screen.findByRole('heading', { name: 'Records are read-only' })
      ).toBeInTheDocument();
      expect(await screen.findByText('pedigree section')).toBeInTheDocument();
    });
  });

  describe('legacy tab link mapping', () => {
    it.each([
      ['tab=registrations', 'Overview'],
      ['tab=competitions', 'Shows'],
      ['tab=title-progress', 'Titles'],
      ['tab=statistics', 'Statistics'],
      ['section=career', 'Shows'],
      ['section=titles', 'Titles'],
      ['tab=health-records', 'Records'],
      ['tab=training-journal', 'Records'],
      ['tab=pedigree', 'Records'],
    ])('maps legacy ?%s to the %s section', (query, expectedTopLevel) => {
      renderAt(`/dogs/dog-1?${query}`);
      expect(screen.getByRole('tab', { name: expectedTopLevel })).toHaveAttribute(
        'aria-selected',
        'true'
      );
    });

    it('maps legacy tab=title-progress to the Title Progress secondary view', () => {
      renderAt('/dogs/dog-1?tab=title-progress');
      expect(screen.getByText('Premium Feature')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Title Progress' })).toBeInTheDocument();
    });
  });

  describe('copied deep links', () => {
    it('a copied Records/Pedigree link opens directly on that view', async () => {
      renderAt('/dogs/dog-1?section=records&view=pedigree');
      expect(screen.getByRole('tab', { name: 'Records' })).toHaveAttribute('aria-selected', 'true');
      expect(await screen.findByText('pedigree section')).toBeInTheDocument();
    });
  });

  describe('Back/Forward behavior', () => {
    // Uses a real BrowserRouter (not MemoryRouter) so window.history.back()/
    // forward() exercise the same popstate path a real Back button does.
    // MYK9-930, owner decision 5: a section change REPLACES the history entry, so
    // Back leaves the dog instead of stepping back through sections.
    it('moving from Overview to Shows adds no history entry, so Back leaves the dog', async () => {
      window.history.pushState({}, '', '/dogs/dog-1');
      const { user } = render(
        <Routes>
          <Route
            path="/dogs/:id"
            element={<DogDetailsTabs dog={mockDog} canEditRegistrations={false} />}
          />
        </Routes>,
        { initialRoute: '' }
      );
      const entriesBefore = window.history.length;

      await user.click(screen.getByRole('tab', { name: 'Shows' }));
      expect(screen.getByRole('tab', { name: 'Shows' })).toHaveAttribute('aria-selected', 'true');
      expect(window.location.search).toContain('section=shows');
      expect(window.history.length).toBe(entriesBefore);

      await user.click(screen.getByRole('tab', { name: 'Overview' }));
      expect(window.history.length).toBe(entriesBefore);
    });
  });

  describe('lock discovery', () => {
    it('free user: Shows stays usable', async () => {
      renderAt('/dogs/dog-1?section=shows');
      expect(await screen.findByText('upcoming shows section')).toBeInTheDocument();
      expect(screen.queryByText('Premium Feature')).not.toBeInTheDocument();
    });

    it('free user: Title Progress is locked', () => {
      renderAt('/dogs/dog-1?section=titles');
      expect(screen.getByText('Premium Feature')).toBeInTheDocument();
      expect(
        screen.getByText("Monitor your dog's progress toward titles and certifications.")
      ).toBeInTheDocument();
    });

    it('free user: charts are locked and the results stay readable', async () => {
      renderAt('/dogs/dog-1?section=statistics');
      expect(await screen.findByText('past results section')).toBeInTheDocument();
      expect(screen.getByText('Premium Feature')).toBeInTheDocument();
      // BlurGate still draws the section behind its blur, so the lock is what is asserted.
      expect(screen.getByText(/Visualize your dog's performance trends/)).toBeInTheDocument();
    });

    it('free user: Records exposes one coherent locked treatment for Health', async () => {
      renderAt('/dogs/dog-1?section=records');
      expect(
        await screen.findByRole('heading', { name: 'Records are read-only' })
      ).toBeInTheDocument();
      expect(await screen.findByText('health records section')).toBeInTheDocument();
    });

    it('premium user: no BlurGate overlay on Titles', async () => {
      setPremium();
      renderAt('/dogs/dog-1?section=titles');
      // Await the section before asserting the overlay is absent: the sections are
      // `lazy()`-loaded, so a synchronous query would run against the Suspense
      // skeleton and pass vacuously (and `getByText` for the section would fail
      // outright unless an earlier test had already warmed the lazy import).
      expect(await screen.findByText('title progress section')).toBeInTheDocument();
      expect(screen.queryByText('Premium Feature')).not.toBeInTheDocument();
    });

    it('premium user: no BlurGate overlay on Records/Pedigree', async () => {
      setPremium();
      renderAt('/dogs/dog-1?section=records&view=pedigree');
      expect(await screen.findByText('pedigree section')).toBeInTheDocument();
      expect(screen.queryByText('Premium Feature')).not.toBeInTheDocument();
    });

    it('untrusted entitlement: Records stays read-only even though display says Premium', async () => {
      // The legacy profile fallback can keep `isPremium` true when the trusted
      // entitlement read is unavailable. Offering add/edit there would surface
      // controls the server rejects, so writes key on `canAuthorizePremium`.
      setUntrustedPremium();
      renderAt('/dogs/dog-1?section=records');
      expect(
        await screen.findByRole('heading', { name: 'Records are read-only' })
      ).toBeInTheDocument();
      expect(await screen.findByText('health records section')).toBeInTheDocument();
    });

    it('switch unknown: Records offers no write and no upgrade copy', async () => {
      setSwitchUnknown();
      renderAt('/dogs/dog-1?section=records&view=pedigree');
      expect(await screen.findByText('pedigree section')).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: 'Records are read-only' })
      ).not.toBeInTheDocument();
      expect(screen.queryByText('Upgrade to Premium')).not.toBeInTheDocument();
    });

    it('untrusted entitlement: the DISPLAY lock on Title Progress stays open', async () => {
      // Display and authorization are separate axes — an untrusted read must
      // not slam a blur gate over a view-only Premium panel.
      setUntrustedPremium();
      renderAt('/dogs/dog-1?section=titles');
      expect(await screen.findByText('title progress section')).toBeInTheDocument();
      expect(screen.queryByText('Premium Feature')).not.toBeInTheDocument();
    });
  });

  describe('secretary role', () => {
    it('renders Registrations and read-only Vaccinations, no tab strip', () => {
      render(<DogDetailsTabs dog={mockDog} role="secretary" canEditRegistrations={false} />);
      expect(screen.getByRole('heading', { name: 'Vaccinations' })).toBeInTheDocument();
      expect(screen.queryByRole('tab', { name: 'Titles' })).not.toBeInTheDocument();
    });
  });
});
