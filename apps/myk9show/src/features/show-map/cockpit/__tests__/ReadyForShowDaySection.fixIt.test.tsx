import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { fromAny } from '@total-typescript/shoehorn';

import { render } from '@/test/utils/testUtils';
import type { Show } from '@/types/show-types';

import { ReadyForShowDaySection } from '../ReadyForShowDaySection';

// MYK9-2643: the "Before you can publish" and "<registry> still needs" lists live under the
// Show Desk checklist lines, with the same wording and Fix it targets they had on the About tab.
const harness = vi.hoisted(() => ({
  officials: { data: undefined as unknown },
  committee: ['A', 'B', 'C'] as string[] | null,
  blockers: { state: 'ready', blockers: [] } as unknown,
}));

vi.mock('@/features/premium/usePublishInfo', () => ({
  usePublishInfo: () => ({
    fetchStatus: 'idle',
    isError: false,
    data: {
      publishedLocator: null,
      publishedPath: null,
      publishedAt: null,
      updatedAt: null,
      experienceIsPublished: false,
    },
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

function renderSection(registryId: string) {
  return render(
    <ReadyForShowDaySection
      show={show}
      trials={[
        fromAny<never, unknown>({
          id: 't1',
          showId: 'show-1',
          trialDate: '2026-10-20',
          name: 'Saturday',
          eventNumber: 'X-1',
          registryId,
        }),
      ]}
      classes={classes}
      judges={fromAny<never, unknown>(judges)}
      now={new Date('2026-10-15T16:00:00Z')}
      entryBreakdownByClassId={new Map([['c1', { entered: 4, pending: 0 }]])}
      paperwork={{ available: true, byClassId: new Map() }}
      printTrackingInUse={false}
    />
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
});

describe('ReadyForShowDaySection Fix it lists (MYK9-2643)', () => {
  it.each([
    ['AKC', /Before you publish, AKC still needs:/],
    ['ASCA', /Before you publish, ASCA still needs:/],
  ])(
    'lists the %s requirements under the premium line, headed with the registry',
    async (id, heading) => {
      renderSection(id);
      expect(await screen.findByText(heading)).toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Premium list requirements' })).toBeInTheDocument();
    }
  );

  it('lists no requirement box for UKC, whose premium requires no facts', async () => {
    renderSection('UKC');
    expect(await screen.findByText('Ready for show day')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Premium list requirements' })).toBeNull()
    );
  });

  it('keeps each requirement Fix it target (AKC)', async () => {
    renderSection('AKC');
    expect(await screen.findByText(/AKC requires the show's location/)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Fix it: AKC requires the show's location/ })
    ).toHaveAttribute('href', '/shows/show-1?edit=true');
    expect(
      screen.getByRole('link', { name: /Fix it: AKC requires the Trial Chair/ })
    ).toHaveAttribute('href', '/shows/show-1?edit=true&editTab=personnel');
    expect(
      await screen.findByRole('link', { name: /Fix it: AKC requires at least 5 Event Committee/ })
    ).toHaveAttribute('href', '/clubs/club-1?tab=members');
    expect(
      screen.getByRole('link', {
        name: /Fix it: AKC requires the Trial Secretary's mailing address/,
      })
    ).toBeInTheDocument();
  });

  it('lists the publish blockers under the visibility line, each opening its fix', async () => {
    harness.blockers = {
      state: 'ready',
      blockers: [
        { key: 'premium_not_published', waitingOn: 'secretary', eta: null },
        { key: 'entry_dates_missing', waitingOn: 'secretary', eta: null },
      ],
    };
    renderSection('AKC');
    expect(await screen.findByText('Before you can publish')).toBeInTheDocument();
    const region = screen.getByRole('region', { name: 'Before you can publish' });
    // The premium line above says it; the blocker list does not repeat it.
    expect(region).not.toHaveTextContent(/Publish the premium list/);
    const hrefs = Array.from(region.querySelectorAll('a')).map(a => a.getAttribute('href'));
    expect(hrefs).toHaveLength(1);
    expect(hrefs[0]).toEqual(expect.stringContaining('/shows/show-1'));
  });

  it('lists no requirement box for a club that publishes its own premium', async () => {
    const own = fromAny<Show, unknown>({ ...show, publishesOwnPremium: true });
    render(
      <ReadyForShowDaySection
        show={own}
        trials={[]}
        classes={[]}
        now={new Date('2026-10-15T16:00:00Z')}
        entryBreakdownByClassId={new Map()}
        paperwork={{ available: true, byClassId: new Map() }}
        printTrackingInUse={false}
      />
    );
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Premium list requirements' })).toBeNull()
    );
  });
});
