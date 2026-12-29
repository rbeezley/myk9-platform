import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { render, screen, waitFor, within } from '@/test/utils/testUtils';
import { ShowManagementShell, type ShowManagementShellProps } from '../ShowManagementShell';
import { buildShowManagementTabDefs } from '@/pages/ShowDetailsPage.tabDefs';
import type { ShowPageTabsProps } from '../showPageTabsProps';
import type { Show } from '@/types/show-types';
import type { SyncableTrial } from '@/store/trial-store-types';
import { useTrialStore } from '@/store/trialStore';
import { useShowStore } from '@/store/showStore';
import { currentSectionName } from '@/components/panels/edit/__tests__/sectionNav';

// MYK9-2375: pressing a trial's "Edit trial" link in Edit Show closes the sheet and opens THAT
// trial's existing Edit Trial on the same page. The real shell, Edit Show panel, row actions and
// Edit Trial panel run together; only data sources and unrelated page chrome are stubbed.

const dataMocks = vi.hoisted(() => ({ trialRows: [] as unknown[], canManage: true }));

// The server calls a show save makes; the local-store write is stubbed in its own test.
vi.mock('../refreshShowBeforeSave', () => ({ refreshShowBeforeSave: async () => {} }));
vi.mock('@/services/database/judges', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/database/judges')>()),
  saveShowJudgeChanges: async () => {},
}));
// The move preview is a server call; here the view only has to open and be cancelled.
vi.mock('@/components/panels/edit/moveTrials/moveTrialsApi', () => ({
  callMoveShowTrialDays: () => new Promise(() => {}),
  hasUnsentChanges: async () => false,
  refreshAfterMove: async () => {},
}));
// The real useShowTrials runs (with its cache); only the replica read under it is stubbed.
vi.mock('@/features/show-map/useShowAttention', () => ({
  useShowAttention: () => ({
    items: [],
    count: 0,
    incomplete: false,
    countLabel: '0',
    urgentIncidents: 0,
    blockerCount: 0,
  }),
}));
vi.mock('@/services/database/trials', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/database/trials')>()),
  getTrialsByShow: vi.fn(async () => ({ data: dataMocks.trialRows, error: null })),
}));
vi.mock('@/hooks/queries/useJudgesWithQualifications', () => ({
  useJudgesWithQualifications: () => ({ data: [] }),
}));
vi.mock('@/hooks/useConnectionHint', () => ({ useConnectionHint: () => undefined }));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    userWithRoles: { roles: ['site_admin'], scopes: [] },
    user: { id: 'user-1' },
    hasRole: () => true,
  }),
}));
vi.mock('@/hooks/useShowManageScope', () => ({
  useShowManageScope: () => ({
    status: 'resolved',
    canManage: dataMocks.canManage,
    canOperate: true,
    hasOperationalStaffRole: true,
    clubId: 'club-1',
  }),
}));
vi.mock('@/services/replication', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/replication')>();
  return {
    ...actual,
    replicatedTrialsTable: { ...actual.replicatedTrialsTable, sync: vi.fn() },
  };
});
vi.mock('@/features/premium/usePremiumPublishControl', () => ({
  usePremiumPublishControl: () => ({
    infoState: 'loading',
    hasPublishedPremium: false,
    landingUnpublished: false,
  }),
}));

