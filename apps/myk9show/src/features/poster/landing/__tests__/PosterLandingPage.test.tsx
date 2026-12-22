/**
 * MYK9-633: Poster repeated the entry CTA twice (StickyNav /
 * FinalCtaSection) — the same shape MYK9-565 fixed on Monogram. Exactly one
 * entry CTA at desktop width (the top mono strip), plus exactly one more —
 * a mobile-only sticky bottom bar reusing the same copy — below 640px.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { PosterLandingPage } from '../PosterLandingPage';
import type { PosterLandingData } from '../types';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';

const baseData: PosterLandingData = {
  clubName: 'Poster Kennel Club',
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
  onTheDay: [],
};

vi.mock('../usePosterLandingData', () => ({
  usePosterLandingData: () => baseData,
}));

describe('PosterLandingPage — entry CTA count (MYK9-633)', () => {
  afterEach(() => {
    mockViewportWidth(1280);
  });

  it('renders exactly one entry CTA at desktop width', () => {
    mockViewportWidth(1280);
    const { container } = render(
      <PosterLandingPage
        show={{ id: 'show-1', name: baseData.showName } as never}
        trial={null}
        allTrials={[]}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );

    expect(container.querySelectorAll(`a[href="${baseData.entryWizardUrl}"]`)).toHaveLength(1);
  });

  it('renders exactly two entry CTAs (header + sticky bar) at 375px', () => {
    mockViewportWidth(375);
    const { container } = render(
      <PosterLandingPage
        show={{ id: 'show-1', name: baseData.showName } as never}
        trial={null}
        allTrials={[]}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );

    expect(container.querySelectorAll(`a[href="${baseData.entryWizardUrl}"]`)).toHaveLength(2);
  });

  it('uses identical copy for the header and mobile sticky CTAs', () => {
    mockViewportWidth(375);
    const { container } = render(
      <PosterLandingPage
        show={{ id: 'show-1', name: baseData.showName } as never}
        trial={null}
        allTrials={[]}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );

    const links = container.querySelectorAll(`a[href="${baseData.entryWizardUrl}"]`);
    expect(links).toHaveLength(2);
    for (const link of Array.from(links)) {
      expect(link.textContent?.trim()).toBe('Enter this show');
    }
  });
});

describe('PosterLandingPage — facts on the bill', () => {
  const show = { id: 'show-1', name: baseData.showName };
  const renderPage = () =>
    render(
      <PosterLandingPage show={show as never} trial={null} allTrials={[]} hasEntryClassInventory />
    );

  afterEach(() => {
    baseData.fees = [];
  });

  it('bills the price still on offer, not an ended early discount', () => {
    baseData.fees = [
      { label: 'Early entry (ended)', amount: '$30.00', sub: 'per dog, per class' },
      { label: 'Regular entry', amount: '$35.00', sub: 'per dog, per class' },
    ];
    const price = renderPage().container.querySelector('.po-price dd');

    expect(price?.textContent).toContain('$35.00');
    expect(price?.textContent).not.toContain('$30.00');
  });

  it('names the day-of price beside the first-entry price', () => {
    baseData.fees = [
      { label: 'First entry', amount: '$30.00', sub: 'per dog, per class' },
      { label: 'Day-of entry', amount: '$35.00', sub: 'per dog, per class, day of show' },
    ];

    expect(renderPage().container.querySelector('.po-price dd')?.textContent).toBe(
      '$30.00 per dog, per class; $35.00 day of show'
    );
  });

  it('offers no Classes link when there are no classes to show', () => {
    const { container } = renderPage();

    expect(container.querySelector('.po-sticky-nav a[href="#offered-classes"]')).toBeNull();
  });
});
