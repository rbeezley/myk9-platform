/**
 * MYK9-3368: a full show's public page says so in every style. With a waitlist every Enter
 * action joins it; without one there is no Enter action. Renders the REAL pages.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentType } from 'react';
import { render } from '@/test/utils/testUtils';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import type { PremiumStyle } from '@/types/premium-types';
import { STYLED_LANDING_BY_STYLE } from '@/features/_shared/styledLandingRegistry';
import type { EntryPendingReason } from '@/utils/entryStatusUtils';
import { PendingEntryCopyProvider } from '../PendingEntryCopyContext';
import { NOT_OPEN_NO_DATE, SHOW_FULL_COPY } from '../pendingEntryCopy';
import { ShowFullStateContext } from '../showWaitlistContext';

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
  entryPendingReason?: EntryPendingReason | undefined;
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

const show = {
  id: 'show-1',
  name: 'Heartland Scent Work Classic',
  organization: 'UKC',
  clubName: 'Heartland Scent Work Club',
  location: '100 Dog Show Lane',
  status: 'published',
  entryOpenDate: day(-30),
  entryCloseDate: day(30),
  startDate: day(60),
  endDate: day(61),
} as Show;

/** The styles that print an entry status beside their Enter action. */
const PRINTS_STATUS: PremiumStyle[] = ['banner', 'magazine', 'poster'];

/** Copy that offers an ordinary entry, which a full show must not print. */
const ORDINARY_ENTRY = /filling|accepting entries|open for entries|on the entry list|roster open/i;

/** Every link into the entry wizard, by the name a visitor reads. */
const enterLinks = (container: HTMLElement) =>
  [...container.querySelectorAll('a[href*="register"]')].map(
    link => link.getAttribute('aria-label') ?? link.textContent?.replace(/\s*→$/, '').trim()
  );

describe.each(STYLES)('%s public page for a full show (MYK9-3368)', (style, Page) => {
  const page = (waitlist: boolean, reason?: EntryPendingReason) => (
    <PendingEntryCopyProvider value={reason ? SHOW_FULL_COPY : NOT_OPEN_NO_DATE}>
      <ShowFullStateContext.Provider value={waitlist ? 'waitlist' : 'full'}>
        <Page
          show={show}
          trial={trial}
          allTrials={[trial]}
          hasEntryClassInventory
          entryPendingReason={reason}
        />
      </ShowFullStateContext.Provider>
    </PendingEntryCopyProvider>
  );

  beforeEach(() => {
    mockViewportWidth(375);
  });

  it('names every Enter action, and any status, for the waitlist', () => {
    const { container } = render(page(true));

    expect(container.textContent).not.toMatch(ORDINARY_ENTRY);
    // Only the server knows when the waitlist stops; no copy may promise it until a date.
    expect(container.textContent).not.toMatch(/join the waitlist[^.]{0,80}closing date/i);
    const names = enterLinks(container);
    expect(names.length).toBeGreaterThan(0);
    expect(new Set(names)).toEqual(new Set(['Join the waitlist']));
    if (PRINTS_STATUS.includes(style)) {
      expect(container.textContent).toContain('Full: waitlist open');
    }
  });

  it('has no Enter action and says full when there is no waitlist', () => {
    const { container } = render(page(false, 'show_full'));

    expect(enterLinks(container)).toEqual([]);
    expect(container.textContent).not.toMatch(ORDINARY_ENTRY);
    expect(container.textContent).toMatch(/this show is full|\bfull\b/i);
  });
});
