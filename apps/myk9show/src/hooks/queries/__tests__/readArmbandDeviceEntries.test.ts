/**
 * MYK9-3138: the device-copy rows have the shape the server read returns, come from the replica
 * alone (no server read), and survive an empty trial or a show with no entries.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  synced: true,
  trials: [] as Array<Record<string, unknown>>,
  classesByTrial: {} as Record<string, Array<{ id: string }>>,
  entries: [] as Array<Record<string, unknown>>,
  serverCalls: 0,
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => {
      state.serverCalls += 1;
      throw new Error('the device copy must not read the server');
    },
  },
}));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: () => {
      state.serverCalls += 1;
      throw new Error('the device copy must not read the server');
    },
  },
}));
vi.mock('@/services/replication/entriesShowSyncState', () => ({
  hasShowEntriesSynced: async () => state.synced,
}));
vi.mock('@/services/database/entries/armbandBackfill', () => ({
  backfillMissingArmbands: async (rows: unknown[]) => rows,
}));
vi.mock('@/services/replication', () => ({
  replicatedTrialsTable: { getTrialsByShow: async () => state.trials },
  replicatedClassesTable: {
    getClassesByTrial: async (trialId: string) => state.classesByTrial[trialId] ?? [],
  },
  replicatedEntriesTable: { getEntriesByShow: async () => state.entries },
  replicatedDogsTable: {
    getAllDogs: async () => [{ id: 'd1', callName: 'Rex', ownerId: null }],
  },
  replicatedDogRegistrationsTable: {
    getRegistrationsForDogs: async () => [
      { dog_id: 'd1', organization: 'AKC', breed: 'Beagle', is_primary: true },
    ],
  },
}));
vi.mock('@/services/database/entries/entryHandlerReadBoundary', () => ({
  mapReplicatedEntriesWithHandlerIdentity: async (
    entries: Array<Record<string, unknown>>,
    _dogs: unknown,
    mapEntry: (entry: Record<string, unknown>) => Record<string, unknown>
  ) =>
    entries.map(entry => ({
      ...mapEntry(entry),
      handler_identity: { name: 'Pat Owner', person: null, source: 'owner' },
    })),
}));

import { readArmbandDeviceEntries } from '../readArmbandDeviceEntries';
import { mapEntryToArmbandLabelEntry } from '../useArmbandLabelData';

const lateEntry = {
  id: 'e1',
  showId: 'show-1',
  dogId: 'd1',
  classId: 'c1',
  armband: '101',
  isDayOfShow: true,
  entryStatus: 'confirmed',
  checkInStatus: 'no-status',
};

describe('readArmbandDeviceEntries', () => {
  beforeEach(() => {
    state.synced = true;
    state.trials = [
      { id: 't1', date: '2026-12-20', registryId: undefined },
      { id: 't2', date: '2026-12-21', registryId: undefined },
    ];
    // t2 is a draft trial with no classes: the report reads would have gone to the server.
    state.classesByTrial = { t1: [{ id: 'c1' }] };
    state.entries = [
      lateEntry,
      { ...lateEntry, id: 'pulled', checkInStatus: 'pulled' },
      { ...lateEntry, id: 'gone', deletedAt: '2026-12-20T10:00:00Z' },
    ];
    state.serverCalls = 0;
  });

  it('returns rows the label mapping reads as a printable entry, with an empty trial in the show', async () => {
    const rows = await readArmbandDeviceEntries('show-1');
    // A pulled entry stays so a put-back shows without reopening; the verdicts decide printing.
    expect(rows.map(row => row.id)).toEqual(['e1', 'pulled']);
    expect(mapEntryToArmbandLabelEntry(rows[0]!)).toMatchObject({
      id: 'e1',
      dogId: 'd1',
      classId: 'c1',
      trialId: 't1',
      calendarDay: '2026-12-20',
      armband: 101,
      callName: 'Rex',
      breed: 'Beagle',
      handler: 'Pat Owner',
      isDayOfShow: true,
    });
    expect(state.serverCalls).toBe(0);
  });

  it('reads a synced show with no entries as empty, not as a missing copy', async () => {
    state.entries = [];
    await expect(readArmbandDeviceEntries('show-1')).resolves.toEqual([]);
  });

  it('refuses a show this device never finished downloading', async () => {
    state.synced = false;
    await expect(readArmbandDeviceEntries('show-1')).rejects.toThrow(/no saved copy/);
  });
});
