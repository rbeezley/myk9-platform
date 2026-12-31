/**
 * MYK9-633: Heritage repeated the entry CTA three times (StickyNav /
 * HeroBlock / FinalCtaBand) — the same shape MYK9-565 fixed on Monogram.
 * Exactly one entry CTA at desktop width (the sticky header nav), plus
 * exactly one more — a mobile-only sticky bottom bar reusing the same
 * copy — below 640px.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { scrollHeroEnterAway } from '@/test/utils/scrollHeroEnterAway';
import { HeritageLandingPage } from '../HeritageLandingPage';
import type { HeritageLandingData } from '../types';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';

vi.mock('../../fonts', async importOriginal => ({
  ...(await importOriginal<typeof import('../../fonts')>()),
  ensureHeritageFontsLoaded: vi.fn(),
}));

const baseData: HeritageLandingData = {
  clubName: 'Heritage Kennel Club',
  showName: 'Heartland Scent Work Classic',
  showSubtitle: 'AKC Licensed Trial',
  welcomeText: null,
  trialChairName: null,
  entryOpenDate: '2026-04-01',
  entryCloseDate: '2099-01-01',
  confirmationDate: null,
  trialStartDate: '2026-08-01',
  trialEndDate: '2026-08-03',
  timezone: 'America/Chicago',
  venueName: 'Expo Hall',
  venueAddress: '100 Dog Show Lane',
  venueCity: 'Tulsa, OK',
  trials: [],
  judges: [],
  entryCount: 12,
  entryLimit: null,
  fees: [],
  accommodations: [],
  vetClinic: null,
  coverImageUrl: null,
  pullQuote: null,
  pullQuoteAttribution: null,
  hospitalityNotes: null,
  awardsDescription: null,
  houseRulesNotes: null,
  secretaryName: null,
  secretaryEmail: null,
  licenseLanguage: 'AKC Licensed Trial',
  memberClubLanguage: 'A member club of the American Kennel Club.',
  journeySteps: [],
  entryWizardUrl: '/shows/show-1/register',
  officers: [],
};

vi.mock('../useHeritageLandingData', () => ({
  useHeritageLandingData: () => baseData,
}));

describe('HeritageLandingPage — entry CTA count (MYK9-633)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    mockViewportWidth(1280);
  });

  it('renders exactly one entry CTA at desktop width', () => {
    mockViewportWidth(1280);
    render(
      <HeritageLandingPage
        show={{ id: 'show-1', name: baseData.showName } as never}
        trial={null}
        allTrials={[]}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );

    expect(screen.getAllByRole('link', { name: /enter this show/i })).toHaveLength(1);
  });

  it('offers only the hero button at the top of a 375px page (MYK9-3869)', () => {
    mockViewportWidth(375);
    render(
      <HeritageLandingPage
        show={{ id: 'show-1', name: baseData.showName } as never}
        trial={null}
        allTrials={[]}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );

    expect(screen.getAllByRole('link', { name: /enter this show/i })).toHaveLength(1);
  });

  it('adds the bottom bar, same name and href, once the hero button scrolls away', () => {
    mockViewportWidth(375);
    scrollHeroEnterAway('.hl-hero__enter');
    render(
      <HeritageLandingPage
        show={{ id: 'show-1', name: baseData.showName } as never}
        trial={null}
        allTrials={[]}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );

    const bar = screen.getByRole('region', { name: /enter this show/i });
    // The hero's button, the strip's, and the bar's: one name, one copy, one destination.
    const links = screen.getAllByRole('link', { name: /enter this show/i });
    expect(links).toHaveLength(3);
    expect(links).toContain(within(bar).getByRole('link', { name: /enter this show/i }));
    expect(new Set(links.map(link => link.textContent?.trim().toLowerCase())).size).toBe(1);
    for (const link of links) {
      expect(link).toHaveAttribute('href', baseData.entryWizardUrl);
    }
    // No differently named link to the same place slipped in beside them.
    expect(document.querySelectorAll(`a[href="${baseData.entryWizardUrl}"]`)).toHaveLength(3);
  });
});

describe('HeritageLandingPage: developer comments', () => {
  it('renders no INTENT comment text for visitors', () => {
    mockViewportWidth(1280);
    render(
      <HeritageLandingPage
        show={{ id: 'show-1', name: baseData.showName } as never}
        trial={null}
        allTrials={[]}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );

    expect(screen.queryByText(/INTENT/)).toBeNull();
  });
});
