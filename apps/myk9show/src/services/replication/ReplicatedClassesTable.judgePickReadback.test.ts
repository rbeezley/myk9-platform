/**
 * MYK9-3633: `set_class_judge` returns jsonb, so the upload's acknowledgement leaves the class
 * row at its old server version and a download that read the class before the pick can put the
 * old judge back. The row is read back with its version once the pick uploads.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { databaseManager, type RowRefetchAdapter } from '@myk9/replication';
import { replicatedClassesTable as table, type ReplicatedClass } from './ReplicatedClassesTable';

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const ID = 'class-1';

const serverRow = (judgeId: string, version: number) => ({
  id: ID,
  trial_id: 'trial-1',
  name: 'Novice',
  status: 'not_started',
  allow_waitlist: false,
  version,
  judge_assignments: [{ id: `ja-${judgeId}`, person_id: judgeId, status: 'confirmed' }],
  _judgeResolved: false,
});

type AdapterHost = { getRowRefetchAdapter(): RowRefetchAdapter<unknown, ReplicatedClass> };
const adapterHost = table as unknown as AdapterHost;
const realAdapter = adapterHost.getRowRefetchAdapter.bind(table);

/** What a sync download does with a row it read: convert it and bulk-write it with its version. */
const download = async (judgeId: string, version: number) => {
  const remote = { ...realAdapter().toLocalRow(serverRow(judgeId, version)), id: ID };
  await table.batchSet([remote], new Map([[ID, version]]));
};

const held = async () => (await table.getReplicatedRow(ID))!;

/** The row as the pick's acknowledgement leaves it: the new judge, clean, at the OLD version. */
const acknowledgedPick = () =>
  table.set(
    ID,
    {
      id: ID,
      trialId: 'trial-1',
      name: 'Novice',
      classStatus: 'not_started',
      judgeId: 'judge-b',
      judgeName: 'Bob Judge',
      judgeFirstName: 'Bob',
      judgeLastName: 'Judge',
      judgeResolved: true,
    } as ReplicatedClass,
    false,
    undefined,
    3
  );

describe('ReplicatedClassesTable.settleUploadedJudgePick (MYK9-3633)', () => {
  let serverCopy: Record<string, unknown>[];

  beforeEach(async () => {
    await databaseManager.reset();
    serverCopy = [serverRow('judge-b', 4)];
    vi.spyOn(adapterHost, 'getRowRefetchAdapter').mockImplementation(() => ({
      ...realAdapter(),
      fetchRowsById: async () => serverCopy,
    }));
    await table.clearCache();
    await acknowledgedPick();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await databaseManager.reset();
  });

  it('refuses an older download that lands after the read-back', async () => {
    await table.settleUploadedJudgePick(ID);
    await download('judge-a', 3);

    expect((await held()).serverVersion).toBe(4);
    expect((await held()).data).toMatchObject({ judgeId: 'judge-b', judgeName: 'Bob Judge' });
  });

  it('puts the new judge back when the older download landed first', async () => {
    await download('judge-a', 3);
    await table.settleUploadedJudgePick(ID);

    expect((await held()).data.judgeId).toBe('judge-b');
  });

  it('leaves a row with a queued edit alone', async () => {
    await table.set(ID, { ...(await held()).data, name: 'Novice, edited here' }, true);
    await table.settleUploadedJudgePick(ID);

    expect((await held()).data.name).toBe('Novice, edited here');
  });

  it('swallows a failed read-back: the next sync brings the row', async () => {
    vi.spyOn(adapterHost, 'getRowRefetchAdapter').mockImplementation(() => ({
      ...realAdapter(),
      fetchRowsById: async () => {
        throw new TypeError('Failed to fetch');
      },
    }));

    await expect(table.settleUploadedJudgePick(ID)).resolves.toBeUndefined();
    expect((await held()).data.judgeId).toBe('judge-b');
  });
});
