/**
 * MYK9-2679 (plan docs/plan-entry-window-times.md section 8, edit paths, offline-first): Edit Show
 * and the wizard's edit mode change only the closing time. On the real replica, queue and
 * conflict path, the queued write names entry_close_time and never entry_open_time, so another
 * secretary's change to the opening survives the replay; a fresh sync then reopens the form with
 * both times, so an optimistic local value cannot mask a dropped column.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import {
  configureConflictSurfacing,
  databaseManager,
  MutationManager,
  REPLICATION_STORES,
  refetchDirtyRowsById,
  type PendingMutation,
} from '@myk9/replication';
import { render } from '@/test/utils/testUtils';
import { Tabs } from '@/components/ui/tabs';
import { replicatedShowsTable as shows } from '@/services/replication/ReplicatedShowsTable';
import { useShowStore } from '@/store/showStore';
import {
  changedShowSaveData,
  showToFormData,
} from '@/components/panels/edit/ShowEditPanel.helpers';
import { ShowEditBasicInfoTab } from '@/components/panels/edit/ShowEditBasicInfoTab';
import { buildEditModeDraft } from '@/pages/secretary/ShowCreationWizard/buildEditModeDraft';
import {
  transformWizardDataToShow,
  wizardEditShowUpdates,
} from '@/pages/secretary/ShowCreationWizard/showCreationWizardTransformers';
import { createWizardTrialView } from '@/utils/wizardTrialNames';
import type { ReplicatedShow } from '@/services/replication/replicatedShowTypes';
import type { StoreShow } from '@/types/show-types';

vi.mock('@myk9/core', async importOriginal => ({
  ...(await importOriginal<typeof import('@myk9/core')>()),
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock('@/config/dataSource', () => ({ shouldUseMockData: () => false }));

const SHOW = 'show-1';
const AUTH = 'entry-window-user';

/** The server's row: days at midnight UTC, times read back as `HH:MM:SS`. */
const serverShow = (extra: Record<string, unknown> = {}) => ({
  id: SHOW,
  name: 'Spring Specialty',
  organization: 'AKC',
  club_id: 'club-1',
  start_date: '2027-01-09T00:00:00+00:00',
  end_date: '2027-01-09T00:00:00+00:00',
  status: 'draft',
  entry_open_date: '2026-12-05T00:00:00+00:00',
  entry_open_time: '08:00:00',
  entry_close_date: '2026-12-19T00:00:00+00:00',
  entry_close_time: '23:59:00',
  version: 3,
  ...extra,
});

