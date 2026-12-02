/**
 * MYK9-2686: every styled landing family reads the show's entry window by instant. For a
 * 5:00 PM close the rendered Enter link is present at 4:59 PM and gone at 5:01 PM (the control,
 * not the hook's value), and the visible opening and closing text carries the stored times.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentType } from 'react';
import { cleanup } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { buildEntryWindowDisplay } from '../entryWindowDisplay';
import { deriveBannerBrandColors } from '@/features/banner/hooks/useBannerBrandColor';
import { HeritageLandingPage } from '@/features/heritage/landing/HeritageLandingPage';
import { HeadlineLandingPage } from '@/features/headline/landing/HeadlineLandingPage';
import { GazetteLandingPage } from '@/features/gazette/landing/GazetteLandingPage';
import { FieldGuideLandingPage } from '@/features/fieldGuide/landing/FieldGuideLandingPage';
import { PosterLandingPage } from '@/features/poster/landing/PosterLandingPage';
import { MagazineLandingPage } from '@/features/magazine/landing/MagazineLandingPage';
import { MonogramLandingPage } from '@/features/monogram/landing/MonogramLandingPage';
import { BannerLandingPage } from '@/features/banner/landing/BannerLandingPage';

const ZONE = 'America/Chicago';
const SHOW = {
  entryOpenDate: '2026-12-05T00:00:00+00:00',
  entryOpenTime: '08:00:00',
  entryCloseDate: '2026-12-19T00:00:00+00:00',
  entryCloseTime: '17:00:00',
};

const state = vi.hoisted(() => ({ data: {} as Record<string, unknown> }));

vi.mock('@/features/heritage/landing/useHeritageLandingData', () => ({
  useHeritageLandingData: () => state.data,
}));
vi.mock('@/features/gazette/landing/useGazetteLandingData', () => ({
  useGazetteLandingData: () => state.data,
}));
vi.mock('@/features/fieldGuide/landing/useFieldGuideLandingData', () => ({
  useFieldGuideLandingData: () => state.data,
}));
vi.mock('@/features/poster/landing/usePosterLandingData', () => ({
  usePosterLandingData: () => state.data,
}));
vi.mock('@/features/magazine/landing/useMagazineLandingData', () => ({
  useMagazineLandingData: () => state.data,
}));
vi.mock('@/features/monogram/landing/useMonogramLandingData', () => ({
  useMonogramLandingData: () => state.data,
}));
vi.mock('@/features/banner/landing/useBannerLandingData', () => ({
  useBannerLandingData: () => state.data,
}));

function landingData(): Record<string, unknown> {
  return {
    clubName: 'Window Kennel Club',
    showName: 'Window Classic',
    showSubtitle: 'AKC Licensed Trial',
    welcomeText: null,
    trialChairName: null,
    entryOpenDate: SHOW.entryOpenDate,
    entryCloseDate: SHOW.entryCloseDate,
    entryWindow: buildEntryWindowDisplay(SHOW, [{ id: 't1', date: '2027-01-10', timezone: ZONE }]),
    confirmationDate: null,
    trialStartDate: '2027-01-10',
    trialEndDate: '2027-01-11',
    timezone: ZONE,
    venueName: 'Expo Hall',
    venueAddress: '100 Dog Show Lane',
    venueCity: 'Tulsa, OK',
    trials: [],
    judges: [],
    entryCount: 12,
    entryLimit: 100,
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
    monogramLetters: 'WKC',
    officers: [],
    onTheDay: [],
    schedule: [],
    quickRefCells: [],
    trialChairTitle: null,
    volumeRoman: 'I',
    edition: null,
    motto: '',
    established: null,
    cityLabel: null,
    secretaryPhone: null,
    showCode: 'WKC.2027',
    trialChairEmail: null,
    coverCaption: null,
    brandColors: deriveBannerBrandColors('#1a5fb4'),
  };
}

// Each family's page takes the same props; their data hooks are mocked above.
type LandingPage = ComponentType<Record<string, unknown>>;

const FAMILIES: Array<[string, LandingPage]> = [
  ['heritage', HeritageLandingPage as unknown as LandingPage],
  ['headline', HeadlineLandingPage as unknown as LandingPage],
  ['gazette', GazetteLandingPage as unknown as LandingPage],
  ['fieldGuide', FieldGuideLandingPage as unknown as LandingPage],
  ['poster', PosterLandingPage as unknown as LandingPage],
  ['magazine', MagazineLandingPage as unknown as LandingPage],
  ['monogram', MonogramLandingPage as unknown as LandingPage],
  ['banner', BannerLandingPage as unknown as LandingPage],
];

// Dec 19, 2026 in America/Chicago is standard time (UTC-6).
const AT_4_59_PM = '2026-12-19T22:59:00Z';
const AT_5_01_PM = '2026-12-19T23:01:00Z';
const ENTER = 'a[href="/shows/show-1/register"]';

function renderFamily(Page: LandingPage) {
  const props = {
    show: { id: 'show-1', name: 'Window Classic' },
    trial: null,
    allTrials: [],
    hasEntryClassInventory: true,
    entryPendingReason: undefined,
  };
  return render(<Page {...props} />);
}

describe.each(FAMILIES)('%s landing, a 5:00 PM close', (_family, Page) => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    state.data = landingData();
    // A narrow viewport so the families that add a mobile sticky Enter bar render it too.
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('shows the Enter link at 4:59 PM', () => {
    vi.setSystemTime(new Date(AT_4_59_PM));
    const { container } = renderFamily(Page);
    expect(container.querySelector(ENTER)).not.toBeNull();
  });

  it('removes the Enter link at 5:01 PM', () => {
    vi.setSystemTime(new Date(AT_5_01_PM));
    const { container } = renderFamily(Page);
    expect(container.querySelector(ENTER)).toBeNull();
  });

  it('prints the opening and closing times', () => {
    vi.setSystemTime(new Date(AT_4_59_PM));
    const { container } = renderFamily(Page);
    const text = container.textContent ?? '';
    expect(text).toMatch(/8:00 AM/);
    expect(text).toMatch(/5:00 PM/);
  });
});
