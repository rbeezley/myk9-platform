import { render, screen, waitFor, within } from '@/test/utils/testUtils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTrialRowActions } from '../useTrialRowActions';
import { useTrialStore } from '@/store/trialStore';
import type { SyncableTrial } from '@/store/trial-store-types';
import type { Trial } from '@/components/trials/types/trial.types';

// MYK9-3281: Show Edit's "Change day" opens the trial's Edit Trial on Scheduling, where the day
// is; the row menu's ordinary Edit Trial still opens on Basic Info.

const mockNavigate = vi.hoisted(() => vi.fn());
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useNavigate: () => mockNavigate };
});

const toastError = vi.hoisted(() => vi.fn());
// The trial dialogs now save classes through useClassEditActions, which reads the connection.
vi.mock('@/hooks/useConnectionHint', () => ({ useConnectionHint: () => undefined }));
vi.mock('sonner', () => ({ toast: { error: toastError, success: vi.fn() } }));

const replicatedTrialsSync = vi.hoisted(() => vi.fn());
vi.mock('@/services/replication', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/replication')>();
  return {
    ...actual,
    replicatedTrialsTable: { ...actual.replicatedTrialsTable, sync: replicatedTrialsSync },
  };
});

const trials: Trial[] = [
  {
    id: 't1',
    showId: 's1',
    showName: 'Test Show',
    trialDate: '2026-05-09',
    trialNumber: '1',
    status: 'Upcoming',
    name: 'Saturday Trial 1',
    plannedStartTime: '8:00 AM',
  },
  {
    id: 't2',
    showId: 's1',
    showName: 'Test Show',
    trialDate: '2026-05-10',
    trialNumber: '2',
    status: 'Upcoming',
    name: 'Sunday Trial 2',
    plannedStartTime: '8:00 AM',
  },
];

const syncable = (trial: Trial): SyncableTrial => ({
  eventNumber: '1',
  order: '1',
  ...trial,
  _version: 1,
  _lastModified: new Date('2026-05-01T00:00:00Z'),
  _lastModifiedBy: 'user-1',
  _syncStatus: 'synced',
});
const seedStore = () => useTrialStore.setState({ trials: trials.map(syncable) });

/** Show Edit's day buttons beside the row menus, as the show page wires both. */
function Harness() {
  const { trialRowMenu, trialDialogs, changeTrialDay } = useTrialRowActions('s1', true);
  return (
    <div>
      {trials.map(trial => (
        <div key={trial.id}>
          <button type="button" onClick={() => changeTrialDay(trial.id)}>
            Change day for {trial.name}
          </button>
          {trialRowMenu(trial.id, trial.name ?? '')}
        </div>
      ))}
      {trialDialogs}
    </div>
  );
}

const selectedTab = (panel: HTMLElement) =>
  within(panel).getByRole('tab', { selected: true }).textContent;

async function cancel(user: ReturnType<typeof render>['user'], panel: HTMLElement) {
  await user.click(within(panel).getByRole('button', { name: /cancel/i }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
}

async function openFromRowMenu(user: ReturnType<typeof render>['user'], name: string) {
  await user.click(screen.getByRole('button', { name: `Trial actions for ${name}` }));
  await user.click(await screen.findByRole('menuitem', { name: 'Edit Trial' }));
  return screen.findByRole('dialog');
}

describe('useTrialRowActions Change day (MYK9-3281)', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    seedStore();
  });

  it("opens a non-first trial's Edit Trial on Scheduling with its saved day showing", async () => {
    const { user } = render(<Harness />);

    await user.click(screen.getByRole('button', { name: 'Change day for Sunday Trial 2' }));

    const panel = await screen.findByRole('dialog');
    expect(selectedTab(panel)).toMatch(/scheduling/i);
    expect(within(panel).queryByText('Pick a date')).not.toBeInTheDocument();
    expect(within(panel).getByText(/May 10(th)?, 2026/)).toBeVisible();
  });

  it('opens Scheduling again after a cancel, and ordinary Edit Trial still opens Basic Info', async () => {
    const { user } = render(<Harness />);

    await user.click(screen.getByRole('button', { name: 'Change day for Sunday Trial 2' }));
    await cancel(user, await screen.findByRole('dialog'));

    const plainEdit = await openFromRowMenu(user, 'Sunday Trial 2');
    expect(selectedTab(plainEdit)).toMatch(/basic/i);
    expect(within(plainEdit).getByDisplayValue('Sunday Trial 2')).toBeVisible();
    await cancel(user, plainEdit);

    await user.click(screen.getByRole('button', { name: 'Change day for Saturday Trial 1' }));
    const again = await screen.findByRole('dialog');
    expect(selectedTab(again)).toMatch(/scheduling/i);
    expect(within(again).getByText(/May 9(th)?, 2026/)).toBeVisible();
  });
});