describe('a close-only edit of the entry window (MYK9-2679)', () => {
  let manager: MutationManager;
  const conflicts: unknown[] = [];
  const onConflict = (event: Event) => conflicts.push(event);

  const supabase = () =>
    ({
      from: () => ({
        update: () => {
          const builder = {
            eq: () => builder,
            select: async () => {
              throw new TypeError('Failed to fetch');
            },
          };
          return builder;
        },
      }),
    }) as unknown as SupabaseClient;

  const adapter = () =>
    (
      shows as unknown as { getRowRefetchAdapter(): Parameters<typeof refetchDirtyRowsById>[1] }
    ).getRowRefetchAdapter();
  const toLocalRow = (row: unknown) =>
    (adapter().toLocalRow as (r: unknown) => ReplicatedShow)(row);

  const pullShow = (copy: Record<string, unknown>) =>
    refetchDirtyRowsById(
      shows as unknown as Parameters<typeof refetchDirtyRowsById>[0],
      { ...adapter(), fetchRowsById: async () => [copy] },
      [SHOW]
    );

  /** Every queued show UPDATE, merged in order: what the replay sends. */
  const queuedUpdate = async (): Promise<Record<string, unknown>> => {
    const pending: PendingMutation[] = await manager.getPendingMutationsForTable('shows');
    const merged: Record<string, unknown> = {};
    for (const m of pending.filter(u => u.operation === 'UPDATE')) Object.assign(merged, m.data);
    return merged;
  };

  /** The store copy the edit surfaces open from, as the local replica holds it. */
  const openStoreShow = async () => {
    const row = (await shows.get(SHOW))!;
    const show = { ...row, events: [], source: 'myK9Show' } as unknown as StoreShow;
    useShowStore.setState({ shows: [show], error: null, isLoading: false });
    return show;
  };

  beforeEach(async () => {
    conflicts.length = 0;
    await databaseManager.reset();
    const db = await databaseManager.getDatabase('test');
    await db.clear(REPLICATION_STORES.PENDING_MUTATIONS);
    await db.clear(REPLICATION_STORES.FAILED_MUTATIONS);
    configureConflictSurfacing(true);
    window.addEventListener('replication:conflict', onConflict);
    manager = new MutationManager(supabase(), {
      retryBackoffBase: 60_000,
      getCurrentUserId: async () => AUTH,
      getCurrentUploadContext: async () => ({ authUserId: AUTH, supabaseClient: supabase() }),
    });
    shows.setMutationManager(manager);
    await shows.clearCache();
    await shows.set(SHOW, toLocalRow(serverShow()), false, undefined, 3);
  });

  afterEach(async () => {
    manager.destroy();
    window.removeEventListener('replication:conflict', onConflict);
    await databaseManager.reset();
  });

  /** Another secretary moves the opening to 9:15 AM; this device pulls it, then replays. */
  async function serverMovesOpeningThenReplay() {
    await pullShow(serverShow({ entry_open_time: '09:15:00', version: 4 }));
    expect(conflicts).toHaveLength(0);
    const queued = await queuedUpdate();
    // The replay is a PATCH of the queued columns over the server's row.
    return { ...serverShow({ entry_open_time: '09:15:00', version: 4 }), ...queued };
  }

  async function expectFreshSyncReopensBothTimes(server: Record<string, unknown>) {
    await shows.clearCache();
    await shows.set(SHOW, toLocalRow({ ...server, entry_close_time: '17:00:00' }), false);
    const reopened = showToFormData(await openStoreShow());
    expect(reopened).toMatchObject({ entryOpenTime: '09:15', entryCloseTime: '17:00' });
    render(
      <Tabs value="basic">
        <ShowEditBasicInfoTab
          data={reopened}
          availableShowTypes={['AKC']}
          clubs={[{ id: 'club-1', name: 'Club' }]}
          handleInputChange={() => vi.fn()}
          handleSelectChange={() => vi.fn()}
        />
      </Tabs>
    );
    expect(
      within(screen.getByTestId('show-entry-period-field')).getByRole('button', {
        name: /entry period/i,
      })
    ).toHaveTextContent('Dec 5, 2026 at 9:15 AM → Dec 19, 2026 at 5:00 PM');
  }

  it('Edit Show queues entry_close_time only, and the opening changed elsewhere survives', async () => {
    const opened = showToFormData(await openStoreShow());
    const changes = changedShowSaveData(opened, { ...opened, entryCloseTime: '17:00' });
    expect(changes).toEqual({ entryCloseTime: '17:00', assignedJudges: [] });

    await useShowStore.getState().updateShow(SHOW, changes as never);

    const queued = await queuedUpdate();
    expect(queued).toMatchObject({ entry_close_time: '17:00' });
    expect(queued).not.toHaveProperty('entry_open_time');
    expect(queued).not.toHaveProperty('entry_open_date');
    expect(queued).not.toHaveProperty('entry_close_date');

    const server = await serverMovesOpeningThenReplay();
    expect(server).toMatchObject({ entry_open_time: '09:15:00', entry_close_time: '17:00' });
    expect((await shows.getReplicatedRow(SHOW))!.data).toMatchObject({
      entryOpenTime: '09:15:00',
      entryCloseTime: '17:00',
    });
    await expectFreshSyncReopensBothTimes(server);
  });

  it('a time-only edit sends only the time when the row holds the days as stored timestamps', async () => {
    const opened = showToFormData(await openStoreShow());
    expect(opened).toMatchObject({ entryCloseDate: expect.stringMatching(/^2026-12-19T/) });
    // The picker hands the form the day it shows (YYYY-MM-DD) beside the new time.
    const close = changedShowSaveData(opened, {
      ...opened,
      entryCloseDate: '2026-12-19',
      entryCloseTime: '17:00',
    });
    expect(close).toEqual({ entryCloseTime: '17:00', assignedJudges: [] });
    const open = changedShowSaveData(opened, {
      ...opened,
      entryOpenDate: '2026-12-05',
      entryOpenTime: '09:15',
    });
    expect(open).toEqual({ entryOpenTime: '09:15', assignedJudges: [] });
    // A real day change is still sent, as the day picked.
    expect(changedShowSaveData(opened, { ...opened, entryCloseDate: '2026-12-20' })).toEqual({
      entryCloseDate: '2026-12-20',
      assignedJudges: [],
    });
  });

  it("the server's echo of this device's own closing time is no conflict", async () => {
    const opened = showToFormData(await openStoreShow());
    const changes = changedShowSaveData(opened, { ...opened, entryCloseTime: '17:00' });
    await useShowStore.getState().updateShow(SHOW, changes as never);

    // The server reads the saved time back as `HH:MM:SS`.
    await pullShow(serverShow({ entry_close_time: '17:00:00', version: 4 }));

    expect(conflicts).toHaveLength(0);
  });

  it("the wizard's edit mode queues entry_close_time only, and the opening survives", async () => {
    const existingShow = await openStoreShow();
    const draft = buildEditModeDraft({
      editMode: { showId: SHOW, mode: 'edit-show' } as never,
      existingShow,
      showTrials: [],
      existingClasses: [],
      people: [],
    });
    expect(draft.show).toMatchObject({
      entryOpenDate: '2026-12-05',
      entryOpenTime: '08:00',
      entryCloseDate: '2026-12-19',
      entryCloseTime: '23:59',
    });
    const wizardShow = transformWizardDataToShow(
      { ...draft.show, entryCloseTime: '17:00', acceptCheckPayments: false },
      [],
      {},
      [],
      'draft',
      { showId: SHOW, mode: 'edit-show' } as never,
      createWizardTrialView([], [])
    );
    // The save path in useShowCreationWizardActions.
    await useShowStore
      .getState()
      .updateShow(SHOW, wizardEditShowUpdates(wizardShow, draft.editBaselineEntryWindow));

    const queued = await queuedUpdate();
    expect(queued).toMatchObject({ entry_close_time: '17:00' });
    expect(queued).not.toHaveProperty('entry_open_time');
    expect(queued).not.toHaveProperty('entry_open_date');
    expect(queued).not.toHaveProperty('entry_close_date');

    const server = await serverMovesOpeningThenReplay();
    expect(server).toMatchObject({ entry_open_time: '09:15:00', entry_close_time: '17:00' });
    await expectFreshSyncReopensBothTimes(server);
  });

  it("the wizard's edit save leaves alone an opening that replicated in before Save", async () => {
    const editMode = { showId: SHOW, mode: 'add-trials' } as never;
    const draft = buildEditModeDraft({
      editMode,
      existingShow: await openStoreShow(),
      showTrials: [],
      existingClasses: [],
      people: [],
    });
    // Another secretary moves the opening to 9:15 AM; this device receives it while the draft is
    // open, so the store copy the save compares against already holds it.
    await shows.set(
      SHOW,
      toLocalRow(serverShow({ entry_open_time: '09:15:00', version: 4 })),
      false,
      undefined,
      4
    );
    await openStoreShow();

    const wizardShow = transformWizardDataToShow(
      { ...draft.show, entryCloseTime: '17:00', acceptCheckPayments: false },
      [],
      {},
      [],
      'draft',
      editMode,
      createWizardTrialView([], [])
    );
    await useShowStore
      .getState()
      .updateShow(SHOW, wizardEditShowUpdates(wizardShow, draft.editBaselineEntryWindow));

    const queued = await queuedUpdate();
    expect(queued).toMatchObject({ entry_close_time: '17:00' });
    expect(queued).not.toHaveProperty('entry_open_time');
    expect((await shows.getReplicatedRow(SHOW))!.data).toMatchObject({
      entryOpenTime: '09:15:00',
      entryCloseTime: '17:00',
    });
  });
});
