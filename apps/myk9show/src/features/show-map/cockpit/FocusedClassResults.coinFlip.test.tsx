/**
 * MYK9-1473, moved onto Show Desk (MYK9-2693): a recorded coin flip can be corrected until the
 * results are released, and the dialog never opens empty when the show details are not read yet.
 * Renders the real focused class, its real control and the real coin-flip dialog; only the rows
 * the provider would read and the mutations are stand-ins.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { replicatedClassesTable } from '@/services/replication';
import { render, screen, waitFor, within } from '@/test/utils/testUtils';
import { buildResultsClassRows } from '@/features/results-tab/buildResultsClassRows';
import type { SecretaryEntry } from '@/services/database/entries';
import type { SyncableTrial, SyncableTrialClass } from '@/store/trial-store-types';
import { EMPTY_STATE, writeLocalPlacements } from '@/features/placements/localPlacementStore';
import { FocusedClassResults } from './FocusedClassResults';

const SYNC = {
  _version: 1,
  _lastModified: new Date(0),
  _lastModifiedBy: '',
  _syncStatus: 'synced',
} as const;

const trial = {
  id: 'trial-1',
  showId: 'show-1',
  showName: 'Fall Trial',
  trialDate: '2026-10-10',
  trialNumber: '1',
  status: 'Scheduled',
  ...SYNC,
} as SyncableTrial;

const cls = {
  id: 'class-1',
  element: 'Containers',
  level: 'Novice',
  section: '',
  judgeId: 'j1',
  judgeName: 'Pat Judge',
  startTime: '08:00',
  status: 'Completed',
  entries: 0,
  ...SYNC,
} as SyncableTrialClass;

const entry = (id: string, armband: string, fields: Record<string, unknown>) =>
  ({
    id,
    class_id: 'class-1',
    entry_status: 'confirmed',
    check_in_status: 'checked-in',
    is_scored: true,
    result_status: 'qualified',
    armband,
    search_time_seconds: 41,
    total_faults: 0,
    dog: { id: `d-${id}`, name: id, call_name: id },
    handler: 'Jane Doe',
    handler_person: null,
    results_line: `${id}|line`,
    ...fields,
  }) as unknown as SecretaryEntry;

const RECORDED = [
  entry('Bella', '31', { final_placement: 1, placement_tiebreak: 1 }),
  entry('Rex', '12', { final_placement: 2, placement_tiebreak: 2 }),
];
const UNRESOLVED = [
  entry('Bella', '31', { final_placement: 1, placement_tie: 'unresolved' }),
  entry('Rex', '12', { final_placement: 2, placement_tie: 'unresolved' }),
];

function rowsFor(entries: SecretaryEntry[], opts: { released: boolean; checked: boolean }) {
  return buildResultsClassRows({
    trials: [trial],
    trialClasses: { 'trial-1': [cls] },
    verifiedByClassId: new Map([
      [
        'class-1',
        opts.checked ? { at: '2026-10-10T15:45:00Z', by: 'auth-me' } : { at: null, by: null },
      ],
    ]),
    releasedAtByClassId: new Map([['class-1', opts.released ? '2026-10-10T16:00:00Z' : null]]),
    paperworkByClassId: new Map(),
    entries,
  });
}

const data = vi.hoisted(() => ({ value: {} as Record<string, unknown>, retry: vi.fn() }));
vi.mock('./FocusedClassResultsData', () => ({
  useFocusedClassResultsData: () => data.value,
}));

const save = vi.hoisted(() => vi.fn());
vi.mock('@/features/results-tab/useRecordCoinFlip', () => ({
  useRecordCoinFlip: () => ({ save, isPending: false }),
}));
vi.mock('@/hooks/useShowManageScope', () => ({
  useShowManageScope: () => ({ status: 'resolved', canManage: true, canOperate: true }),
}));
vi.mock('@/hooks/mutations/useReleaseResults', () => ({
  useReleaseResults: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/mutations/useUnreleaseResults', () => ({
  useUnreleaseResults: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/features/results-tab/useClassUnsyncedScores', () => ({
  useClassUnsyncedScores: () => false,
  classHasUnsyncedScores: async () => false,
}));
vi.mock('@/features/show-map/useResultsVerifiedMutations', () => ({
  useResultsVerifiedMutations: () => ({
    verifyAsync: vi.fn(),
    undo: vi.fn(),
    isPending: false,
    refreshClass: vi.fn(),
  }),
}));
vi.mock('@/hooks/useNetworkStatus', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/useNetworkStatus')>()),
  useIsOnline: () => true,
}));
vi.mock('@/features/placements/placementOwner', () => ({
  currentAuthUserId: async () => 'auth-me',
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'auth-me' } }) }));

function setData(
  entries: SecretaryEntry[],
  opts: {
    released?: boolean;
    checked?: boolean;
    rankingKeyState?: string;
    ranksByPoints?: boolean;
  } = {}
) {
  data.value = {
    rows: rowsFor(entries, { released: opts.released ?? false, checked: opts.checked ?? true }),
    readState: 'ready',
    refreshFailed: false,
    retry: data.retry,
    isNationals: opts.rankingKeyState && opts.rankingKeyState !== 'ready' ? null : false,
    ranksByPoints:
      opts.rankingKeyState && opts.rankingKeyState !== 'ready'
        ? null
        : (opts.ranksByPoints ?? false),
    rankingKeyState: opts.rankingKeyState ?? 'ready',
    trials: [trial],
  };
}

function renderClass() {
  return render(
    <FocusedClassResults
      showId="show-1"
      classId="class-1"
      className="Containers Novice"
      timeZone="America/Chicago"
      canPrintResults
      onPrint={vi.fn()}
    />
  );
}

beforeEach(() => {
  // The control reads the classes replica (IndexedDB) for the sync gate; settle it in memory.
  vi.spyOn(replicatedClassesTable, 'getReplicatedRow').mockResolvedValue(null);
  vi.spyOn(replicatedClassesTable, 'hasUnsyncedLocalWork').mockResolvedValue(false);
  save.mockReset();
  save.mockResolvedValue(undefined);
  data.retry.mockReset();
});

describe('Show Desk reconnect notice (MYK9-3130)', () => {
  it('shows what changed after reconnecting, names the dogs, and can be dismissed', async () => {
    localStorage.clear();
    writeLocalPlacements('show-1', {
      ...EMPTY_STATE,
      userId: 'auth-me',
      notices: [
        {
          id: 'n1',
          classId: 'class-1',
          className: 'Containers Novice',
          lines: ['Armband 12, Rex: 3rd here, 2nd on myK9Show'],
        },
      ],
    });
    setData(RECORDED);
    const { user } = renderClass();

    expect(await screen.findByText('Placements changed after reconnecting')).toBeInTheDocument();
    expect(screen.getByText('Armband 12, Rex: 3rd here, 2nd on myK9Show')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(() =>
      expect(screen.queryByText('Placements changed after reconnecting')).toBeNull()
    );
    localStorage.clear();
  });
});

describe('Show Desk coin flip correction', () => {
  it('offers Change coin-flip order on a checked, unreleased class and reopens the recorded order', async () => {
    setData(RECORDED);
    const { user } = renderClass();

    await user.click(await screen.findByRole('button', { name: 'Change coin-flip order' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Change the coin flip')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Armband ?31 ?Bella/ })).toHaveTextContent(
      '1st'
    );

    await user.click(within(dialog).getByRole('button', { name: /Armband ?12 ?Rex/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Save coin flip' }));

    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({
        classId: 'class-1',
        trialId: 'trial-1',
        orders: [['Rex', 'Bella']],
      })
    );
  });

  it('also offers it before the check is saved', async () => {
    setData(RECORDED, { checked: false });
    renderClass();
    expect(
      await screen.findByRole('button', { name: 'Change coin-flip order' })
    ).toBeInTheDocument();
  });

  it('hides it once the results are released', async () => {
    setData(RECORDED, { released: true });
    renderClass();
    await screen.findByRole('region', { name: /scores/i });
    expect(screen.queryByRole('button', { name: 'Change coin-flip order' })).toBeNull();
  });

  // Codex round 8: the server keeps a dog pulled after it ran in its tie group, so the dialog must
  // send that dog too, or the RPC refuses the partial group (MK016).
  it('keeps a dog pulled after it ran in the group it sends', async () => {
    setData([RECORDED[0]!, { ...RECORDED[1], check_in_status: 'pulled' } as SecretaryEntry]);
    const { user } = renderClass();

    await user.click(await screen.findByRole('button', { name: 'Change coin-flip order' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /Armband ?12 ?Rex/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Save coin flip' }));

    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({
        classId: 'class-1',
        trialId: 'trial-1',
        orders: [['Rex', 'Bella']],
      })
    );
  });

  it('opens the recorder from Record coin flip, and shows the retry, not an empty dialog, when the show details cannot be read', async () => {
    setData(UNRESOLVED, { checked: false, rankingKeyState: 'unavailable' });
    const { user } = renderClass();

    await user.click(await screen.findByRole('button', { name: 'Record coin flip' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Save coin flip' })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(data.retry).toHaveBeenCalledTimes(1);
  });

  // MYK9-2492: the server validates a tie group by the stored flag, not the hide switch, so on a
  // flagged show (switch off) dogs equal on points and time stay in one group whatever their faults.
  it('sends dogs tied on points and time as one group on a flagged show, whatever their faults', async () => {
    const tied = [
      entry('Bella', '31', {
        final_placement: 1,
        placement_tie: 'unresolved',
        points_earned: 20,
        total_faults: 0,
      }),
      entry('Rex', '12', {
        final_placement: 1,
        placement_tie: 'unresolved',
        points_earned: 20,
        total_faults: 2,
      }),
    ];
    setData(tied, { checked: false, ranksByPoints: true });
    const { user } = renderClass();

    await user.click(await screen.findByRole('button', { name: 'Record coin flip' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /Armband ?12 ?Rex/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Save coin flip' }));

    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({
        classId: 'class-1',
        trialId: 'trial-1',
        orders: [['Rex', 'Bella']],
      })
    );
  });
});
