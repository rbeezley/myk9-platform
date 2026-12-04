/**
 * MYK9-2679 (plan docs/plan-entry-window-times.md section 8, edit paths): a close-only edit's
 * queued payload carries `entry_close_time` and omits `entry_open_time`, so replaying it cannot
 * write this device's copy of the opening over a change made elsewhere, and a fresh sync of the
 * server row reads both times back into the Edit Show form.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ReplicatedShowsTable, rowToShow, type ReplicatedShow } from '../ReplicatedShowsTable';
import { spyOnWriteAndQueue } from '@/test/utils/spyOnWriteAndQueue';
import { toReplicatedUpdates } from '@/store/showUpdateFields';
import { replicatedToShow } from '@/store/showStore';
import { showToFormData } from '@/components/panels/edit/ShowEditPanel.helpers';
import { buildEditModeDraft } from '@/pages/secretary/ShowCreationWizard/buildEditModeDraft';
import {
  showToShowInput,
  transformWizardDataToShow,
  type WizardShowData,
} from '@/pages/secretary/ShowCreationWizard/showCreationWizardTransformers';
import { createWizardTrialView } from '@/utils/wizardTrialNames';

vi.mock('@/services/database/supabaseClient', () => ({ supabase: { from: vi.fn() } }));

vi.mock('@myk9/core', async importOriginal => ({
  ...(await importOriginal<typeof import('@myk9/core')>()),
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

/** The replica as a sync leaves it: the server's `HH:MM:SS` times. */
function syncedShow(): ReplicatedShow {
  return {
    id: 'show-1',
    name: 'Fall Trial',
    organization: 'AKC',
    startDate: '2026-11-07T00:00:00+00:00',
    endDate: '2026-11-08T00:00:00+00:00',
    entryOpenDate: '2026-10-01T00:00:00+00:00',
    entryCloseDate: '2026-10-24T00:00:00+00:00',
    entryOpenTime: '08:00:00',
    entryCloseTime: '23:59:00',
  };
}

describe('ReplicatedShowsTable entry window times (MYK9-2679)', () => {
  let table: ReplicatedShowsTable;
  let queueMutation: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
    table = new ReplicatedShowsTable();
    queueMutation = spyOnWriteAndQueue(table).queue;
    queueMutation.mockResolvedValue('mutation-1');
  });

  afterEach(async () => {
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
  });

  function lastPayload(): Record<string, unknown> {
    return queueMutation.mock.calls.at(-1)?.[2] as Record<string, unknown>;
  }

  it('queues only the close time for a close-only edit, even when the edit resends the opening', async () => {
    await table.set('show-1', syncedShow());

    // The wizard's edit save sends every field; the unchanged opening arrives as `HH:MM`.
    await table.updateShow(
      'show-1',
      toReplicatedUpdates({ entryOpenTime: '08:00', entryCloseTime: '17:00' })
    );

    expect(queueMutation).toHaveBeenCalledWith(
      'UPDATE',
      'show-1',
      expect.objectContaining({ entry_close_time: '17:00' })
    );
    expect(lastPayload()).not.toHaveProperty('entry_open_time');
    expect(await table.get('show-1')).toMatchObject({ entryCloseTime: '17:00' });
  });

  it("the wizard's edit mode reads both times back and a close-only edit queues only the close", async () => {
    await table.set('show-1', syncedShow());
    const editMode = { showId: 'show-1', mode: 'edit-show' } as never;
    const draft = buildEditModeDraft({
      editMode,
      existingShow: replicatedToShow(syncedShow()),
      showTrials: [],
      existingClasses: [],
      people: [],
    });
    expect(draft.show).toMatchObject({
      entryOpenDate: '2026-10-01',
      entryOpenTime: '08:00',
      entryCloseDate: '2026-10-24',
      entryCloseTime: '23:59',
    });

    // The secretary changes only the closing time; the save path useShowCreationWizardActions runs.
    const edited = { ...draft.show, entryCloseTime: '17:00' } as unknown as WizardShowData;
    const wizardShow = transformWizardDataToShow(
      edited,
      [],
      {},
      [],
      'draft',
      editMode,
      createWizardTrialView([], [])
    );
    // Style and online entries are RPC-owned, so the field map never carries them.
    await table.updateShow('show-1', toReplicatedUpdates(showToShowInput(wizardShow)));

    expect(lastPayload()).toMatchObject({ entry_close_time: '17:00' });
    expect(lastPayload()).not.toHaveProperty('entry_open_time');
    expect(lastPayload()).not.toHaveProperty('entry_open_date');
  });

  it('keeps a separate server change to the opening through replay and a fresh sync', async () => {
    await table.set('show-1', syncedShow());
    await table.updateShow('show-1', toReplicatedUpdates({ entryCloseTime: '17:00' }));
    const queued = lastPayload();

    // Meanwhile another secretary moved the opening to 9:15 AM on the server.
    const serverRow = {
      id: 'show-1',
      name: 'Fall Trial',
      organization: 'AKC',
      start_date: '2026-11-07T00:00:00+00:00',
      end_date: '2026-11-08T00:00:00+00:00',
      entry_open_date: '2026-10-01T00:00:00+00:00',
      entry_close_date: '2026-10-24T00:00:00+00:00',
      entry_open_time: '09:15:00',
      entry_close_time: '23:59:00',
    };
    // Replay: the queued UPDATE sets only the columns it names.
    const replayed = { ...serverRow, ...queued };
    expect(replayed).toMatchObject({ entry_open_time: '09:15:00', entry_close_time: '17:00' });

    // Fresh sync into an empty replica, then Edit Show reopens from it.
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
    const reopened = showToFormData(
      replicatedToShow(rowToShow(replayed as unknown as Parameters<typeof rowToShow>[0]))
    );
    expect(reopened.entryOpenTime).toBe('09:15');
    expect(reopened.entryCloseTime).toBe('17:00');
  });
});
