import { beforeEach, describe, expect, it } from 'vitest';
import { databaseManager, REPLICATION_STORES } from '@myk9/replication';
import { gatherShowStructureScopes } from '@/features/offline-readiness/showStructureScopes';
import { replicatedClassesTable } from '@/services/replication/ReplicatedClassesTable';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { replicatedShowsTable } from '@/services/replication/ReplicatedShowsTable';
import { replicatedTrialsTable } from '@/services/replication/ReplicatedTrialsTable';
import { listFinishedShowsOnDevice, removeShowFromDevice } from './finishedShowStorage';

type Rows = Parameters<typeof replicatedShowsTable.batchSet>[0];

const tables = [
  replicatedShowsTable,
  replicatedTrialsTable,
  replicatedClassesTable,
  replicatedEntriesTable,
];

async function seedShow(id: string, status: string) {
  await replicatedShowsTable.batchSet([
    { id, name: `Show ${id}`, status, startDate: '2026-11-14', endDate: '2026-11-15' },
  ] as unknown as Rows);
  await replicatedTrialsTable.batchSet([
    { id: `${id}-trial`, showId: id, date: '2026-11-14' },
  ] as never);
  await replicatedClassesTable.batchSet([
    { id: `${id}-class`, showId: id, trialId: `${id}-trial` },
  ] as never);
  await replicatedEntriesTable.batchSet([
    { id: `${id}-entry`, showId: id, classId: `${id}-class` },
  ] as never);
  const synced = { lastIncrementalSyncAt: 5, totalRows: 1, expectedRemoteRows: 1 };
  await replicatedTrialsTable.updateSyncMetadata(synced, { scopeValue: id });
  await replicatedClassesTable.updateSyncMetadata(synced, { scopeValue: `${id}-trial` });
  await replicatedEntriesTable.updateSyncMetadata(synced, { scopeValue: id });
}

async function queueChange(rowId: string, store: string, data: object = {}) {
  const db = await databaseManager.getDatabase('MutationManager');
  await db.put(store, { id: `change-${rowId}`, tableName: 'entries', rowId, data, timestamp: 1 });
}

beforeEach(async () => {
  await databaseManager.reset();
  for (const table of tables) await table.clearCache();
  const db = await databaseManager.getDatabase('MutationManager');
  await db.clear(REPLICATION_STORES.PENDING_MUTATIONS);
  await db.clear(REPLICATION_STORES.FAILED_MUTATIONS);
  await seedShow('done', 'completed');
  await seedShow('open', 'published');
});

describe('finished shows on this device', () => {
  it('lists only closed shows', async () => {
    await expect(listFinishedShowsOnDevice()).resolves.toMatchObject([
      { id: 'done', hasUnsentChanges: false },
    ]);
  });

  it('removes a closed show so that opening it downloads it again', async () => {
    await expect(removeShowFromDevice('done')).resolves.toBe('removed');

    await expect(replicatedEntriesTable.getByShowOrThrow('done')).resolves.toEqual([]);
    await expect(replicatedTrialsTable.getByShowOrThrow('done')).resolves.toEqual([]);
    await expect(replicatedClassesTable.getClassesByTrial('done-trial')).resolves.toEqual([]);
    expect((await replicatedEntriesTable.getSyncMetadata('done'))?.lastIncrementalSyncAt).toBe(0);
    expect((await gatherShowStructureScopes('done')).trials.hydrated).toBe(false);
    await expect(listFinishedShowsOnDevice()).resolves.toEqual([]);
    await expect(replicatedEntriesTable.getByShowOrThrow('open')).resolves.toHaveLength(1);
    expect((await replicatedEntriesTable.getSyncMetadata('open'))?.lastIncrementalSyncAt).toBe(5);
  });

  it.each([
    ['waiting', REPLICATION_STORES.PENDING_MUTATIONS],
    ['refused', REPLICATION_STORES.FAILED_MUTATIONS],
  ])('keeps a show with a %s change', async (_label, store) => {
    await queueChange('done-entry', store);

    await expect(listFinishedShowsOnDevice()).resolves.toMatchObject([{ hasUnsentChanges: true }]);
    await expect(removeShowFromDevice('done')).resolves.toBe('unsent');
    await expect(replicatedEntriesTable.getByShowOrThrow('done')).resolves.toHaveLength(1);
    expect((await replicatedEntriesTable.getSyncMetadata('done'))?.lastIncrementalSyncAt).toBe(5);
  });

  it('keeps a show with a new entry queued without a saved row', async () => {
    await queueChange('new-entry', REPLICATION_STORES.PENDING_MUTATIONS, { show_id: 'done' });

    await expect(removeShowFromDevice('done')).resolves.toBe('unsent');
    await expect(replicatedEntriesTable.getByShowOrThrow('done')).resolves.toHaveLength(1);
  });

  it.each([
    ['an unsent edit with nothing queued', { isDirty: true }],
    ['a row that exists only here', { isDirty: false, data: { _localOnly: true } }],
  ])('removes nothing when the show holds %s', async (_label, patch) => {
    const db = await databaseManager.getDatabase('MutationManager');
    const store = REPLICATION_STORES.REPLICATED_TABLES;
    const row = await db.get(store, ['entries', 'done-entry']);
    // Another account's row: the check has to see it too.
    await db.put(store, {
      ...row,
      ...patch,
      ownerAuthUserId: 'someone-else',
      data: { ...row.data, ...('data' in patch ? patch.data : {}) },
    });

    await expect(removeShowFromDevice('done')).resolves.toBe('unsent');
    await expect(replicatedTrialsTable.getByShowOrThrow('done')).resolves.toHaveLength(1);
    await expect(replicatedClassesTable.getClassesByTrial('done-trial')).resolves.toHaveLength(1);
  });

  it('keeps a show for a queued change that names no show and has no saved row', async () => {
    await queueChange('unknown-entry', REPLICATION_STORES.PENDING_MUTATIONS);

    await expect(removeShowFromDevice('done')).resolves.toBe('unsent');
  });

  it('keeps a show that was reopened after the page listed it', async () => {
    await replicatedShowsTable.batchSet([
      { id: 'done', name: 'Show done', status: 'published' },
    ] as unknown as Rows);

    await expect(removeShowFromDevice('done')).resolves.toBe('not-removable');
    await expect(replicatedEntriesTable.getByShowOrThrow('done')).resolves.toHaveLength(1);
  });

  it('keeps a show the automatic save would still download', async () => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    await replicatedShowsTable.batchSet([
      { id: 'done', name: 'Show done', status: 'completed', endDate: yesterday },
    ] as unknown as Rows);

    await expect(listFinishedShowsOnDevice()).resolves.toEqual([]);
    await expect(removeShowFromDevice('done')).resolves.toBe('not-removable');
  });
});
