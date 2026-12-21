import { beforeEach, describe, expect, it, vi } from 'vitest';
import { syncAtShowData } from '@/features/at-show/atShowDataAdapter';
import {
  readableShowIds,
  resetSavedShowsForTests,
  saveEnteredShowsOffline,
} from './saveEnteredShowsOffline';

/**
 * MYK9-3206: a cold offline reload listed entries under "Show not published yet" and "Class not
 * published yet". The offline My Entries read joins the show row, trials and classes, so a show
 * counts as saved only when all of them are on the device, and the save pulls the show row the
 * at-show sync does not carry.
 */
const { armbandsSync, structure, showRows, pullShowById } = vi.hoisted(() => ({
  armbandsSync: vi.fn(),
  structure: { show: true, trials: true, classes: true },
  showRows: new Set<string>(),
  pullShowById: vi.fn(),
}));

vi.mock('@/features/at-show/atShowDataAdapter', () => ({ syncAtShowData: vi.fn() }));
vi.mock('@/services/replication', () => ({
  replicatedArmbandsTable: { sync: armbandsSync },
  replicatedShowsTable: {
    getShowById: async (id: string) => (showRows.has(id) ? { id } : null),
    pullShowById,
  },
}));
vi.mock('@/features/offline-readiness/showStructureScopes', () => ({
  gatherShowStructureScopes: async () => ({
    show: { hydrated: structure.show },
    trials: { hydrated: structure.trials },
    classes: { hydrated: structure.classes },
  }),
}));
vi.mock('@/services/replication/attendedShowsFilter', () => ({ getSyncAccountId: () => 'acct-1' }));
vi.mock('@/services/LoggingService', () => ({ logger: { warn: vi.fn() } }));
vi.mock('@/services/replication/entriesShowSyncState', () => ({
  hasShowEntriesSynced: async () => true,
}));

const sync = syncAtShowData as ReturnType<typeof vi.fn>;
const showDay = new Date('2026-12-08');
const readable = (showId: string) => ({ show_id: showId, show: { end_date: '2026-12-10' } });
const unreadable = (showId: string) => ({ show_id: showId, show: null });
const settle = () => new Promise(resolve => setTimeout(resolve, 10));

beforeEach(() => {
  vi.clearAllMocks();
  resetSavedShowsForTests();
  localStorage.clear();
  structure.show = true;
  structure.trials = true;
  structure.classes = true;
  showRows.clear();
  showRows.add('a');
  sync.mockResolvedValue({ success: true });
  armbandsSync.mockResolvedValue({ success: true });
  pullShowById.mockImplementation(async (id: string) => {
    showRows.add(id);
    return { id };
  });
});

/** Save once so `a` carries a fresh saved mark, then clear the call history. */
async function saveOnce(rows = [readable('a')]): Promise<void> {
  saveEnteredShowsOffline(rows, showDay);
  await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(1));
  sync.mockClear();
  pullShowById.mockClear();
  armbandsSync.mockClear();
}

describe('saveEnteredShowsOffline keeps the whole show (MYK9-3206)', () => {
  it('pulls the show row the at-show sync does not carry when the device lacks it', async () => {
    showRows.clear();
    saveEnteredShowsOffline([readable('a')], showDay);
    await vi.waitFor(() => expect(pullShowById).toHaveBeenCalledWith('a'));
    expect(sync).toHaveBeenCalledWith('a', { skipArmbands: true });
  });

  it('sends no show request when the row is already on the device', async () => {
    saveEnteredShowsOffline([readable('a')], showDay);
    await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(1));
    expect(pullShowById).not.toHaveBeenCalled();
  });

  it.each([
    ['show row', 'show'],
    ['trials', 'trials'],
    ['classes', 'classes'],
  ] as const)(
    'saves a freshly saved show again when the device is missing its %s',
    async (_label, part) => {
      await saveOnce();
      structure[part] = false;
      saveEnteredShowsOffline([readable('a')], showDay);
      await vi.waitFor(() => expect(sync).toHaveBeenCalledWith('a', { skipArmbands: true }));
    }
  );

  it('does not count a show saved while its row could not be pulled', async () => {
    showRows.clear();
    pullShowById.mockResolvedValue(null);
    saveEnteredShowsOffline([readable('a')], showDay);
    await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(1));
    sync.mockClear();

    saveEnteredShowsOffline([readable('a')], showDay);
    await vi.waitFor(() => expect(sync).toHaveBeenCalledWith('a', { skipArmbands: true }));
  });

  it('never asks for a show the account cannot read, and does not re-save it every read', async () => {
    structure.show = false;
    saveEnteredShowsOffline([unreadable('draft')], showDay);
    await vi.waitFor(() => expect(armbandsSync).toHaveBeenCalledTimes(1));
    expect(pullShowById).not.toHaveBeenCalled();
    sync.mockClear();

    saveEnteredShowsOffline([unreadable('draft')], showDay);
    await settle();
    expect(sync).not.toHaveBeenCalled();
  });

  it('still skips a whole, freshly saved show', async () => {
    await saveOnce();
    saveEnteredShowsOffline([readable('a')], showDay);
    await settle();
    expect(sync).not.toHaveBeenCalled();
    expect(pullShowById).not.toHaveBeenCalled();
  });
});

describe('readableShowIds', () => {
  it('names only the shows the confirmed read embedded', () => {
    expect([
      ...readableShowIds([readable('a'), unreadable('b'), { show_id: null, show: {} }]),
    ]).toEqual(['a']);
  });
});
