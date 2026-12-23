/**
 * MYK9-633: Poster repeated the entry CTA twice (StickyNav /
 * FinalCtaSection) — the same shape MYK9-565 fixed on Monogram. Exactly one
 * entry CTA at desktop width (the hero button, until it scrolls under the strip), plus one more —
 * a mobile-only sticky bottom bar reusing the same copy — below 640px.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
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

  it('renders exactly two entry CTAs (hero + sticky bar) at 375px', () => {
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

  it('uses identical copy for the hero and mobile sticky CTAs', () => {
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
    delete baseData.feeToday;
  });

  it('bills what a new entry pays today, not the first fee row', () => {
    baseData.fees = [{ label: 'First entry', amount: '$30.00', sub: 'per dog, per class' }];
    baseData.feeToday = '$35.00';

    expect(renderPage().container.querySelector('.po-price dd')?.textContent).toBe(
      '$35.00 per dog, per class'
    );
    baseData.fees = [];
  });

  it('offers no Classes link when there are no classes to show', () => {
    const { container } = renderPage();

    expect(container.querySelector('.po-sticky-nav a[href*="classes"]')).toBeNull();
  });
});

describe('PosterLandingPage — the Enter button hands over to the strip (MYK9-3366)', () => {
  const box = (top: number, height: number) => ({ top, height, bottom: top + height }) as DOMRect;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // The strip sits under the app header, so its bottom edge is at 96px.
  function scrollHeroButtonTo(top: number) {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.classList.contains('po-enter')) return box(top, 48);
      if (this.classList.contains('po-sticky-nav')) return box(48, 48);
      return box(0, 0);
    });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
  }

  it('offers Enter in the strip only while the hero button is under it', () => {
    const { container } = render(
      <PosterLandingPage
        show={{ id: 'show-1', name: baseData.showName } as never}
        trial={null}
        allTrials={[]}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );
    const stripEnter = () => container.querySelector('.po-sticky-nav__enter');

    scrollHeroButtonTo(400);
    expect(stripEnter()).toBeNull();

    // Still inside the viewport, but behind the header and strip.
    scrollHeroButtonTo(50);
    expect(stripEnter()).toHaveAttribute('href', baseData.entryWizardUrl);

    scrollHeroButtonTo(400);
    expect(stripEnter()).toBeNull();
  });
});
