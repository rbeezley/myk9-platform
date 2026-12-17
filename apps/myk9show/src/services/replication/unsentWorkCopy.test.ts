import { beforeEach, describe, expect, it } from 'vitest';
import { databaseManager, REPLICATION_STORES, type PendingMutation } from '@myk9/replication';
import {
  buildUnsentWorkCopy,
  parseUnsentWorkCopy,
  restoreUnsentWorkCopy,
  unsentCopyFileName,
} from './unsentWorkCopy';

const ME = 'user-me';

async function db() {
  return databaseManager.getDatabase('unsentWorkCopy.test');
}
async function reset() {
  const d = await db();
  await d.clear(REPLICATION_STORES.PENDING_MUTATIONS);
  await d.clear(REPLICATION_STORES.FAILED_MUTATIONS);
  await d.clear(REPLICATION_STORES.SYNC_METADATA);
}
function change(id: string, extra: Partial<PendingMutation> = {}): PendingMutation {
  return {
    id,
    authUserId: ME,
    tableName: 'entries',
    operation: 'UPDATE',
    rowId: `row-${id}`,
    data: { check_in_status: 'checked-in' },
    timestamp: 100,
    retries: 0,
    status: 'pending',
    sequenceNumber: 1,
    ...extra,
  };
}

const sequencer = {
  floor: 0,
  next(persisted: number | undefined) {
    this.floor = Math.max(persisted ?? 0, this.floor) + 1;
    return this.floor;
  },
};

async function loadRow(tableName: string, rowId: string) {
  const d = await db();
  await d.put(REPLICATION_STORES.REPLICATED_TABLES, { tableName, id: rowId, data: {}, version: 1 });
}

beforeEach(async () => {
  await reset();
  (await db()).clear(REPLICATION_STORES.REPLICATED_TABLES);
  sequencer.floor = 0;
});

describe('buildUnsentWorkCopy', () => {
  it("holds this account's waiting and refused changes in queue order, and nobody else's", async () => {
    const d = await db();
    await d.put(REPLICATION_STORES.PENDING_MUTATIONS, change('b', { sequenceNumber: 2 }));
    await d.put(REPLICATION_STORES.PENDING_MUTATIONS, change('a', { sequenceNumber: 1 }));
    await d.put(REPLICATION_STORES.PENDING_MUTATIONS, change('other', { authUserId: 'someone' }));
    await d.put(
      REPLICATION_STORES.FAILED_MUTATIONS,
      change('refused', { status: 'failed', sequenceNumber: 3, error: 'no' })
    );
    const copy = await buildUnsentWorkCopy(ME);
    expect(copy.accountId).toBe(ME);
    expect(copy.changes.map(c => c.id)).toEqual(['a', 'b', 'refused']);
  });
});

describe('parseUnsentWorkCopy', () => {
  it('reads back what was saved', async () => {
    const d = await db();
    await d.put(REPLICATION_STORES.PENDING_MUTATIONS, change('a'));
    const copy = await buildUnsentWorkCopy(ME);
    const parsed = parseUnsentWorkCopy(JSON.stringify(copy));
    expect(parsed).toEqual({ ok: true, copy });
  });

  it.each([
    ['not JSON', 'hello'],
    ['another JSON file', '{"a":1}'],
    ['a newer version', JSON.stringify({ format: 'myk9-unsent-work', version: 2 })],
    [
      'a change with no table',
      JSON.stringify({
        format: 'myk9-unsent-work',
        version: 1,
        savedAt: 'x',
        accountId: ME,
        changes: [{ id: 'a' }],
      }),
    ],
  ])('refuses %s', (_name, text) => {
    expect(parseUnsentWorkCopy(text).ok).toBe(false);
  });
});

