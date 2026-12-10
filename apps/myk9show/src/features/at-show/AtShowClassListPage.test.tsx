import '@/test/utils/pageRenderWait';
/**
 * Integration test for the at-show ClassList (the navigation entry).
 *
 * Proves: classes render as cards from mocked replication; a Novice Section A/B
 * pair collapses into one card that routes to the COMBINED EntryList; a
 * standalone class routes to the SINGLE EntryList. (No ID typing — tap a card.)
 *
 * Also proves the per-trial collapse affordance: trial sections default open,
 * a header click collapses/expands its classes, and the collapsed set persists
 * per-show to localStorage (so a judge's focus on one ring survives reloads).
 */

import { expectMenuBeforeUp } from '@/test/utils/ringsideHeaderAssertions';
import { Routes, Route, useNavigate } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@/test/utils/testUtils';
import { ReplicationSyncTestProvider } from '@/test/utils/ReplicationSyncTestProvider';
import type { ReplicationSyncContextValue } from '@/context/ReplicationSyncContext';
import { UserRole, ScopeType, type UserWithRoles } from '@/types/auth-types';

// The show's own download is not what these tests exercise; a clean one keeps the empty state truthful.
vi.mock('./atShowDataAdapter', async importOriginal => ({
  ...(await importOriginal<typeof import('./atShowDataAdapter')>()),
  syncAtShowData: vi.fn(async () => ({ success: true })),
}));

vi.mock('@/services/replication', () => ({
  replicatedArmbandsTable: {
    getByShow: vi.fn(async () => []),
    sync: vi.fn(),
    subscribe: vi.fn(() => vi.fn()),
  },
  replicatedShowsTable: { getShowById: vi.fn(), subscribe: vi.fn(() => vi.fn()) },
  replicatedTrialsTable: { getTrialsByShow: vi.fn(), subscribe: vi.fn(() => vi.fn()) },
  replicatedClassesTable: { getClassesByTrial: vi.fn(), subscribe: vi.fn(() => vi.fn()) },
  replicatedEntriesTable: { getEntriesByShow: vi.fn(), subscribe: vi.fn(() => vi.fn()) },
}));

const mockJudgeAssignmentData = vi.hoisted(() => ({
  getActive: vi.fn(),
  subscribe: vi.fn(() => vi.fn()),
}));

vi.mock('@/services/database/judges', () => ({
  getActiveJudgeAssignmentsForShow: mockJudgeAssignmentData.getActive,
  subscribeToJudgeAssignmentChanges: mockJudgeAssignmentData.subscribe,
}));

// The "Back to Show Desk" affordance mirrors the show-desk route's admission,
// which is club-SCOPED for club admins. Drive `hasRole`/`userWithRoles` so we
// can prove a scoped club admin gets the shortcut while a cross-club admin does
// not (and is routed back to ringside rather than ejected to the public page).
const mockAuthState = vi.hoisted(() => ({
  hasRole: (_role: unknown): boolean => false,
  isSecretary: false,
  isAdmin: false,
  userWithRoles: null as UserWithRoles | null,
  user: null as { is_anonymous?: boolean } | null,
}));

// The picker resolves the ringside role (for Class Options gating) the way the
// entry list does; this suite holds no RBAC role, so no one may manage classes.
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ ...mockAuthState, getUserRoles: () => [] }),
  getPrimaryRole: () => null,
}));

import { resetShowDownloadSettled } from './useShowDownloadState';
import { AtShowClassListPage } from './AtShowClassListPage';
import {
  replicatedShowsTable,
  replicatedTrialsTable,
  replicatedClassesTable,
  replicatedEntriesTable,
} from '@/services/replication';

