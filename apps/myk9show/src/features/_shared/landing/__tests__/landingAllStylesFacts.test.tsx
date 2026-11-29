/**
 * MYK9-2610: every public landing style prints the club's name, the venue the show holds and
 * the one entry-limit statement, so a style cannot drop a fact the premium PDF states. Renders
 * the REAL pages through the style registry; only the officers and committee reads are stubbed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import type { ComponentType } from 'react';
import { render } from '@/test/utils/testUtils';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import { STYLED_LANDING_BY_STYLE } from '@/features/_shared/styledLandingRegistry';
import type { PremiumStyle } from '@/types/premium-types';
import { premiumEntryLimitText } from '@/features/premium/premiumEntryLimit';

vi.mock('@/services/database/club-memberships/officers', () => ({
  fetchShowClubOfficers: vi.fn().mockResolvedValue([]),
}));
vi.mock('@/services/database/club-memberships/committee', () => ({
  fetchShowCommittee: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/services/database/_shared/entryCounts', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/database/_shared/entryCounts')>()),
  fetchPublicEntryCountsByShow: vi.fn().mockResolvedValue(new Map([['class-1', { total: 5 }]])),
}));

interface PageProps {
  show: Show;
  trial: Trial;
  allTrials: Trial[];
}

const STYLES = Object.entries(STYLED_LANDING_BY_STYLE) as Array<
  [PremiumStyle, ComponentType<PageProps>]
>;

const CLUB = 'Heartland Scent Work Club';
const ADDRESS = '100 Dog Show Lane, Tulsa, OK 74101';

function makeShow(overrides: Partial<Show> = {}): Show {
  return {
    id: 'show-heartland',
    name: 'Heartland Scent Work Classic',
    organization: 'UKC',
    clubName: CLUB,
    location: ADDRESS,
    maxTotalEntries: 40,
    trials: [{ id: 'trial-1', classes: [{ id: 'class-1' }] }],
    // Open now, so the call to action and roster copy render too.
    entryOpenDate: new Date(Date.now() - 864e5).toISOString().slice(0, 10),
    entryCloseDate: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10),
    startDate: '2026-08-01',
    endDate: '2026-08-02',
    ...overrides,
  } as Show;
}

const trial = {
  id: 'trial-1',
  showId: 'show-heartland',
  showName: 'Heartland Scent Work Classic',
  trialDate: '2026-08-01',
  trialNumber: 'Trial 1',
  status: 'no-status',
  registryId: 'UKC',
} as unknown as Trial;

function pageText(Page: ComponentType<PageProps>, show: Show): string {
  const { container } = render(<Page show={show} trial={trial} allTrials={[trial]} />);
  // Poster and Field Guide set their type in capitals; the facts are the same words.
  return (container.textContent ?? '').toLowerCase();
}

describe.each(STYLES)('%s public page facts (MYK9-2610)', (_style, Page) => {
  beforeEach(() => {
    mockViewportWidth(1280);
  });

  it("shows the club's name, not the registry standing in for it", () => {
    expect(pageText(Page, makeShow())).toContain(CLUB.toLowerCase());
  });

  it('shows the venue the show holds and never says the venue is to be announced', () => {
    const text = pageText(Page, makeShow());
    expect(text).toContain(ADDRESS.toLowerCase());
    // `textContent` joins sibling cells without a space, so the label and value run together.
    expect(text).not.toMatch(/venue\s*to be announced/);
  });

  it('states the show-level entry limit and never says there is none', () => {
    const text = pageText(Page, makeShow());
    expect(text).toContain('40 entries');
    // The premium PDF states the same limit, in the same unit.
    expect(
      premiumEntryLimitText({ org: 'UKC', show: { maxTotalEntries: 40 } })?.toLowerCase()
    ).toContain('40 entries');
    expect(text).not.toContain('no entry limit');
    // The limit counts entries everywhere, never runs, and no copy promises a refund over it.
    expect(text).not.toMatch(/\d+ runs|runs claimed|runs received|over-entries/);
  });

  it('says there is no entry limit when the show has none, and cites no limit elsewhere', () => {
    const text = pageText(Page, makeShow({ maxTotalEntries: undefined }));
    expect(text).toContain('no entry limit');
    expect(text).not.toMatch(/until the limit|published limit|limit is firm|over-entries/);
  });

  it('labels a populated roster in entries, not runs', async () => {
    const { container } = render(<Page show={makeShow()} trial={trial} allTrials={[trial]} />);
    // Wait for the seeded count to land: some styles say "unavailable" until it does.
    await waitFor(() =>
      expect((container.textContent ?? '').toLowerCase()).not.toMatch(/count unavailable/)
    );
    const text = (container.textContent ?? '').toLowerCase();
    expect(text).not.toMatch(/\d+ runs|runs claimed|runs received|run count/);
    if (['fieldGuide', 'heritage', 'magazine'].includes(_style)) {
      expect(text).toContain('entries claimed');
    }
  });
});
