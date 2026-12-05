import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import { waitFor, within } from '@testing-library/react';
import { render, screen } from '@/test/utils/testUtils';
import ShowCloseStep from '../ShowCloseStep';

/**
 * MYK9-2810: the close step lists the Finish list's posting, print and initials lines. The Finish
 * list's rows come from `useResultsTabData`; while they load or when they cannot be read the step
 * says so, never "nothing left".
 */

const saveOpenLines = vi.hoisted(() => vi.fn());
const replica = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }));
const results = vi.hoisted(() => ({
  value: { rows: [] as unknown[], readState: 'ready' as string },
}));

vi.mock('@/services/database/showCloseNotes', () => ({
  saveClosedOpenLines: saveOpenLines,
  saveReopenReason: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock('@/features/results-tab/useResultsTabData', () => ({
  useResultsTabData: () => results.value,
}));
vi.mock('@/services/database/entries', () => ({
  getEntriesForShow: vi.fn(async () => ({
    data: replica.rows.map(row => ({ ...row })),
    error: null,
  })),
  getEntriesByShow: vi.fn(),
  getPublicEntriesByShow: vi.fn(),
  getEntriesByDog: vi.fn(),
  getEntriesByStatus: vi.fn(),
  searchEntries: vi.fn(),
}));
vi.mock('@/hooks/queries/useRefreshShowEntriesOnOpen', () => ({
  useRefreshShowEntriesOnOpen: () => undefined,
}));
vi.mock('@/services/replication', () => ({
  replicatedEntriesTable: { subscribe: () => () => {} },
  replicatedShowsTable: { updateShow: vi.fn() },
  replicatedTrialsTable: { updateTrial: vi.fn() },
  replicatedClassesTable: { updateClass: vi.fn() },
}));
vi.mock('@/features/show-closeout/useResultsSentCheck', () => ({
  useResultsSentCheck: () => ({ submissions: [{ status: 'sent' }], scoreChanges: undefined }),
}));
vi.mock('@/services/database/show-incidents', () => ({
  showIncidentCloseoutQueryKey: (showId: string) => ['show-incidents', showId],
  listShowIncidentCloseout: vi.fn(async () => []),
}));
vi.mock('@/services/database/show-payments', () => ({
  listShowPayments: vi.fn(async () => []),
  showPaymentsQueryKey: (showId: string) => ['show-payments', showId],
}));
vi.mock('@/hooks/useFastShowDetails', () => ({
  useFastShowDetails: () => ({
    show: { id: 'show-1', status: 'published', startDate: '2026-10-10', endDate: '2026-10-10' },
    isLoading: false,
  }),
}));

const trialStoreState = vi.hoisted(() => ({
  trials: [{ id: 'trial-1', showId: 'show-1', status: 'active', trialDate: '2026-10-10' }],
  trialClasses: { 'trial-1': [{ id: 'class-1', status: 'completed' }] },
  trialsReadStatus: 'success',
  trialsHasConfirmedSnapshot: true,
  trialClassesReadStatus: 'success',
  trialClassesHasConfirmedSnapshot: true,
  loadTrials: vi.fn(),
  loadTrialClasses: vi.fn(),
}));
vi.mock('@/store/trialStore', () => ({
  useTrialStore: (selector: (state: typeof trialStoreState) => unknown) =>
    selector(trialStoreState),
}));

const UNPOSTED_ROW = {
  id: 'class-1',
  trialId: 'trial-1',
  phase: 'ready-to-release',
  expectedCount: 1,
  scoredCount: 1,
  releasedAt: null,
  paperworkAvailable: true,
  judgeSignedOffAt: null,
  takesJudgeSignOff: true,
};

function renderStep() {
  return render(
    <Routes>
      <Route path="/shows/:id/results" element={<ShowCloseStep />} />
    </Routes>,
    { initialRoute: '/shows/show-1/results?step=close' }
  );
}

async function closeFromDialog(user: ReturnType<typeof renderStep>['user']) {
  const action = await screen.findByRole('region', { name: 'Close the show' });
  await user.click(within(action).getByRole('button', { name: 'Close the show' }));
  const dialog = await screen.findByRole('alertdialog');
  await user.click(within(dialog).getByRole('button', { name: /^Close (the show|anyway)$/ }));
}

describe('ShowCloseStep release lines (MYK9-2810)', () => {
  beforeEach(() => {
    saveOpenLines.mockReset();
    saveOpenLines.mockResolvedValue(undefined);
    results.value = { rows: [], readState: 'ready' };
    replica.rows = [
      {
        id: 'entry-1',
        dog_id: 'dog-1',
        class_id: 'class-1',
        trial_id: 'trial-1',
        show_id: 'show-1',
        entry_status: 'confirmed',
        entry_fee: 35,
        is_scored: true,
        payment_status: 'paid',
        payment_method: 'online',
      },
    ];
  });

  it('records a class that is not posted when the show closes, from the Finish list rows', async () => {
    results.value = { rows: [UNPOSTED_ROW], readState: 'ready' };
    const { user } = renderStep();
    const action = await screen.findByRole('region', { name: 'Close the show' });
    expect(await within(action).findByText('1 class is not posted yet.')).toBeInTheDocument();
    await user.click(within(action).getByRole('button', { name: 'Close the show' }));
    expect(
      within(await screen.findByRole('alertdialog')).getByText('1 class is not posted yet.')
    ).toBeInTheDocument();
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Close anyway' })
    );
    await waitFor(() =>
      expect(saveOpenLines).toHaveBeenCalledWith('show-1', [{ key: 'unreleased', count: 1 }])
    );
  });

  it('offers a clean close only when the rows were read and nothing is left', async () => {
    renderStep();
    expect(await screen.findByText(/Nothing unresolved found/)).toBeInTheDocument();
    expect(screen.queryByText(/posted, printed and initialed/)).not.toBeInTheDocument();
  });

  it('says the posting, print and initials facts are being checked while they load', async () => {
    results.value = { rows: [], readState: 'loading' };
    renderStep();
    expect(screen.queryByText(/Nothing unresolved found/)).not.toBeInTheDocument();
    expect(
      await screen.findByText(/Checking which classes are posted, printed and initialed/)
    ).toBeInTheDocument();
  });

  it('says they could not be checked when the read failed, not that nothing is left', async () => {
    results.value = { rows: [], readState: 'failed' };
    const { user } = renderStep();
    expect(
      await screen.findByText(/posted, printed and initialed could not be checked/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/Nothing unresolved found/)).not.toBeInTheDocument();
    await closeFromDialog(user);
    await waitFor(() =>
      expect(saveOpenLines).toHaveBeenCalledWith('show-1', [
        { key: 'release-unknown', count: null },
      ])
    );
  });
});
