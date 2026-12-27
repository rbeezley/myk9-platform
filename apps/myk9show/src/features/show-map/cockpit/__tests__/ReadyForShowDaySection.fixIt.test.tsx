import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { fromAny } from '@total-typescript/shoehorn';

import { render } from '@/test/utils/testUtils';
import type { Show } from '@/types/show-types';

import { PublishAttentionGroups } from '@/features/publishing/PublishAttentionGroups';
import { usePublishAttention } from '@/features/publishing/usePublishAttention';

import { ReadyForShowDaySection } from '../ReadyForShowDaySection';

// MYK9-2643, MYK9-3285: the "Required to publish" and "<registry> requirements" lists, with the
// same wording and fix targets they had under the Show Desk checklist, now live on Needs Attention;
// the checklist line links there. Both are driven here from the same reads.
const harness = vi.hoisted(() => ({
  officials: { data: undefined as unknown, isSuccess: true, fetchStatus: 'idle' } as {
    data: unknown;
    isSuccess: boolean;
    fetchStatus: string;
    isRefetchError?: boolean;
  },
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
  const trials = [
    fromAny<never, unknown>({
      id: 't1',
      showId: 'show-1',
      trialDate: '2026-10-20',
      name: 'Saturday',
      eventNumber: 'X-1',
      registryId,
    }),
  ];
  // One publish read feeds the checklist and the Needs Attention groups, as on Show Desk.
  function Harness() {
    const publish = usePublishAttention({
      show,
      trials,
      classes: fromAny<never, unknown>(classes),
      judges: fromAny<never, unknown>(judges),
      enabled: true,
    });
    return (
      <>
        <ReadyForShowDaySection
          show={show}
          trials={trials}
          classes={classes}
          publish={publish}
          now={new Date('2026-10-15T16:00:00Z')}
          entryBreakdownByClassId={new Map([['c1', { entered: 4, pending: 0 }]])}
          paperwork={{ available: true, byClassId: new Map() }}
          printTrackingInUse={false}
        />
        <PublishAttentionGroups publish={publish} />
      </>
    );
  }
  return render(<Harness />);
}

beforeEach(() => {
  harness.officials = {
    data: {
      secretaries: [{ personId: 'p1', firstName: 'Jane', lastName: 'Smith' }],
      chairmen: [],
      stewards: [],
    },
    isSuccess: true,
    fetchStatus: 'idle',
  };
  harness.committee = ['A', 'B', 'C'];
  harness.blockers = { state: 'ready', blockers: [] };
});

describe('Publish requirements, from the checklist to Needs Attention (MYK9-2643, MYK9-3285)', () => {
  it.each(['AKC', 'ASCA'])(
    'lists the %s requirements under a heading with the registry, linked from the checklist',
    async id => {
      renderSection(id);
      expect(
        await screen.findByRole('region', { name: new RegExp(`^${id} requirements \\(\\d+\\)$`) })
      ).toBeInTheDocument();
      expect(
        screen.getAllByRole('link', { name: 'See them on Needs Attention' })[0]
      ).toHaveAttribute('href', '/shows/show-1/attention#publish-requirements');
    }
  );

  it('lists no requirement group for UKC, whose premium requires no facts', async () => {
    renderSection('UKC');
    expect(await screen.findByText('Ready for show day')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('region', { name: /requirements/ })).toBeNull());
  });

  it('keeps each requirement fix target (AKC)', async () => {
    renderSection('AKC');
    expect(await screen.findByText(/AKC requires the show's location/)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /: AKC requires the show's location/ })
    ).toHaveAttribute('href', '/shows/show-1?edit=true');
    expect(screen.getByRole('link', { name: /: AKC requires the Trial Chair/ })).toHaveAttribute(
      'href',
      '/shows/show-1?edit=true&editTab=personnel'
    );
    expect(
      await screen.findByRole('link', { name: /: AKC requires at least 5 Event Committee/ })
    ).toHaveAttribute('href', '/clubs/club-1?tab=members');
    expect(
      screen.getByRole('link', {
        name: /: AKC requires the Trial Secretary's mailing address/,
      })
    ).toBeInTheDocument();
  });

  it('lists the publish blockers first, each opening its fix', async () => {
    harness.blockers = {
      state: 'ready',
      blockers: [
        { key: 'premium_not_published', waitingOn: 'secretary', eta: null },
        { key: 'entry_dates_missing', waitingOn: 'secretary', eta: null },
      ],
    };
    renderSection('AKC');
    const region = await screen.findByRole('region', { name: 'Required to publish (2)' });
    expect(region).toHaveTextContent(/Publish the premium list/);
    const hrefs = Array.from(region.querySelectorAll('a')).map(a => a.getAttribute('href'));
    expect(hrefs[0]).toBe('/shows/show-1?edit=true&editTab=premium&editFocus=own-premium');
    expect(hrefs[1]).toEqual(expect.stringContaining('/shows/show-1'));
  });

  it.each(['ready', 'checking', 'offline'] as const)(
    'lists missing entry dates only as required on a draft, never as "won\'t prevent publishing" (server %s)',
    async state => {
      harness.blockers =
        state === 'ready'
          ? {
              state,
              blockers: [{ key: 'entry_dates_missing', waitingOn: 'secretary', eta: null }],
            }
          : { state, blockers: [] };
      renderSection('AKC');
      const registry = await screen.findByRole('region', { name: /^AKC requirements \(\d+\)$/ });
      expect(registry).not.toHaveTextContent(/when entries open and close/);
    }
  );

  it('says a publishing check has not finished only when an AKC source failed, once reads settle', async () => {
    // Control: every source read, so the checklist states its lines without the note.
    const { unmount } = renderSection('AKC');
    expect(
      await screen.findByRole('region', { name: /^AKC requirements \(\d+\)$/ })
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByText(/Some publishing checks have not finished/)).toBeNull()
    );
    unmount();

    // The officials re-read failed: AKC requires the Trial Secretary, so the list is a floor.
    harness.officials = { ...harness.officials, isSuccess: true, isRefetchError: true };
    renderSection('AKC');
    expect(
      await screen.findByRole('region', { name: /^AKC requirements \(\d+\)$/ })
    ).toBeInTheDocument();
    expect(await screen.findByText(/Some publishing checks have not finished/)).toBeInTheDocument();
    expect(screen.queryByText('Everything is handled.')).toBeNull();
  });

  it('lists no requirement group for a club that publishes its own premium', async () => {
    const own = fromAny<Show, unknown>({ ...show, publishesOwnPremium: true });
    function Groups() {
      const publish = usePublishAttention({
        show: own,
        trials: [],
        classes: [],
        judges: undefined,
        enabled: true,
      });
      return <PublishAttentionGroups publish={publish} />;
    }
    render(<Groups />);
    await waitFor(() => expect(screen.queryByRole('region', { name: /requirements/ })).toBeNull());
  });

  it('links the visibility line to Needs Attention only while something blocks publishing', async () => {
    harness.blockers = { state: 'ready', blockers: [] };
    const { unmount } = renderSection('UKC');
    expect(await screen.findByText('Ready for show day')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'See them on Needs Attention' })).toBeNull();
    unmount();

    harness.blockers = {
      state: 'ready',
      blockers: [{ key: 'entry_dates_missing', waitingOn: 'secretary', eta: null }],
    };
    renderSection('UKC');
    expect(
      await screen.findByRole('link', { name: 'See them on Needs Attention' })
    ).toHaveAttribute('href', '/shows/show-1/attention#publish-requirements');
  });
});