// Page chrome that is not under test.
vi.mock('@/components/common/PageShell', () => ({
  PageShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/common/PageHeader', () => ({ PageHeader: () => null }));
vi.mock('@/components/common/DetailHero', () => ({ DetailHero: () => null }));
vi.mock('@/components/shows/ShowDateBlock', () => ({ ShowDateBlock: () => null }));
vi.mock('@/components/shows/overview/QuickInfoCards', () => ({ QuickInfoCards: () => null }));
vi.mock('@/components/shows/ShowStatusPill', () => ({ ShowStatusPill: () => null }));
vi.mock('@/features/show-presence/ShowPresenceStack', () => ({ ShowPresenceStack: () => null }));
vi.mock('@/features/show-live-sync/LiveUpdateIndicator', () => ({
  LiveUpdateIndicator: () => null,
}));
vi.mock('@/features/offline-readiness/OfflineReadyBadge', () => ({
  OfflineReadyBadge: () => null,
}));
vi.mock('@/components/shows/ShowDetails/ShowSyncStatus', () => ({
  useSyncNote: () => ({ label: 'All changes saved', needsAttention: false }),
}));
vi.mock('@/pages/secretary/ShowWorkbenchShowDeskPage', () => ({
  ShowWorkbenchShowDeskPage: () => null,
}));

const show = {
  id: 'show-1',
  name: 'Test Show',
  status: 'Upcoming',
  clubId: 'club-1',
  clubName: 'Bergen KC',
  organization: 'AKC',
} as Show;

const ROWS = [
  { id: 'trial-1', name: 'Saturday Trial 1', trial_number: '1', date: '2026-12-12' },
  { id: 'trial-2', name: 'Sunday Trial 2', trial_number: '2', date: '2026-12-13' },
];

const syncable = (row: (typeof ROWS)[number]): SyncableTrial =>
  ({
    id: row.id,
    showId: 'show-1',
    showName: 'Test Show',
    name: row.name,
    trialNumber: row.trial_number,
    trialDate: row.date,
    status: 'Upcoming',
    eventNumber: '1',
    order: '1',
    _version: 1,
    _lastModified: new Date('2026-12-01T00:00:00Z'),
    _lastModifiedBy: 'user-1',
    _syncStatus: 'synced',
  }) as SyncableTrial;

function props(current: Show): ShowManagementShellProps {
  const tabs: ShowPageTabsProps = {
    show: current,
    tabs: [],
    activeTab: 'overview',
    onTabChange: vi.fn(),
    canManageShow: true,
    isAuthenticated: true,
    hasUserEntries: false,
    judges: [],
    classes: [],
    trials: [],
    trialStats: {},
  };
  return {
    show: current,
    showId: 'show-1',
    catalogEntryCount: 0,
    canonicalShowHref: '/shows/show-1',
    activeManagementSection: undefined,
    tabs,
    sectionTabs: buildShowManagementTabDefs(),
  };
}

/** An in-app link to Edit Show, the way the header's Edit show item reaches it. */
function ReopenEditShow() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate('/shows/show-1?edit=true')}>
      Reopen Edit Show
    </button>
  );
}

function LocationProbe() {
  const { pathname, search } = useLocation();
  return <div data-testid="location">{pathname + search}</div>;
}

function renderShell(current: Show = show) {
  return render(
    <>
      <ReopenEditShow />
      <LocationProbe />
      <Routes>
        <Route path="/shows/:id" element={<ShowManagementShell {...props(current)} />}>
          <Route index element={<div>section</div>} />
        </Route>
      </Routes>
    </>,
    { initialRoute: '/shows/show-1?edit=true' }
  );
}

