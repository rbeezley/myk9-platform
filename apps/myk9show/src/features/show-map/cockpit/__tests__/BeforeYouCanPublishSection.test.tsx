import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { fromAny } from '@total-typescript/shoehorn';

import { render } from '@/test/utils/testUtils';
import type { Show } from '@/types/show-types';

import { BeforeYouCanPublishSection } from '../BeforeYouCanPublishSection';
import { ReadyForShowDaySection } from '../ReadyForShowDaySection';

// MYK9-2643: the "Before you can publish" and "<registry> still needs" lists live under the
// Show Desk checklist lines, with the same wording and Fix it targets they had on the Details tab.
const harness = vi.hoisted(() => ({
  officials: { data: undefined as unknown },
  committee: ['A', 'B', 'C'] as string[] | null,
  blockers: { state: 'ready', blockers: [] } as unknown,
  publishInfoData: {
    publishedLocator: null,
    publishedPath: null,
    publishedAt: null,
    updatedAt: null,
    experienceIsPublished: false,
  } as unknown,
}));

vi.mock('@/features/premium/usePublishInfo', () => ({
  usePublishInfo: () => ({
    fetchStatus: 'idle',
    isError: false,
    data: harness.publishInfoData,
  }),
}));
vi.mock('@/hooks/queries/useShowOfficials', () => ({
  useShowOfficials: () => harness.officials,
}));
vi.mock('@/services/database/club-memberships/committee', () => ({
  fetchShowCommittee: async () => harness.committee,
  getCommittee: async () => [],
}));
vi.mock('@/features/offline-readiness/useOfflineReadiness', () => ({
  useOfflineReadiness: () => ({ readiness: { ready: true, missing: [], asOf: 1 } }),
}));
vi.mock('@/features/publishing/usePublishBlockers', () => ({
  showPublishBlockersQueryKey: (id: string) => ['shows', id, 'publish-blockers'],
  usePublishBlockers: () => harness.blockers,
}));
vi.mock('@/features/publishing/useClubAdminEmail', () => ({ useClubAdminEmail: () => undefined }));

const show = fromAny<Show, unknown>({
  id: 'show-1',
  name: 'Heartland Classic',
  organization: 'AKC',
  clubId: 'club-1',
  clubName: 'Heartland Club',
  startDate: '2026-10-20',
  endDate: '2026-10-21',
  location: '',
  entryOpenDate: '',
  entryCloseDate: '',
  preEntryFee: '25',
  status: 'draft',
});
const classes = [{ id: 'c1', trialId: 't1', name: 'Container Novice', judgeName: '' }];
const judges = [{ judgeId: 'j1', judgeName: 'Alice Judge', assignedClasses: ['c1'] }];
const trial = (registryId: string) =>
  fromAny<never, unknown>({
    id: 't1',
    showId: 'show-1',
    trialDate: '2026-10-20',
    name: 'Saturday',
    eventNumber: 'X-1',
    registryId,
  });

// 2026-10-15 is five days out (inside the window); 2026-09-01 is seven weeks out.
function renderOutside(
  registryId: string,
  now = '2026-09-01T16:00:00Z',
  options?: { initialRoute: string }
) {
  return render(
    <BeforeYouCanPublishSection
      show={show}
      trials={[trial(registryId)]}
      classes={classes}
      judges={fromAny<never, unknown>(judges)}
      now={new Date(now)}
    />,
    options
  );
}

beforeEach(() => {
  harness.officials = {
    data: {
      secretaries: [{ personId: 'p1', firstName: 'Jane', lastName: 'Smith' }],
      chairmen: [],
      stewards: [],
    },
  };
  harness.committee = ['A', 'B', 'C'];
  harness.blockers = { state: 'ready', blockers: [] };
  harness.publishInfoData = {
    publishedLocator: null,
    publishedPath: null,
    publishedAt: null,
    updatedAt: null,
    experienceIsPublished: false,
  };
});

