/**
 * MYK9-633: Gazette repeated the entry CTA twice (StickyNav /
 * FinalCtaSection) — the same shape MYK9-565 fixed on Monogram. Exactly one
 * entry CTA at desktop width (the header nav), plus exactly one more — a
 * mobile-only sticky bottom bar reusing the same copy — below 640px.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { scrollHeroEnterAway } from '@/test/utils/scrollHeroEnterAway';
import { GazetteLandingPage } from '../GazetteLandingPage';
import { PendingEntryCopyProvider } from '@/features/_shared/landing/PendingEntryCopyContext';
import { CARD_PAUSED_COPY, pendingEntryCopy } from '@/features/_shared/landing/pendingEntryCopy';
import type { GazetteLandingData } from '../types';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';

vi.mock('../../fonts', () => ({ ensureGazetteFontsLoaded: vi.fn() }));

const baseData: GazetteLandingData = {
  clubName: 'Gazette Kennel Club',
  showName: 'Heartland Scent Work Classic',
  showSubtitle: 'AKC Licensed Trial',
  welcomeText: null,
  trialChairName: null,
  trialChairTitle: null,
  entryOpenDate: '2098-04-01',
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
  secretaryPhone: null,
  licenseLanguage: 'AKC Licensed Trial',
  memberClubLanguage: 'A member club of the American Kennel Club.',
  journeySteps: [],
  entryWizardUrl: '/shows/show-1/register',
  officers: [],
};

vi.mock('../useGazetteLandingData', () => ({
  useGazetteLandingData: () => baseData,
}));

describe('GazetteLandingPage — entry CTA count (MYK9-633)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    mockViewportWidth(1280);
  });

  it('names the show in the page heading', () => {
    render(
      <GazetteLandingPage
        show={{ id: 'show-1', name: baseData.showName } as never}
        trial={null}
        allTrials={[]}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );

    expect(screen.getByRole('heading', { level: 1, name: baseData.showName })).toBeInTheDocument();
  });

  it('renders exactly one entry CTA at desktop width', () => {
    mockViewportWidth(1280);
    const { container } = render(
      <GazetteLandingPage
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
      <GazetteLandingPage
        show={{ id: 'show-1', name: baseData.showName } as never}
        trial={null}
        allTrials={[]}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );

    expect(screen.getAllByRole('link', { name: /^enter this show$/i })).toHaveLength(1);
  });

  it('adds the bottom bar, same name and href, once the hero button scrolls away', () => {
    mockViewportWidth(375);
    scrollHeroEnterAway('.gz-hero__enter');
    render(
      <GazetteLandingPage
        show={{ id: 'show-1', name: baseData.showName } as never}
        trial={null}
        allTrials={[]}
        hasEntryClassInventory
        entryPendingReason={undefined}
      />
    );

    const bar = screen.getByRole('region', { name: /^enter this show$/i });
    // The hero's button, the strip's, and the bar's: one name, one copy, one destination.
    const links = screen.getAllByRole('link', { name: /^enter this show$/i });
    expect(links).toHaveLength(3);
    expect(links).toContain(within(bar).getByRole('link', { name: /^enter this show$/i }));
    expect(new Set(links.map(link => link.textContent?.trim().toLowerCase())).size).toBe(1);
    for (const link of links) {
      expect(link).toHaveAttribute('href', baseData.entryWizardUrl);
    }
    // No differently named link to the same place slipped in beside them.
    expect(document.querySelectorAll(`a[href="${baseData.entryWizardUrl}"]`)).toHaveLength(3);
  });
});

const copyFor = (
  hasEntryClassInventory: boolean,
  entryPendingReason: Parameters<typeof pendingEntryCopy>[0]['entryPendingReason']
) =>
  pendingEntryCopy({
    hasEntryClassInventory,
    entryPendingReason,
    entryOpenDate: baseData.entryOpenDate,
    timezone: baseData.timezone,
  });

describe('GazetteLandingPage: entries not open yet with classes assigned', () => {
  it('says when entries open and never claims classes are missing', () => {
    mockViewportWidth(1280);
    const { container } = render(
      <PendingEntryCopyProvider value={copyFor(true, 'not_yet_open')}>
        <GazetteLandingPage
          show={{ id: 'show-1', name: baseData.showName } as never}
          trial={null}
          allTrials={[]}
          hasEntryClassInventory
          entryPendingReason="not_yet_open"
        />
      </PendingEntryCopyProvider>
    );

    expect(screen.getAllByText('Opens Apr 1').length).toBeGreaterThan(0);
    expect(container.textContent).toContain('Entries open');
    expect(container.textContent).toContain('Apr 1');
    expect(container.textContent).not.toMatch(
      /classes are assigned|assign classes|Classes pending/
    );
    expect(container.querySelectorAll(`a[href="${baseData.entryWizardUrl}"]`)).toHaveLength(0);
  });

  it.each(['not_yet_open', 'window_unknown', 'online_setting_unknown'] as const)(
    'withholds the Enter CTA for %s exactly as before',
    reason => {
      mockViewportWidth(1280);
      const { container } = render(
        <PendingEntryCopyProvider value={copyFor(true, reason)}>
          <GazetteLandingPage
            show={{ id: 'show-1', name: baseData.showName } as never}
            trial={null}
            allTrials={[]}
            hasEntryClassInventory
            entryPendingReason={reason}
          />
        </PendingEntryCopyProvider>
      );
      expect(container.querySelectorAll(`a[href="${baseData.entryWizardUrl}"]`)).toHaveLength(0);
    }
  );

  it.each(['window_unknown', 'online_setting_unknown'] as const)(
    'never claims an opening date or missing classes for %s',
    reason => {
      mockViewportWidth(1280);
      const { container } = render(
        <PendingEntryCopyProvider value={copyFor(true, reason)}>
          <GazetteLandingPage
            show={{ id: 'show-1', name: baseData.showName } as never}
            trial={null}
            allTrials={[]}
            hasEntryClassInventory
            entryPendingReason={reason}
          />
        </PendingEntryCopyProvider>
      );
      expect(screen.getAllByText('Not open yet').length).toBeGreaterThan(0);
      expect(container.textContent).not.toMatch(/Opens |Entries open |classes are assigned/);
    }
  );

  it('keeps the missing-classes copy for a show confirmed to have none', () => {
    mockViewportWidth(1280);
    const { container } = render(
      <PendingEntryCopyProvider value={copyFor(false, undefined)}>
        <GazetteLandingPage
          show={{ id: 'show-1', name: baseData.showName } as never}
          trial={null}
          allTrials={[]}
          hasEntryClassInventory={false}
          entryPendingReason={undefined}
        />
      </PendingEntryCopyProvider>
    );

    expect(screen.getAllByText('Classes pending').length).toBeGreaterThan(0);
    expect(container.textContent).toContain('assign classes');
  });
});

describe('GazetteLandingPage — card entries paused (MYK9-2192)', () => {
  it('makes no open-entries claim when card entries are paused', () => {
    render(
      <PendingEntryCopyProvider value={CARD_PAUSED_COPY}>
        <GazetteLandingPage
          show={{ id: 'show-1', name: 'x' } as never}
          trial={null}
          allTrials={[]}
          hasEntryClassInventory
          entryPendingReason="card_entries_paused"
        />
      </PendingEntryCopyProvider>
    );
    expect(screen.queryByText(/is now open for entries/)).not.toBeInTheDocument();
  });
});
