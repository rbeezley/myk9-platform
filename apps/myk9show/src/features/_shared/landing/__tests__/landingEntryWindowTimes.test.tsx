/**
 * MYK9-2686: every public landing style counts to the show's closing MOMENT and prints the
 * opening and closing times. Renders the REAL pages through the style registry (the Enter
 * control and the visible text, not the hook's value) at 4:59 PM and 5:01 PM for a 5:00 PM close.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentType } from 'react';
import { render } from '@/test/utils/testUtils';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import { STYLED_LANDING_BY_STYLE } from '@/features/_shared/styledLandingRegistry';
import type { PremiumStyle } from '@/types/premium-types';

vi.mock('@/services/database/club-memberships/officers', () => ({
  fetchShowClubOfficers: vi.fn().mockResolvedValue([]),
}));
vi.mock('@/services/database/club-memberships/committee', () => ({
  fetchShowCommittee: vi.fn().mockResolvedValue([]),
}));

interface PageProps {
  show: Show;
  trial: Trial;
  allTrials: Trial[];
  hasEntryClassInventory: boolean;
  entryPendingReason: undefined;
}

const STYLES = Object.entries(STYLED_LANDING_BY_STYLE) as Array<
  [PremiumStyle, ComponentType<PageProps>]
>;

const SHOW_ID = 'show-times';
const ENTER_HREF = `/shows/${SHOW_ID}/register`;

const show = {
  id: SHOW_ID,
  name: 'Timed Window Classic',
  organization: 'UKC',
  clubName: 'Heartland Scent Work Club',
  location: '100 Dog Show Lane, Tulsa, OK 74101',
  maxTotalEntries: 40,
  onlineEntriesEnabled: true,
  entryOpenDate: '2026-12-05T00:00:00+00:00',
  entryOpenTime: '08:00:00',
  entryCloseDate: '2026-12-19T00:00:00+00:00',
  entryCloseTime: '17:00:00',
  entryWindowTimeZone: 'America/Chicago',
  startDate: '2027-01-23',
  endDate: '2027-01-24',
} as Show;

const trial = {
  id: 'trial-1',
  showId: SHOW_ID,
  showName: 'Timed Window Classic',
  trialDate: '2027-01-23',
  trialNumber: 'Trial 1',
  status: 'no-status',
  registryId: 'UKC',
  timezone: 'America/Chicago',
} as unknown as Trial;

function renderPage(Page: ComponentType<PageProps>) {
  return render(
    <Page
      show={show}
      trial={trial}
      allTrials={[trial]}
      hasEntryClassInventory
      entryPendingReason={undefined}
    />
  );
}

describe.each(STYLES)('%s landing entry window (MYK9-2686)', (_style, Page) => {
  beforeEach(() => {
    mockViewportWidth(1280);
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('offers Enter at 4:59 PM on a 5:00 PM close, and prints both times', () => {
    // Dec 19 16:59 CST = 22:59 UTC.
    vi.setSystemTime(new Date('2026-12-19T22:59:00Z'));
    const { container } = renderPage(Page);
    expect(container.querySelector(`a[href="${ENTER_HREF}"]`)).not.toBeNull();
    const text = (container.textContent ?? '').replace(/\s+/g, ' ').toLowerCase();
    expect(text).toContain('8:00 am');
    expect(text).toContain('5:00 pm');
  });

  it('no longer offers Enter at 5:01 PM', () => {
    // Dec 19 17:01 CST = 23:01 UTC.
    vi.setSystemTime(new Date('2026-12-19T23:01:00Z'));
    const { container } = renderPage(Page);
    expect(container.querySelector(`a[href="${ENTER_HREF}"]`)).toBeNull();
  });
});