describe('BeforeYouCanPublishSection (MYK9-2643)', () => {
  it('outside the window, heads the missing registry facts, each Fix it with its target', async () => {
    renderOutside('AKC');
    await waitFor(() => expect(screen.queryByTestId('before-you-can-publish')).not.toBeNull());
    expect(await screen.findByText(/AKC requires the show's location/)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Fix it: AKC requires the show's location/ })
    ).toHaveAttribute('href', '/shows/show-1?edit=true');
    expect(screen.queryByTestId('before-you-can-publish')).not.toBeNull();
  });

  it('opens the list and scrolls to it when the link names it (MYK9-3246)', async () => {
    harness.blockers = {
      state: 'ready',
      blockers: [{ key: 'entry_dates_missing', waitingOn: 'secretary', eta: null }],
    };
    const scrollIntoView = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
    renderOutside('UKC', undefined, { initialRoute: '/shows/show-1#before-you-can-publish' });
    const list = await screen.findByTestId('before-you-can-publish');
    expect(list).toHaveAttribute('open');
    expect(scrollIntoView).toHaveBeenCalled();
  });

  it('outside the window, lists the publish blockers with their Fix it targets', async () => {
    harness.blockers = {
      state: 'ready',
      blockers: [
        { key: 'premium_not_published', waitingOn: 'secretary', eta: null },
        { key: 'entry_dates_missing', waitingOn: 'secretary', eta: null },
      ],
    };
    renderOutside('UKC');
    await waitFor(() => expect(screen.queryByTestId('before-you-can-publish')).not.toBeNull());
    const region = screen.getByTestId('publish-blockers');
    const hrefs = Array.from(region.querySelectorAll('a')).map(a => a.getAttribute('href'));
    expect(hrefs[0]).toBe('/shows/show-1?edit=true&editTab=venue&editFocus=own-premium');
    expect(hrefs[1]).toEqual(expect.stringContaining('/shows/show-1'));
  });

  it('renders nothing outside the window when nothing is missing', async () => {
    const { container } = renderOutside('UKC');
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('renders nothing inside the window, where the lists sit under their lines', async () => {
    const { container } = renderOutside('AKC', '2026-10-15T16:00:00Z');
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(screen.queryByTestId('before-you-can-publish')).toBeNull();
  });

  it('inside the window the checklist still carries the lists', async () => {
    render(
      <ReadyForShowDaySection
        show={show}
        trials={[trial('AKC')]}
        classes={classes}
        judges={fromAny<never, unknown>(judges)}
        now={new Date('2026-10-15T16:00:00Z')}
        entryBreakdownByClassId={new Map([['c1', { entered: 4, pending: 0 }]])}
        paperwork={{ available: true, byClassId: new Map() }}
        printTrackingInUse={false}
      />
    );
    expect(await screen.findByText(/Before you publish, AKC still needs:/)).toBeInTheDocument();
  });

  it('inside the window lists the missing facts while the publish read has not answered', async () => {
    harness.publishInfoData = undefined;
    render(
      <ReadyForShowDaySection
        show={show}
        trials={[trial('AKC')]}
        classes={classes}
        judges={fromAny<never, unknown>(judges)}
        now={new Date('2026-10-15T16:00:00Z')}
        entryBreakdownByClassId={new Map([['c1', { entered: 4, pending: 0 }]])}
        paperwork={{ available: true, byClassId: new Map() }}
        printTrackingInUse={false}
      />
    );
    expect(await screen.findByText(/Before you publish, AKC still needs:/)).toBeInTheDocument();
  });

  // MYK9-2775: from the start date the lists are one collapsed line, opened and closed in place.
  const SHOW_DAY = '2026-10-20T16:00:00Z';
  const section = () => screen.getByTestId('before-you-can-publish');

  it('on the start date the lists are one closed line that opens and closes in place', async () => {
    renderOutside('AKC', SHOW_DAY);
    const summary = await screen.findByText('Before you publish: items to fix');
    expect(section().tagName).toBe('DETAILS');
    expect(section()).not.toHaveAttribute('open');
    expect(section()).toHaveAttribute('data-collapsed', 'true');
    fireEvent.click(summary);
    await waitFor(() => expect(section()).toHaveAttribute('open'));
    expect(section()).toHaveAttribute('data-collapsed', 'false');
    expect(screen.getByText(/Before you publish, AKC still needs:/)).toBeVisible();
    fireEvent.click(summary);
    await waitFor(() => expect(section()).not.toHaveAttribute('open'));
  });

  it('after the start date it is collapsed too', async () => {
    renderOutside('AKC', '2026-10-21T16:00:00Z');
    await screen.findByText('Before you publish: items to fix');
    expect(section()).not.toHaveAttribute('open');
  });

  it('with only an unavailable check, says so quietly instead of claiming items to fix', async () => {
    harness.blockers = { state: 'offline', blockers: [] };
    renderOutside('UKC', SHOW_DAY);
    expect(await screen.findByText('Publishing check waits for a connection')).toBeInTheDocument();
    expect(screen.queryByText('Before you publish: items to fix')).toBeNull();
  });

  it('a failed check says it could not run', async () => {
    harness.blockers = { state: 'failed', blockers: [] };
    renderOutside('UKC', SHOW_DAY);
    expect(await screen.findByText('Publishing check could not run')).toBeInTheDocument();
  });

  it('renders nothing on the start date when nothing is missing', async () => {
    const { container } = renderOutside('UKC', SHOW_DAY);
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('weeks before the show it is one amber line that opens the lists (MYK9-2968)', async () => {
    const { user } = renderOutside('AKC');
    // The requirements arrive from a query; a loaded full-suite run needs more than the default.
    const line = await screen.findByText('Before you publish: items to fix', {}, { timeout: 5000 });
    expect(section().tagName).toBe('DETAILS');
    expect(section()).toHaveAttribute('data-collapsed', 'true');
    expect(screen.getByText(/Before you publish, AKC still needs:/)).not.toBeVisible();

    await user.click(line);
    expect(section()).toHaveAttribute('data-collapsed', 'false');
    expect(screen.getByText(/Before you publish, AKC still needs:/)).toBeVisible();
  });
});