describe('ShowManagementShell: Edit Show trial day buttons', () => {
  beforeEach(() => {
    dataMocks.trialRows = ROWS;
    dataMocks.canManage = true;
    useTrialStore.setState({ trials: ROWS.map(syncable) });
  });

  // MYK9-3698: the panel never sits over unsaved edits, and Edit show is read afresh afterwards.
  it('asks to save before assigning judges, and Stay here keeps the typing', async () => {
    const { user } = renderShell();
    const name = await screen.findByLabelText(/show name/i);
    const saved = (name as HTMLInputElement).value;
    await user.type(name, ' changed');

    await user.click(screen.getByRole('button', { name: 'Assign judges to classes' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Save your changes first?');
    expect(screen.queryByRole('dialog', { name: 'Assign judges' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Stay here' }));

    expect(screen.getByLabelText(/show name/i)).toHaveValue(`${saved} changed`);
  });

  it('closes Edit show for the Assign judges panel, and opens it again afterwards', async () => {
    const { user } = renderShell();
    await screen.findByLabelText(/show name/i);

    await user.click(screen.getByRole('button', { name: 'Assign judges to classes' }));
    const panel = await screen.findByRole('dialog', { name: 'Assign judges' });
    await waitFor(() => expect(screen.queryByLabelText(/show name/i)).not.toBeInTheDocument());

    await user.click(within(panel).getAllByRole('button', { name: 'Close' }).at(-1)!);
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Assign judges' })).not.toBeInTheDocument()
    );
    expect(await screen.findByLabelText(/show name/i)).toBeInTheDocument();
  });

  // MYK9-3661: the move view stays inside Edit show, so going without saving must really drop them.
  it('drops unsaved edits when Move all trials is confirmed, and keeps them on Stay', async () => {
    const { user } = renderShell();
    const name = await screen.findByLabelText(/show name/i);
    const saved = (name as HTMLInputElement).value;
    await user.type(name, ' changed');

    await user.click(await screen.findByRole('button', { name: 'Move all trials' }));
    await user.click(screen.getByRole('button', { name: 'Stay here' }));
    expect(screen.getByLabelText(/show name/i)).toHaveValue(`${saved} changed`);

    await user.click(screen.getByRole('button', { name: 'Move all trials' }));
    await user.click(screen.getByRole('button', { name: 'Move trials without saving' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel move' }));

    expect(await screen.findByLabelText(/show name/i)).toHaveValue(saved);
  });

  // MYK9-3680: the move view lives inside Edit show, so the save before it must not close it.
  it('keeps Edit show open on the move view after Save and move trials', async () => {
    // A show the form accepts, so the save before the move really runs.
    const complete = {
      ...show,
      startDate: '2027-11-07',
      endDate: '2027-11-08',
      location: 'Expo Hall',
      entryOpenDate: '2027-10-01',
      entryCloseDate: '2027-10-24',
      preEntryFee: '30',
      dayOfShowFee: '35',
    } as Show;
    const updateShow = vi.fn(async () => complete);
    useShowStore.setState({ updateShow } as never);
    const { user } = renderShell(complete);
    await user.type(await screen.findByLabelText(/show name/i), ' changed');
    await user.click(await screen.findByRole('button', { name: 'Move all trials' }));
    await user.click(screen.getByRole('button', { name: 'Save and move trials' }));

    await waitFor(() => expect(updateShow).toHaveBeenCalled());

    expect(await screen.findByRole('button', { name: 'Cancel move' })).toBeVisible();
  });

  // MYK9-3281: it opens on Scheduling, where the trial's day is, with that day already showing.
  it("closes Edit Show and opens that trial's Edit Trial on Scheduling when its button is pressed", async () => {
    const { user } = renderShell();

    expect(
      await screen.findByRole('button', { name: /^Sunday Trial 2 .*Edit trial$/ })
    ).toBeVisible();
    expect(screen.getAllByRole('button', { name: /Edit trial$/ })).toHaveLength(2);
    expect(screen.queryByText('Edit Trial')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Sunday Trial 2 .*Edit trial$/ }));

    await waitFor(() => expect(screen.getByText('Edit Trial')).toBeInTheDocument());
    expect(screen.getByText('Editing details for Sunday Trial 2')).toBeInTheDocument();
    const panel = screen.getByRole('dialog');
    expect(currentSectionName()).toMatch(/scheduling/i);
    expect(within(panel).getByText(/Dec(ember)? 13(th)?, 2026/)).toBeInTheDocument();
    // The Edit Show sheet is gone: its dates text and buttons no longer render.
    expect(screen.queryByTestId('show-dates-text')).not.toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: /Edit trial$/ })).toHaveLength(0);
  });
  it('shows the new day when Edit Show is reopened after a trial changed', async () => {
    const { user } = renderShell();
    await user.click(await screen.findByRole('button', { name: /^Sunday Trial 2 .*Dec 13, 2026/ }));
    await screen.findByText('Edit Trial');

    // What an Edit Trial save leaves behind: the trial's day moved, and a trial deleted.
    dataMocks.trialRows = [{ ...ROWS[1], date: '2026-12-20' }];
    await user.click(screen.getByRole('button', { name: /cancel/i }));
    await user.click(await screen.findByRole('button', { name: 'Reopen Edit Show' }));

    expect(
      await screen.findByRole('button', { name: /^Sunday Trial 2 .*Dec 20, 2026/ })
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: /Dec 13, 2026/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Saturday Trial 1/ })).not.toBeInTheDocument();
  });

  // MYK9-3585: Needs Attention's "Add event number" lands on the field itself.
  it("opens that trial's Edit Trial on Basic Info from an editTrial link and stays on the section", async () => {
    render(
      <>
        <LocationProbe />
        <Routes>
          <Route path="/shows/:id" element={<ShowManagementShell {...props(show)} />}>
            <Route path="attention" element={<div>section</div>} />
          </Route>
        </Routes>
      </>,
      { initialRoute: '/shows/show-1/attention?editTrial=trial-2' }
    );

    await screen.findByText('Editing details for Sunday Trial 2');
    const panel = screen.getByRole('dialog');
    expect(currentSectionName()).toMatch(/basic info/i);
    expect(within(panel).getByLabelText(/event number/i)).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/shows\/show-1\/attention$/);
  });

  it('offers exactly one button on a one-trial show', async () => {
    dataMocks.trialRows = [ROWS[0]];
    renderShell();

    await screen.findByRole('button', { name: /^Saturday Trial 1 .*Edit trial$/ });
    expect(screen.getAllByRole('button', { name: /Edit trial$/ })).toHaveLength(1);
  });
});
