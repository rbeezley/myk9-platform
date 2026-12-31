/**
 * MYK9-633: Magazine repeated the entry CTA twice (StickyNav /
 * FinalEditorialBand) — the same shape MYK9-565 fixed on Monogram. Exactly
 * one entry CTA at desktop width (the header nav), plus exactly one more —
 * a mobile-only sticky bottom bar reusing the same copy — below 640px.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { scrollHeroEnterAway } from '@/test/utils/scrollHeroEnterAway';
import { MagazineLandingPage } from '../MagazineLandingPage';
import type { MagazineLandingData } from '../types';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';

const baseData: MagazineLandingData = {
  clubName: 'Magazine Kennel Club',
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
  monogramLetters: 'MKC',
  coverCaption: null,
  officers: [],
};

vi.mock('../useMagazineLandingData', () => ({
  useMagazineLandingData: () => baseData,
}));

describe('MagazineLandingPage — entry CTA count (MYK9-633)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    mockViewportWidth(1280);
  });

  it('renders exactly one entry CTA at desktop width', () => {
    mockViewportWidth(1280);
    const { container } = render(
      <MagazineLandingPage
        show={{ id: 'show-1', name: baseData.showName } as never}
        trial={null}
        allTrials={[]}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );

    expect(container.querySelectorAll(`a[href="${baseData.entryWizardUrl}"]`)).toHaveLength(1);
  });

  it('offers only the hero button at the top of a 375px page (MYK9-3869)', () => {
    mockViewportWidth(375);
    render(
      <MagazineLandingPage
        show={{ id: 'show-1', name: baseData.showName } as never}
        trial={null}
        allTrials={[]}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );

    expect(screen.getAllByRole('link', { name: /enter the trial/i })).toHaveLength(1);
  });

  it('adds the bottom bar, same name and href, once the hero button scrolls away', () => {
    mockViewportWidth(375);
    scrollHeroEnterAway('.mz-enter');
    render(
      <MagazineLandingPage
        show={{ id: 'show-1', name: baseData.showName } as never}
        trial={null}
        allTrials={[]}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );

    const bar = screen.getByRole('region', { name: /enter the trial/i });
    // The hero's button, the strip's, and the bar's: one name, one copy, one destination.
    const links = screen.getAllByRole('link', { name: /enter the trial/i });
    expect(links).toHaveLength(3);
    expect(links).toContain(within(bar).getByRole('link', { name: /enter the trial/i }));
    expect(new Set(links.map(link => link.textContent?.trim().toLowerCase())).size).toBe(1);
    for (const link of links) {
      expect(link).toHaveAttribute('href', baseData.entryWizardUrl);
    }
    // No differently named link to the same place slipped in beside them.
    expect(document.querySelectorAll(`a[href="${baseData.entryWizardUrl}"]`)).toHaveLength(3);
  });
});

describe('MagazineLandingPage, the cover (MYK9-3366)', () => {
  const page = (city?: string) =>
    render(
      <MagazineLandingPage
        show={{ id: 'show-1', name: baseData.showName, city } as never}
        trial={null}
        allTrials={[]}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );

  it('sets the dates as the cover art when the show has no photograph', () => {
    const { container } = page('Tulsa');

    expect(container.querySelector('.mz-typeart__days')).toHaveTextContent('1\u20133');
    expect(container.querySelector('.mz-typeart__month')).toHaveTextContent('August in Tulsa');
  });

  it('names only the month when the show has no city', () => {
    const { container } = page();

    expect(container.querySelector('.mz-typeart__month')).toHaveTextContent(/^August$/);
  });

  it('shows the uploaded photograph and its caption instead of the date artwork', () => {
    Object.assign(baseData, {
      coverImageUrl: 'https://example.com/cover.jpg',
      coverCaption: 'Photograph by the trial committee',
    });
    const { container } = page('Tulsa');
    Object.assign(baseData, { coverImageUrl: null, coverCaption: null });

    const image = container.querySelector('.mz-art img');
    expect(image).toHaveAttribute('src', 'https://example.com/cover.jpg');
    expect(image).toHaveAttribute('alt', `${baseData.showName} cover photograph`);
    expect(container.querySelector('.mz-art figcaption')).toHaveTextContent(
      'Photograph by the trial committee'
    );
    expect(container.querySelector('.mz-typeart')).toBeNull();
  });

  it('offers no Classes link when the show has no classes to see', () => {
    const { container } = page();

    expect(container.querySelector('nav a[href*="classes"]')).toBeNull();
  });
});