const NOVICE_A = {
  id: 'class-a',
  element: 'Container',
  level: 'Novice',
  section: 'A',
  classStatus: 'in_progress',
  classOrder: 2,
  judgeName: 'Judge J',
};
const NOVICE_B = { ...NOVICE_A, id: 'class-b', section: 'B', classOrder: 3 };
const INTERIOR_EXC = {
  id: 'class-c',
  element: 'Interior',
  level: 'Excellent',
  section: '-',
  classStatus: 'setup',
  classOrder: 1,
  judgeName: 'Judge K',
};
const BURIED_ADV = {
  id: 'class-e',
  element: 'Buried',
  level: 'Advanced',
  section: '-',
  classStatus: 'setup',
  classOrder: 4,
  judgeName: 'Judge M',
};
const EXTERIOR_MASTER = {
  id: 'class-d',
  element: 'Exterior',
  level: 'Master',
  section: '-',
  classStatus: 'setup',
  classOrder: 1,
  judgeName: 'Judge L',
};

// Distinct classes per trial so collapse assertions target one section only.
const CLASSES_BY_TRIAL: Record<string, unknown[]> = {
  'trial-1': [NOVICE_A, NOVICE_B, INTERIOR_EXC, BURIED_ADV],
  'trial-2': [EXTERIOR_MASTER],
};

function seed() {
  vi.mocked(replicatedShowsTable.getShowById).mockResolvedValue({
    name: 'Spring Trial',
    organization: 'AKC Scent Work',
  } as never);
  vi.mocked(replicatedTrialsTable.getTrialsByShow).mockResolvedValue([
    // Real stored shape: the wizard copies the trial name into trial_number.
    { id: 'trial-1', name: 'Trial 1', trialNumber: 'Trial 1', date: '2026-06-01' },
    { id: 'trial-2', name: 'Trial 2', trialNumber: 'Trial 2', date: '2026-06-02' },
  ] as never);
  vi.mocked(replicatedClassesTable.getClassesByTrial).mockImplementation(
    (async (trialId: string) => CLASSES_BY_TRIAL[trialId] ?? []) as never
  );
  vi.mocked(replicatedEntriesTable.getEntriesByShow).mockResolvedValue([] as never);
  mockJudgeAssignmentData.getActive.mockResolvedValue([]);
}

const settledSyncStatus: ReplicationSyncContextValue['status'] = {
  isSyncing: false,
  lastSyncAt: new Date('2026-06-01T12:00:00Z'),
  error: null,
  tablesStatus: {
    shows: 'success',
    trials: 'success',
    classes: 'success',
    entries: 'success',
  },
};

const renderPage = (syncStatus: ReplicationSyncContextValue['status'] = settledSyncStatus) =>
  render(
    <ReplicationSyncTestProvider
      value={{ status: syncStatus, triggerSync: vi.fn(), syncTable: vi.fn() }}
    >
      <Routes>
        <Route path="/at-show/:showId" element={<AtShowClassListPage />} />
        <Route path="/at-show/:showId/class/:classId" element={<div>SINGLE PAGE</div>} />
        <Route
          path="/at-show/:showId/class/:classIdA/:classIdB"
          element={<div>COMBINED PAGE</div>}
        />
        <Route path="/at-show" element={<div>RINGSIDE HOME</div>} />
        <Route path="/shows/:showId" element={<div>SHOW HOME</div>} />
      </Routes>
    </ReplicationSyncTestProvider>,
    { initialRoute: '/at-show/show-1' }
  );

