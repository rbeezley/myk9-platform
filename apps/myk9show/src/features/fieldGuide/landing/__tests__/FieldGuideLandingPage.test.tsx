/**
 * MYK9-633: Field Guide repeated the entry CTA twice (TopStrip /
 * FinalCtaSection) — the same shape MYK9-565 fixed on Monogram. Exactly one
 * entry CTA at desktop width (the top strip), plus exactly one more — a
 * mobile-only sticky bottom bar reusing the same copy — below 640px.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@/test/utils/testUtils';
import { FieldGuideLandingPage } from '../FieldGuideLandingPage';
import { clubTheme } from '@/features/_shared/landing/clubTheme';
import type { LandingData } from '@/features/_shared/landing/landingData';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';

vi.mock('../../fonts', () => ({ ensureFieldGuideParkFontsLoaded: vi.fn() }));

const baseData: LandingData = {
  clubName: 'Field Guide Kennel Club',
  showName: 'Heartland Scent Work Classic',
  showSubtitle: 'FIELD GUIDE · AKC-2026 · REV 01',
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
};

vi.mock('@/features/_shared/landing/useLandingShowData', () => ({
  useLandingShowData: () => baseData,
}));

describe('FieldGuideLandingPage — entry CTA count (MYK9-633)', () => {
  afterEach(() => {
    mockViewportWidth(1280);
  });

  it('renders exactly one entry CTA at desktop width', () => {
    mockViewportWidth(1280);
    const { container } = render(
      <FieldGuideLandingPage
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
      <FieldGuideLandingPage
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
      <FieldGuideLandingPage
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

  it('links each section it renders, including a schedule made of notes only', () => {
    baseData.houseRulesNotes = 'Crate in your car.';
    render(<FieldGuideLandingPage show={null} trial={null} allTrials={[]} />);
    const nav = screen.getByRole('navigation', { name: 'Show sections' });
    const targets = within(nav)
      .getAllByRole('link')
      .map(link => link.getAttribute('href'));
    expect(targets).toEqual(['#schedule', '#venue', '#entry-info']);
    for (const target of targets) {
      expect(document.querySelector(target ?? '')).not.toBeNull();
    }
    baseData.houseRulesNotes = null;
  });

  it('wears the club’s color and logo, with the drawn emblem when the logo fails', () => {
    const { container } = render(
      <FieldGuideLandingPage
        show={
          { id: 'show-1', accentColor: '#f2c200', logoUrl: 'https://club.test/logo.png' } as never
        }
        trial={null}
        allTrials={[]}
      />
    );
    const page = container.querySelector<HTMLElement>('.fgl');
    expect(page?.style.getPropertyValue('--fgl-club')).toBe('#f2c200');
    // A light color takes dark text on its fill, and is darkened where it is text on cream.
    expect(page?.style.getPropertyValue('--fgl-on-club')).toBe('#1d2b3a');
    expect(page?.style.getPropertyValue('--fgl-club-ink')).toBe(
      clubTheme('#f2c200', '#23523a', '#fbf5e6').ink
    );

    const emblem = { name: 'Emblem for Field Guide Kennel Club' };
    // Masthead and footer both wear the logo, and both fall back.
    const logos = screen.getAllByRole('img', { name: 'Field Guide Kennel Club logo' });
    expect(logos).toHaveLength(2);
    expect(screen.queryAllByRole('img', emblem)).toHaveLength(0);
    logos.forEach(logo => fireEvent.error(logo));
    expect(screen.getAllByRole('img', emblem)).toHaveLength(2);
  });
});

describe('FieldGuideLandingPage — Directions target (MYK9-3419)', () => {
  const targets = (show: Record<string, string>) => {
    render(
      <FieldGuideLandingPage
        show={{ id: 'show-1', name: baseData.showName, ...show } as never}
        trial={null}
        allTrials={[]}
      />
    );
    return screen
      .getAllByRole('link', { name: /directions/i })
      .map(link => new URL(link.getAttribute('href') ?? '').searchParams.get('destination'));
  };

  it('targets the whole typed address, not just the town', () => {
    const location = '100 Dog Show Lane, Tulsa, OK 74101';

    expect(targets({ location, city: 'Tulsa', state: 'OK' })).toEqual([location, location]);
  });

  it('targets the separate street fields when nothing is typed in one field', () => {
    const show = {
      venueName: 'Expo Hall',
      address: '100 Dog Show Lane',
      city: 'Tulsa',
      state: 'OK',
      zipCode: '74101',
    };
    const full = 'Expo Hall, 100 Dog Show Lane, Tulsa, OK 74101';

    expect(targets(show)).toEqual([full, full]);
  });
});
