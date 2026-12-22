/**
 * MYK9-3349: a cancelled show's public page says so, whatever its entry window says. No style
 * claims entries closed or open, counts down to the close, offers late entry, or lists the
 * entry journey. Renders the REAL pages through the style registry.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentType } from 'react';
import { render } from '@/test/utils/testUtils';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import type { PremiumStyle } from '@/types/premium-types';
import { STYLED_LANDING_BY_STYLE } from '@/features/_shared/styledLandingRegistry';
import { PendingEntryCopyProvider } from '../PendingEntryCopyContext';
import { CANCELLED_COPY } from '../pendingEntryCopy';

vi.mock('@/services/database/club-memberships/officers', () => ({
  fetchShowClubOfficers: vi.fn().mockResolvedValue([]),
}));
vi.mock('@/services/database/club-memberships/committee', () => ({
  fetchShowCommittee: vi.fn().mockResolvedValue([]),
}));
// The details tables print the dated window as a fact; everything else is checked.
vi.mock('@/features/banner/landing/sections/ParticularsSection', () => ({
  ParticularsSection: () => null,
}));
vi.mock('@/features/fieldGuide/landing/sections/ParticularsSection', () => ({
  ParticularsSection: () => null,
}));
vi.mock('@/features/gazette/landing/sections/ParticularsSection', () => ({
  ParticularsSection: () => null,
}));
vi.mock('@/features/heritage/landing/sections/ParticularsSection', () => ({
  ParticularsSection: () => null,
}));
vi.mock('@/features/magazine/landing/sections/ParticularsSection', () => ({
  ParticularsSection: () => null,
}));
vi.mock('@/features/monogram/landing/sections/ParticularsSection', () => ({
  ParticularsSection: () => null,
}));
vi.mock('@/features/poster/landing/sections/ParticularsSection', () => ({
  ParticularsSection: () => null,
}));

interface PageProps {
  show: Show;
  trial: Trial;
  allTrials: Trial[];
  hasEntryClassInventory: boolean;
  entryPendingReason: 'cancelled';
}

const STYLES = Object.entries(STYLED_LANDING_BY_STYLE) as Array<
  [PremiumStyle, ComponentType<PageProps>]
>;

const day = (offset: number) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);

const trial = {
  id: 'trial-1',
  showId: 'show-1',
  showName: 'Heartland Scent Work Classic',
  trialDate: day(60),
  trialNumber: 'Trial 1',
  status: 'no-status',
  registryId: 'UKC',
} as unknown as Trial;

function makeShow(entryCloseDate: string): Show {
  return {
    id: 'show-1',
    name: 'Heartland Scent Work Classic',
    organization: 'UKC',
    clubName: 'Heartland Scent Work Club',
    location: '100 Dog Show Lane',
    status: 'cancelled',
    maxTotalEntries: 40,
    entryOpenDate: day(-30),
    entryCloseDate,
    startDate: day(60),
    endDate: day(61),
  } as Show;
}

const CLAIMS =
  /entries (are )?closed|closing|until (entries )?close|entr(y|ies) close|closes(?!\s*cancelled)|closed\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|claimed|accepting|open for entries|entries open\b|late.entry|filling|roster (filling|open)|trial concludes|confirmations sent/i;

describe.each(STYLES)('%s public page for a cancelled show (MYK9-3349)', (_style, Page) => {
  beforeEach(() => {
    mockViewportWidth(1280);
  });

  it.each([
    ['the close has passed', day(-2)],
    ['the close is still ahead', day(30)],
  ])('says cancelled and nothing about closing when %s', (_when, closeDate) => {
    const { container, queryByText } = render(
      <PendingEntryCopyProvider value={CANCELLED_COPY}>
        <Page
          show={makeShow(closeDate)}
          trial={trial}
          allTrials={[trial]}
          hasEntryClassInventory
          entryPendingReason="cancelled"
        />
      </PendingEntryCopyProvider>
    );
    container.querySelector('#particulars')?.remove(); // Headline's table is inline.
    const text = container.textContent ?? '';
    expect(text).toMatch(/cancelled/i);
    expect(text.match(CLAIMS)?.[0]).toBeUndefined();
    expect(queryByText('OPEN')).toBeNull();
  });
});