describe('AtShowClassListPage (Phase 1h class picker)', () => {
  beforeEach(() => {
    resetShowDownloadSettled();
    vi.clearAllMocks();
    window.localStorage.clear();
    seed();
    mockAuthState.hasRole = () => false;
    mockAuthState.isSecretary = false;
    mockAuthState.isAdmin = false;
    mockAuthState.userWithRoles = null;
    mockAuthState.user = null;
  });

  it('renders class cards (Novice A/B collapsed into one, plus standalone)', async () => {
    renderPage();
    // The Novice A/B pair renders as a single card.
    expect(await screen.findByText(/Container Novice/)).toBeInTheDocument();
    expect(screen.getByText(/Interior Excellent/)).toBeInTheDocument();
    expect(document.querySelectorAll('[data-family="class"]').length).toBeGreaterThan(0);
  });

  it('offers the ringside menu first, then the Up control, top-left (MYK9-1508, MYK9-1770)', async () => {
    renderPage();
    const menu = await screen.findByRole('button', { name: 'Ringside menu' });
    expectMenuBeforeUp(menu, screen.getByRole('button', { name: /^(Show|Ringside)$/ }));
  });

  it('shows actual Class timing to staff', async () => {
    mockAuthState.hasRole = role => role === UserRole.SECRETARY;
    vi.mocked(replicatedClassesTable.getClassesByTrial).mockImplementation((async (
      trialId: string
    ) =>
      trialId === 'trial-1'
        ? [
            {
              ...INTERIOR_EXC,
              actual_start_time: '2026-06-01T15:00:00.000Z',
              actual_end_time: '2026-06-01T15:30:00.000Z',
            },
          ]
        : []) as never);

    renderPage();

    expect(await screen.findByText(/Started .* Finished/)).toBeInTheDocument();
  });

  it('keeps actual Class timing staff-only for exhibitors viewing all classes', async () => {
    mockAuthState.hasRole = role => role === UserRole.EXHIBITOR;
    vi.mocked(replicatedClassesTable.getClassesByTrial).mockImplementation((async (
      trialId: string
    ) =>
      trialId === 'trial-1'
        ? [
            {
              ...INTERIOR_EXC,
              actual_start_time: '2026-06-01T15:00:00.000Z',
              actual_end_time: '2026-06-01T15:30:00.000Z',
            },
          ]
        : []) as never);

    renderPage();

    expect(await screen.findByText(/Interior Excellent/)).toBeInTheDocument();
    expect(screen.queryByText(/Started .* Finished/)).not.toBeInTheDocument();
  });

  it('shows syncing copy instead of a definitive empty state while first sync is pending', async () => {
    vi.mocked(replicatedTrialsTable.getTrialsByShow).mockResolvedValue([] as never);

    renderPage({
      ...settledSyncStatus,
      isSyncing: true,
      tablesStatus: { shows: 'success', trials: 'syncing', classes: 'idle', entries: 'idle' },
    });

    expect(
      await screen.findByRole('status', { name: 'Loading at-show classes' })
    ).toBeInTheDocument();
    expect(document.querySelector('.animate-spin')).toBeNull();
    expect(screen.queryByText('This show has no classes yet.')).not.toBeInTheDocument();
  });

  it('keeps a ringside-safe exit in the empty state', async () => {
    vi.mocked(replicatedTrialsTable.getTrialsByShow).mockResolvedValue([] as never);

    renderPage();

    expect(await screen.findByText('This show has no classes yet.')).toBeInTheDocument();
    // MYK9-1770: menu and Up sit above the centered recovery content, top-left.
    const menu = screen.getByRole('button', { name: 'Ringside menu' });
    expect(
      menu.compareDocumentPosition(screen.getByText('This show has no classes yet.')) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      screen.queryByRole('status', { name: 'Loading at-show classes' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ringside menu' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ringside' }));
    expect(await screen.findByText('RINGSIDE HOME')).toBeInTheDocument();
  });

  it('keeps a ringside-safe exit when class loading fails', async () => {
    vi.mocked(replicatedTrialsTable.getTrialsByShow).mockRejectedValue(new Error('Timed out'));

    renderPage();

    expect(await screen.findByText('Failed to load classes')).toBeInTheDocument();
    // MYK9-1770: menu and Up sit above the centered recovery content, top-left.
    const menu = screen.getByRole('button', { name: 'Ringside menu' });
    expect(
      menu.compareDocumentPosition(screen.getByText('Failed to load classes')) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      screen.queryByRole('status', { name: 'Loading at-show classes' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ringside menu' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ringside' }));
    expect(await screen.findByText('RINGSIDE HOME')).toBeInTheDocument();
  });

  it('offers Show Desk to a club admin scoped to this show', async () => {
    vi.mocked(replicatedShowsTable.getShowById).mockResolvedValue({
      name: 'Spring Trial',
      organization: 'AKC Scent Work',
      clubId: 'club-1',
    } as never);
    mockAuthState.hasRole = role => role === UserRole.CLUB_ADMIN;
    mockAuthState.userWithRoles = {
      scopes: [{ roleId: UserRole.CLUB_ADMIN, scopeType: ScopeType.CLUB, scopeId: 'club-1' }],
    } as UserWithRoles;

    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Show' }));
    expect(await screen.findByText('SHOW HOME')).toBeInTheDocument();
  });

  it('keeps a club admin from ANOTHER club out of Show Desk (routes to ringside, no eject)', async () => {
    vi.mocked(replicatedShowsTable.getShowById).mockResolvedValue({
      name: 'Spring Trial',
      organization: 'AKC Scent Work',
      clubId: 'club-1',
    } as never);
    mockAuthState.hasRole = role => role === UserRole.CLUB_ADMIN;
    mockAuthState.userWithRoles = {
      scopes: [{ roleId: UserRole.CLUB_ADMIN, scopeType: ScopeType.CLUB, scopeId: 'club-OTHER' }],
    } as UserWithRoles;

    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Ringside' }));
    expect(await screen.findByText('RINGSIDE HOME')).toBeInTheDocument();
  });

  it.each([
    ['this show’s club', 'club-1', 'Show', 'SHOW HOME'],
    ['ANOTHER club (MYK9-2634)', 'club-OTHER', 'Ringside', 'RINGSIDE HOME'],
  ])('sends a secretary of %s to the matching home', async (_label, clubId, button, home) => {
    vi.mocked(replicatedShowsTable.getShowById).mockResolvedValue({
      name: 'Spring Trial',
      organization: 'AKC Scent Work',
      clubId: 'club-1',
    } as never);
    mockAuthState.hasRole = role => role === UserRole.SECRETARY;
    mockAuthState.isSecretary = true;
    mockAuthState.userWithRoles = {
      scopes: [{ roleId: UserRole.SECRETARY, scopeType: ScopeType.CLUB, scopeId: clubId }],
    } as UserWithRoles;

    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: button }));
    expect(await screen.findByText(home)).toBeInTheDocument();
  });

  it('routes a Novice A/B card to the combined EntryList', async () => {
    renderPage();
    fireEvent.click(await screen.findByText(/Container Novice/));
    expect(await screen.findByText('COMBINED PAGE')).toBeInTheDocument();
  });

  it('routes a standalone class to the single EntryList', async () => {
    renderPage();
    fireEvent.click(await screen.findByText(/Interior Excellent/));
    expect(await screen.findByText('SINGLE PAGE')).toBeInTheDocument();
  });

  it('surfaces favorite and live classes before empty setup classes on phones', async () => {
    window.localStorage.setItem('favorites_show-1_trial-1', JSON.stringify(['class-e']));

    renderPage();

    const liveClass = await screen.findByText(/Container Novice/);
    const favoriteClass = screen.getByText(/Buried Advanced/);
    const emptySetupClass = screen.getByText(/Interior Excellent/);

    expect(liveClass.compareDocumentPosition(emptySetupClass)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(favoriteClass.compareDocumentPosition(emptySetupClass)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
  });

  it('defaults every trial open and collapses one section without touching others', async () => {
    renderPage();
    // Both trials' classes are visible on first render.
    expect(await screen.findByText(/Container Novice/)).toBeInTheDocument();
    expect(screen.getByText(/Exterior Master/)).toBeInTheDocument();

    const trial2Header = screen.getByRole('button', { name: /Trial 2/ });
    expect(trial2Header).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(trial2Header);

    expect(screen.getByRole('button', { name: /Trial 2/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(screen.queryByText(/Exterior Master/)).not.toBeInTheDocument();
    // Sibling trial is unaffected.
    expect(screen.getByText(/Container Novice/)).toBeInTheDocument();
  });

  it('renders trial headers and count chips with outdoor-readable contrast tokens', async () => {
    renderPage();
    await screen.findByText(/Container Novice/);

    const trial2Header = screen.getByRole('button', { name: /Trial 2/ });
    expect(trial2Header).toHaveClass('text-foreground');
    expect(trial2Header).not.toHaveClass('text-muted-foreground');

    const countChip = trial2Header.querySelector('span.shrink-0.rounded-full');
    expect(countChip).toHaveClass('bg-[color:var(--chip-stone-bg)]');
    expect(countChip).toHaveClass('text-[color:var(--chip-stone-fg)]');
    expect(countChip).not.toHaveClass('text-muted-foreground');
  });

  it('re-expands a collapsed trial when its header is clicked again', async () => {
    renderPage();
    await screen.findByText(/Exterior Master/);

    fireEvent.click(screen.getByRole('button', { name: /Trial 2/ }));
    expect(screen.queryByText(/Exterior Master/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Trial 2/ }));
    expect(await screen.findByText(/Exterior Master/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Trial 2/ })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
  });

  it('persists collapsed trials per-show to localStorage', async () => {
    renderPage();
    await screen.findByText(/Exterior Master/);

    fireEvent.click(screen.getByRole('button', { name: /Trial 2/ }));

    const raw = window.localStorage.getItem('at-show-collapsed-trials:show-1');
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw as string)).toContain('trial-2');
  });

  it('restores collapsed trials from localStorage on mount', async () => {
    window.localStorage.setItem('at-show-collapsed-trials:show-1', JSON.stringify(['trial-2']));

    renderPage();

    // Trial 1 is expanded; trial 2 starts collapsed from persisted state.
    expect(await screen.findByText(/Container Novice/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Trial 2/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(screen.queryByText(/Exterior Master/)).not.toBeInTheDocument();
  });

  it('re-syncs collapsed state when the show changes without a remount', async () => {
    // show-1 has trial-2 collapsed; show-2 has nothing collapsed.
    window.localStorage.setItem('at-show-collapsed-trials:show-1', JSON.stringify(['trial-2']));

    const ShowSwitcher = () => {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate('/at-show/show-2')}>
          switch-show
        </button>
      );
    };

    render(
      <ReplicationSyncTestProvider
        value={{ status: settledSyncStatus, triggerSync: vi.fn(), syncTable: vi.fn() }}
      >
        <ShowSwitcher />
        <Routes>
          <Route path="/at-show/:showId" element={<AtShowClassListPage />} />
        </Routes>
      </ReplicationSyncTestProvider>,
      { initialRoute: '/at-show/show-1' }
    );

    // show-1: trial 2 collapsed from persisted state.
    expect(await screen.findByText(/Container Novice/)).toBeInTheDocument();
    expect(screen.queryByText(/Exterior Master/)).not.toBeInTheDocument();

    // Same route, new :showId — the component instance is reused (no remount).
    fireEvent.click(screen.getByRole('button', { name: 'switch-show' }));

    // show-2 has no collapsed state, so trial 2 must NOT inherit show-1's collapse.
    expect(await screen.findByText(/Exterior Master/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Trial 2/ })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    // show-1's persisted state is untouched (no cross-show bleed).
    expect(
      JSON.parse(window.localStorage.getItem('at-show-collapsed-trials:show-1') as string)
    ).toContain('trial-2');
  });

  // MYK9-704: the wizard copies the trial NAME into trial_number, so the real
  // stored shape is name === trial_number === 'Saturday T 2'. The header must
  // print that label verbatim, never "Trial Saturday T 2".
  it('labels a trial header with the stored trial name, never prefixing "Trial "', async () => {
    vi.mocked(replicatedTrialsTable.getTrialsByShow).mockResolvedValue([
      { id: 'trial-1', name: 'Trial 1', trialNumber: 'Trial 1', date: '2026-06-01' },
      { id: 'trial-2', name: 'Saturday T 2', trialNumber: 'Saturday T 2', date: '2026-06-02' },
    ] as never);

    renderPage();
    expect(await screen.findByText(/Exterior Master/)).toBeInTheDocument();

    const labels = Array.from(
      document.querySelectorAll('[data-testid^="at-show-trial-"] button > span.truncate')
    ).map(node => node.textContent);
    expect(labels).toEqual([
      expect.stringMatching(/^Trial 1 · /),
      expect.stringMatching(/^Saturday T 2 · /),
    ]);
    expect(document.body.textContent).not.toMatch(/Trial Trial|Trial Saturday/);
  });
});
