/**
 * MYK9-3496: the public page offers the entry blank only for the ways the club takes a paper
 * entry (by mail: takes checks and the secretary has a mailing address; by email: the secretary
 * has an email), and only while entries are open. Renders the real monogram landing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { ShowPublicLanding } from '../ShowPublicLanding';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import type { ShowOfficials } from '@/hooks/queries/useShowOfficials';
import type { MonogramLandingData } from '@/features/monogram/landing/types';

const reads = vi.hoisted(() => ({
  officials: { secretaries: [], chairmen: [], stewards: [] } as ShowOfficials,
  classes: vi.fn(),
  fullness: vi.fn(),
}));

vi.mock('@/lib/supabase', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/supabase')>();
  return { ...actual, supabase: { ...actual.supabase, rpc: reads.fullness } };
});

vi.mock('@/hooks/queries/useShowOfficials', () => ({
  useShowOfficials: () => ({ isSuccess: true, data: reads.officials }),
}));

vi.mock('@/services/database/classes/publicReads', () => ({
  getPublicEntryBlankClasses: reads.classes,
}));

const isoDay = (offset: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

vi.mock('@/features/monogram/landing/fonts', () => ({ ensureMonogramFontsLoaded: vi.fn() }));

const data: MonogramLandingData = {
  clubName: 'Tri-County Dog Training Club',
  showName: 'Fall Scent Work Trial',
  showSubtitle: 'AKC Licensed Trial',
  welcomeText: null,
  trialChairName: null,
  entryOpenDate: '2026-04-01',
  entryCloseDate: '2099-01-01',
  confirmationDate: null,
  trialStartDate: '2099-02-01',
  trialEndDate: '2099-02-02',
  timezone: 'America/Chicago',
  venueName: 'Expo Hall',
  venueAddress: '100 Dog Show Lane',
  venueCity: 'Tulsa, OK',
  trials: [],
  judges: [],
  entryCount: 0,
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
  monogramLetters: 'TDT',
  officers: [],
};

vi.mock('@/features/monogram/landing/useMonogramLandingData', () => ({
  useMonogramLandingData: () => data,
}));

function mockViewport(mobile: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: mobile,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

const trial = {
  id: 'trial-1',
  showId: 'show-1',
  trialDate: isoDay(40),
  trialNumber: '1',
} as Trial;

function secretary(email: string | null, mailingAddress: string | null): ShowOfficials {
  return {
    secretaries: [
      {
        personId: 'p1',
        firstName: 'James',
        lastName: 'Nakamura',
        email,
        mailingAddress,
        role: 'secretary',
      },
    ],
    chairmen: [],
    stewards: [],
  };
}

function renderLanding(show: Partial<Show> = {}, pending?: 'not_yet_open') {
  return render(
    <ShowPublicLanding
      show={
        {
          id: 'show-1',
          name: data.showName,
          style: 'monogram',
          onlineEntriesEnabled: true,
          entryOpenDate: isoDay(-10),
          entryCloseDate: isoDay(20),
          ...show,
        } as Show
      }
      landingTrials={[trial]}
      hasEntryClassInventory
      entryPendingReason={pending}
    />
  );
}

const blankButton = () => screen.findByRole('button', { name: 'Download entry blank (PDF)' });
const noBlankButton = () =>
  expect(screen.queryByRole('button', { name: /entry blank/i })).not.toBeInTheDocument();

describe('ShowPublicLanding entry blank (MYK9-3496)', () => {
  beforeEach(() => {
    mockViewport(false);
    reads.officials = secretary('james@example.org', null);
    reads.fullness.mockReset().mockResolvedValue({ data: [], error: null });
    reads.classes
      .mockReset()
      .mockResolvedValue([
        { id: 'c1', trial_id: 'trial-1', element: 'Container', level: 'Novice', entry_fee: 25 },
      ]);
  });

  afterEach(() => {
    mockViewport(false);
  });

  it('offers the blank when the secretary takes entries by email', async () => {
    renderLanding();

    expect(await blankButton()).toBeInTheDocument();
    expect(reads.classes).toHaveBeenCalledWith(['trial-1']);
  });

  it('offers it for mail only when the show takes checks', async () => {
    reads.officials = secretary(null, 'PO Box 4421, San Antonio, TX 78212');
    renderLanding({ acceptCheckPayments: true });

    expect(await blankButton()).toBeInTheDocument();
  });

  it('offers nothing when the club takes no paper entry', () => {
    reads.officials = secretary(null, 'PO Box 4421, San Antonio, TX 78212');
    renderLanding({ acceptCheckPayments: false });

    noBlankButton();
    expect(reads.classes).not.toHaveBeenCalled();
  });

  it('offers nothing on a full show, even with online entry switched off', async () => {
    reads.fullness.mockResolvedValue({
      data: [{ class_id: 'c1', full: true, waitlist_open: false, show_full: true }],
      error: null,
    });
    renderLanding({ onlineEntriesEnabled: false });

    await vi.waitFor(() => expect(reads.fullness).toHaveBeenCalled());
    await act(async () => {
      await reads.fullness.mock.results[0]!.value;
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    noBlankButton();
    expect(reads.classes).not.toHaveBeenCalled();
  });

  it('offers nothing before entries open', () => {
    renderLanding({ entryOpenDate: isoDay(5) }, 'not_yet_open');

    noBlankButton();
    expect(reads.classes).not.toHaveBeenCalled();
  });

  it('offers nothing once entries have closed', () => {
    renderLanding({ entryOpenDate: isoDay(-30), entryCloseDate: isoDay(-5) });

    noBlankButton();
    expect(reads.classes).not.toHaveBeenCalled();
  });
});
