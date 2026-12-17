import { beforeEach, describe, expect, it } from 'vitest';
import { databaseManager, REPLICATION_STORES, type PendingMutation } from '@myk9/replication';
import { buildUnsentWorkCopy, unsentCopyFileName } from './unsentWorkCopy';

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

beforeEach(reset);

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

describe('unsentCopyFileName', () => {
  it('names the day and time', () => {
    expect(unsentCopyFileName(new Date(2026, 11, 5, 14, 7))).toBe(
      'myk9-unsent-work-2026-12-05-1407.json'
    );
  });
});