describe('restoreUnsentWorkCopy', () => {
  const copyOf = (changes: PendingMutation[], accountId = ME) => ({
    format: 'myk9-unsent-work' as const,
    version: 1 as const,
    savedAt: 'now',
    accountId,
    changes,
  });

  beforeEach(async () => {
    for (const id of ['a', 'b', 'r', 'f']) await loadRow('entries', `row-${id}`);
  });

  it('queues each change as waiting, in order, with the old failure marks cleared', async () => {
    const refused = change('r', {
      status: 'failed',
      failureKind: 'permanent',
      error: 'refused',
      failedAt: 5,
      retries: 3,
      sequenceNumber: 2,
      ownerIsAnonymous: true,
      showId: 's',
    });
    const result = await restoreUnsentWorkCopy(
      copyOf([refused, change('a', { sequenceNumber: 1 })]),
      ME,
      sequencer
    );
    expect(result).toEqual({ ok: true, restored: 2, alreadyHere: 0 });
    const queued = (await (
      await db()
    ).getAll(REPLICATION_STORES.PENDING_MUTATIONS)) as PendingMutation[];
    const byId = Object.fromEntries(queued.map(m => [m.id, m]));
    expect(byId.a?.sequenceNumber).toBeLessThan(byId.r?.sequenceNumber ?? 0);
    expect(byId.r).toMatchObject({ status: 'pending', retries: 0, authUserId: ME });
    expect(byId.r).not.toHaveProperty('error');
    expect(byId.r).not.toHaveProperty('failureKind');
    expect(byId.r).not.toHaveProperty('showId');
    expect(byId.r?.data).toEqual(refused.data);
  });

  it('numbers loaded changes after work already waiting, and moves the counter on', async () => {
    const d = await db();
    await d.put(REPLICATION_STORES.PENDING_MUTATIONS, change('old', { sequenceNumber: 40 }));
    await restoreUnsentWorkCopy(copyOf([change('a', { sequenceNumber: 1 })]), ME, sequencer);
    expect(sequencer.floor).toBe(41);
    const added = (await d.get(REPLICATION_STORES.PENDING_MUTATIONS, 'a')) as PendingMutation;
    expect(added.sequenceNumber).toBe(41);
    const counter = (await d.get(REPLICATION_STORES.SYNC_METADATA, '__mutation_sequence__')) as {
      value: number;
    };
    expect(counter.value).toBe(41);
  });

  it('sends nothing twice when the same file is loaded again', async () => {
    const copy = copyOf([change('a'), change('b', { sequenceNumber: 2 })]);
    await restoreUnsentWorkCopy(copy, ME, sequencer);
    const second = await restoreUnsentWorkCopy(copy, ME, sequencer);
    expect(second).toEqual({ ok: true, restored: 0, alreadyHere: 2 });
    expect(await (await db()).count(REPLICATION_STORES.PENDING_MUTATIONS)).toBe(2);
  });

  it('numbers after refused changes already on this laptop too', async () => {
    const d = await db();
    await d.put(
      REPLICATION_STORES.FAILED_MUTATIONS,
      change('f', { status: 'failed', sequenceNumber: 90 })
    );
    await restoreUnsentWorkCopy(copyOf([change('a', { sequenceNumber: 1 })]), ME, sequencer);
    const added = (await d.get(REPLICATION_STORES.PENDING_MUTATIONS, 'a')) as PendingMutation;
    expect(added.sequenceNumber).toBe(91);
  });

  it("refuses an update to a row this laptop hasn't loaded, and writes nothing", async () => {
    await (await db()).delete(REPLICATION_STORES.REPLICATED_TABLES, ['entries', 'row-b']);
    const result = await restoreUnsentWorkCopy(
      copyOf([change('a'), change('b', { sequenceNumber: 2 })]),
      ME,
      sequencer
    );
    expect(result.ok).toBe(false);
    expect(await (await db()).count(REPLICATION_STORES.PENDING_MUTATIONS)).toBe(0);
  });

  it("refuses another account's file and writes nothing", async () => {
    const result = await restoreUnsentWorkCopy(
      copyOf([change('a')], 'someone-else'),
      ME,
      sequencer
    );
    expect(result.ok).toBe(false);
    expect(await (await db()).count(REPLICATION_STORES.PENDING_MUTATIONS)).toBe(0);
  });
});

describe('unsentCopyFileName', () => {
  it('names the day and time', () => {
    expect(unsentCopyFileName(new Date(2026, 11, 5, 14, 7))).toBe(
      'myk9-unsent-work-2026-12-05-1407.json'
    );
  });
});
