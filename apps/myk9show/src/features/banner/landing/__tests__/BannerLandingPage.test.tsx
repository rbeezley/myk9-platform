/**
 * MYK9-633: Banner repeated the entry CTA twice (FlagMasthead /
 * FinalFlagBand) — the same shape MYK9-565 fixed on Monogram. Exactly one
 * entry CTA at desktop width, plus exactly one more — a mobile-only sticky
 * bottom bar reusing the same copy — below 640px.
 *
 * MYK9-633 round 2: the desktop CTA lives in StickyNav, not FlagMasthead —
 * the masthead is not sticky, so its own CTA was unreachable once scrolled
 * past (StickyNav's `position: sticky` keeps it in view at every scroll
 * position).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { scrollHeroEnterAway } from '@/test/utils/scrollHeroEnterAway';
import { BannerLandingPage } from '../BannerLandingPage';
import { deriveBannerBrandColors } from '../../hooks/useBannerBrandColor';
import { bannerColors } from '../../tokens';
import type { BannerLandingData } from '../types';
import { PendingEntryCopyProvider } from '@/features/_shared/landing/PendingEntryCopyContext';
import { CARD_PAUSED_COPY } from '@/features/_shared/landing/pendingEntryCopy';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';

vi.mock('../../fonts', () => ({
  ensureBannerFontsLoaded: vi.fn(),
  BANNER_DISPLAY_FAMILY: "'Inter Tight', system-ui, sans-serif",
  BANNER_BODY_FAMILY: "'Inter', system-ui, sans-serif",
}));

const baseData: BannerLandingData = {
  clubName: 'Banner Kennel Club',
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
  brandColors: deriveBannerBrandColors('#1a5fb4'),
  officers: [],
  onTheDay: [],
};

vi.mock('../useBannerLandingData', () => ({
  useBannerLandingData: () => baseData,
}));

describe('BannerLandingPage — entry CTA count (MYK9-633)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    mockViewportWidth(1280);
  });

  it('renders exactly one entry CTA at desktop width', () => {
    mockViewportWidth(1280);
    render(
      <BannerLandingPage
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
      <BannerLandingPage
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
    scrollHeroEnterAway('.bn-mast__enter');
    render(
      <BannerLandingPage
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

describe('BannerLandingPage — club flag colour (MYK9-751)', () => {
  it("colours the sticky nav's status text with the show's flag, not the default teal", () => {
    mockViewportWidth(1280);
    const { container } = render(
      <BannerLandingPage
        show={{ id: 'show-1', name: baseData.showName } as never}
        trial={null}
        allTrials={[]}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );

    // jsdom resolves no custom properties, so pin both halves of the chain:
    // the status text reads --bn-flag-text, and the page sets it to the club's
    // text-safe flag (MYK9-765: the raw flag can be unreadable on paper).
    const status = container.querySelector<HTMLElement>('.bn-subbar-status');
    expect(status?.style.color).toBe('var(--bn-flag-text)');
    const scope = status?.closest<HTMLElement>('[data-banner]');
    expect(scope?.style.getPropertyValue('--bn-flag-text')).toBe(baseData.brandColors.flagText);
    // Nothing between them re-sets the variable to something else.
    for (let el = status?.parentElement; el && el !== scope; el = el.parentElement) {
      expect(el.style.getPropertyValue('--bn-flag-text')).toBe('');
    }
    // The fixture's flag must differ from the default, or this proves nothing.
    expect(baseData.brandColors.flagText).not.toBe(bannerColors.flag);
  });
});

describe('BannerLandingPage — card entries paused (MYK9-2192)', () => {
  it('makes no open-entries claim when card entries are paused', () => {
    render(
      <PendingEntryCopyProvider value={CARD_PAUSED_COPY}>
        <BannerLandingPage
          show={{ id: 'show-1', name: 'x' } as never}
          trial={null}
          allTrials={[]}
          hasEntryClassInventory
          entryPendingReason="card_entries_paused"
        />
      </PendingEntryCopyProvider>
    );
    expect(screen.queryByText(/Entries open ·/)).not.toBeInTheDocument();
    expect(screen.getAllByText('Card entries paused').length).toBeGreaterThan(0);
  });
});
