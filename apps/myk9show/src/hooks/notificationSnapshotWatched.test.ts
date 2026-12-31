import { describe, it, expect, vi, beforeEach } from 'vitest';

const db = vi.hoisted(() => {
  const calls: Array<{ table: string; filters: Array<[string, string, unknown]> }> = [];
  const answers: Array<{ data: unknown; error: unknown }> = [];
  const from = vi.fn((table: string) => {
    const call = { table, filters: [] as Array<[string, string, unknown]> };
    calls.push(call);
    const builder: Record<string, unknown> = {};
    for (const op of ['select', 'in', 'eq']) {
      builder[op] = (...args: unknown[]) => {
        if (op !== 'select') call.filters.push([op, String(args[0]), args[1]]);
        return builder;
      };
    }
    builder.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(answers.shift() ?? { data: [], error: null }).then(resolve, reject);
    return builder;
  });
  return { calls, answers, from };
});

vi.mock('@/lib/supabase', () => ({ supabase: { from: db.from } }));

import { fetchNotificationSnapshot, fetchWatchedClassIds } from './notificationSnapshotSources';

const watch = (owned: string[], favorites: Record<string, string[]> = {}) => ({
  ownedDogIds: new Set(owned),
  favoriteArmbandsByShow: new Map(
    Object.entries(favorites).map(([show, armbands]) => [show, new Set(armbands)])
  ),
});

describe('watched-class snapshot (MYK9-3267)', () => {
  beforeEach(() => {
    db.calls.length = 0;
    db.answers.length = 0;
  });

  it('finds classes by owned dog and by favorited armband, each class once', async () => {
    db.answers.push(
      { data: [{ class_id: 'c1' }, { class_id: 'c2' }], error: null },
      { data: [{ class_id: 'c2' }, { class_id: 'c3' }], error: null }
    );
    const ids = await fetchWatchedClassIds(['s1'], watch(['d1'], { s1: ['27'] }));
    expect([...ids].sort()).toEqual(['c1', 'c2', 'c3']);
    expect(db.calls[0].filters).toEqual([
      ['in', 'show_id', ['s1']],
      ['in', 'dog_id', ['d1']],
    ]);
    expect(db.calls[1].filters).toEqual([
      ['eq', 'show_id', 's1'],
      ['in', 'armband', ['27']],
    ]);
  });

  it('looks only inside the named classes, for owned dogs and favorited armbands alike', async () => {
    db.answers.push(
      { data: [], error: null },
      { data: [{ class_id: 'c9' }, { class_id: null }], error: null }
    );
    const ids = await fetchWatchedClassIds(['s1'], watch(['d1'], { s1: ['27'] }), ['c9', 'c8']);
    expect(ids).toEqual(['c9']);
    expect(db.calls[0].filters).toContainEqual(['in', 'class_id', ['c9', 'c8']]);
    expect(db.calls[1].filters).toEqual([
      ['eq', 'show_id', 's1'],
      ['in', 'armband', ['27']],
      ['in', 'class_id', ['c9', 'c8']],
    ]);
  });

  it('reads nothing for a user who watches nothing', async () => {
    expect(await fetchNotificationSnapshot(['s1'], watch([]))).toMatchObject({
      entries: [],
      classes: [],
    });
    expect(db.from).not.toHaveBeenCalled();
  });

  it('reads class rows and entries only for the watched classes, never the whole show', async () => {
    db.answers.push(
      { data: [{ class_id: 'c1' }], error: null },
      { data: [{ id: 'c1' }], error: null },
      { data: [{ id: 'e1', class_id: 'c1' }], error: null }
    );
    const snapshot = await fetchNotificationSnapshot(['s1'], watch(['d1']));
    expect(snapshot).toMatchObject({
      classes: [{ id: 'c1' }],
      entries: [{ id: 'e1', class_id: 'c1' }],
    });
    expect(db.calls[1].filters).toEqual([['in', 'id', ['c1']]]);
    expect(db.calls[2].filters).toEqual([['in', 'class_id', ['c1']]]);
  });

  it('throws a read error so the monitor keeps its last snapshot', async () => {
    db.answers.push({ data: null, error: new Error('boom') });
    await expect(fetchWatchedClassIds(['s1'], watch(['d1']))).rejects.toThrow('boom');
  });
});
