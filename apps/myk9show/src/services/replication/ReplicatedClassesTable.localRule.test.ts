/**
 * MYK9-2866: a rule found by an online lookup is saved onto the local class, so scoring and
 * displays use the rulebook time without a sync. The write is local-only: no mutation is queued,
 * and a row with an unsent edit stays dirty.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { databaseManager, REPLICATION_STORES } from '@myk9/replication';
import { ReplicatedClassesTable, type ReplicatedClass } from './ReplicatedClassesTable';
import type { TimeLimitRule } from './resolveClassTimeLimitRules';

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const ID = 'class-1';
const rule = (level: string, fixed: number): TimeLimitRule => ({
  fixed,
  forElement: 'Container',
  forLevel: level,
});

describe('ReplicatedClassesTable.saveLocalTimeLimitRule (MYK9-2866)', () => {
  let table: ReplicatedClassesTable;

  const seed = async (data: Partial<ReplicatedClass>, isDirty = false) => {
    await table.set(
      ID,
      {
        id: ID,
        trialId: 'trial-1',
        name: 'Class',
        element: 'Container',
        ...data,
      } as ReplicatedClass,
      isDirty,
      undefined,
      3
    );
  };
  const pendingCount = async () =>
    (await (await databaseManager.getDatabase('test')).getAll(REPLICATION_STORES.PENDING_MUTATIONS))
      .length;

  beforeEach(async () => {
    await databaseManager.reset();
    table = new ReplicatedClassesTable();
    await table.clearCache();
  });

  afterEach(async () => {
    await databaseManager.reset();
  });

  it('saves a rule onto a class that has none cached', async () => {
    await seed({ level: 'Novice' });

    expect(await table.saveLocalTimeLimitRule(ID, rule('Novice', 180))).toBe(true);

    expect((await table.get(ID))?.timeLimitRule).toEqual(rule('Novice', 180));
    expect(await pendingCount()).toBe(0);
  });

  it('replaces a rule cached for the level the class had before', async () => {
    await seed({ level: 'Advanced', timeLimitRule: rule('Novice', 180) });

    expect(await table.saveLocalTimeLimitRule(ID, rule('Advanced', 240))).toBe(true);

    expect((await table.get(ID))?.timeLimitRule).toEqual(rule('Advanced', 240));
  });

  it('leaves a row with an unsent edit dirty and queues nothing', async () => {
    await seed({ level: 'Novice' }, true);
    const before = await table.getReplicatedRow(ID);

    await table.saveLocalTimeLimitRule(ID, rule('Novice', 180));

    const after = await table.getReplicatedRow(ID);
    expect(after?.isDirty).toBe(true);
    expect(after?.version).toBe(before?.version);
    expect(after?.data.timeLimitRule).toEqual(rule('Novice', 180));
    expect(await pendingCount()).toBe(0);
  });

  it('ignores a rule for another level, a missing class and a repeat', async () => {
    await seed({ level: 'Advanced' });

    expect(await table.saveLocalTimeLimitRule(ID, rule('Novice', 180))).toBe(false);
    expect(await table.saveLocalTimeLimitRule('nope', rule('Novice', 180))).toBe(false);
    expect((await table.get(ID))?.timeLimitRule).toBeUndefined();

    expect(await table.saveLocalTimeLimitRule(ID, rule('Advanced', 240))).toBe(true);
    expect(await table.saveLocalTimeLimitRule(ID, rule('Advanced', 240))).toBe(false);
  });
});
