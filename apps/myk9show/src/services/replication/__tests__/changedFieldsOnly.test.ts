/**
 * MYK9-2636: a trial or class edit queues only the columns it changes, narrowed in the
 * replication core (`writeAndQueueUpdate`), with no per-table deny-list.
 *
 * Value-sensitive: the queued payload is exactly what reaches the server. Any extra column is
 * this device's copy, which overwrites whatever another device or a server trigger set meanwhile.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: vi.fn(), rpc: vi.fn() },
}));

import { REPLICATION_STORES } from '@myk9/replication';
import { ReplicatedClassesTable, type ReplicatedClass } from '../ReplicatedClassesTable';
import { ReplicatedTrialsTable, type ReplicatedTrial } from '../ReplicatedTrialsTable';
import { spyOnWriteAndQueue } from '@/test/utils/spyOnWriteAndQueue';

type Resettable = {
  runTransaction: (
    storeName: string,
    mode: IDBTransactionMode,
    callback: (store: { clear?: () => Promise<void> }) => Promise<void>
  ) => Promise<void>;
};

async function clearStores(table: object): Promise<void> {
  for (const storeName of [
    REPLICATION_STORES.REPLICATED_TABLES,
    REPLICATION_STORES.SYNC_METADATA,
  ]) {
    await (table as Resettable).runTransaction(storeName, 'readwrite', async store => {
      await store.clear?.();
    });
  }
}

/** A class row as a device holds it: server-owned values all set, as rowToClass reads them. */
function cachedClass(overrides: Partial<ReplicatedClass> = {}): ReplicatedClass {
  return {
    id: 'class-1',
    trialId: 'trial-1',
    name: 'Container Novice A',
    entryFee: 30,
    classStatus: 'in_progress',
    statusSource: 'derived',
    isScoringFinalized: false,
    reopenedAfterCloseoutAt: null,
    ringPhase: 'walkthrough',
    ringPhaseTime: '2026-12-04T09:00:00Z',
    hideCount: 2,
    areaCount: 1,
    _version: 1,
    _lastModified: new Date(),
    _syncStatus: 'synced',
    ...overrides,
  } as ReplicatedClass;
}

function cachedTrial(overrides: Partial<ReplicatedTrial> = {}): ReplicatedTrial {
  return {
    id: 'trial-1',
    showId: 'show-1',
    name: 'Saturday Trial 1',
    date: '2026-12-12',
    status: 'in_progress',
    actualStartTime: '08:00',
    statusBeforeClose: null,
    autoCompleteStaleClasses: true,
    registryId: 'AKC',
    timezone: 'America/Chicago',
    _version: 1,
    _lastModified: new Date(),
    _syncStatus: 'synced',
    ...overrides,
  } as ReplicatedTrial;
}

const keysOf = (payload: unknown) => Object.keys(payload as Record<string, unknown>).sort();

describe('updateClass sends only changed columns (MYK9-2636)', () => {
  let table: ReplicatedClassesTable;
  let queue: ReturnType<typeof spyOnWriteAndQueue>['queue'];

  beforeEach(async () => {
    table = new ReplicatedClassesTable();
    await clearStores(table);
    queue = spyOnWriteAndQueue(table).queue;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('queues exactly num_areas, id and updated_at for an areaCount edit', async () => {
    await table.set('class-1', cachedClass());

    await table.updateClass('class-1', { areaCount: 3 });

    const [operation, rowId, payload] = queue.mock.calls.at(-1)!;
    expect(operation).toBe('UPDATE');
    expect(rowId).toBe('class-1');
    expect(keysOf(payload)).toEqual(['id', 'num_areas', 'updated_at']);
    expect(payload).toMatchObject({ id: 'class-1', num_areas: 3 });
  });

  it('sends a column the caller named even when its value is unchanged', async () => {
    await table.set('class-1', cachedClass());

    await table.updateClass('class-1', { name: 'Container Novice A', entryFee: 35 });

    expect(keysOf(queue.mock.calls.at(-1)![2])).toEqual(['entry_fee', 'id', 'name', 'updated_at']);
  });

  it('does not send a made-up server-owned column the mapper emits, with no deny-list', async () => {
    const mapper = table as unknown as {
      toSupabaseRow: (cls: ReplicatedClass) => Record<string, unknown>;
    };
    const real = mapper.toSupabaseRow.bind(table);
    vi.spyOn(mapper, 'toSupabaseRow').mockImplementation(cls => ({
      ...real(cls),
      server_stamped_at: (cls as ReplicatedClass & { serverStampedAt?: string }).serverStampedAt,
    }));
    await table.set('class-1', {
      ...cachedClass(),
      serverStampedAt: 'stale-device-copy',
    } as ReplicatedClass);

    await table.updateClass('class-1', { areaCount: 3 });

    const payload = queue.mock.calls.at(-1)![2] as Record<string, unknown>;
    expect(payload).not.toHaveProperty('server_stamped_at');
    expect(keysOf(payload)).toEqual(['id', 'num_areas', 'updated_at']);
  });

  it('still routes a ringside-only write through ringside_update_class', async () => {
    await table.set('class-1', cachedClass({ classStatus: 'upcoming' }));

    await table.updateClass('class-1', { classStatus: 'in_progress', startTime: '09:30' });

    const [, , payload, , rpc] = queue.mock.calls.at(-1)!;
    expect(keysOf(payload)).toEqual(['id', 'start_time', 'status', 'updated_at']);
    expect(rpc).toEqual({
      name: 'ringside_update_class',
      idParam: 'p_class_id',
      fields: { status: 'in_progress', start_time: '09:30' },
    });
  });

  it('keeps status when a judge sets Start Time on a class already upcoming', async () => {
    await table.set('class-1', cachedClass({ classStatus: 'upcoming' }));

    await table.updateClass('class-1', { classStatus: 'upcoming', startTime: '10:15' });

    const [, , payload, , rpc] = queue.mock.calls.at(-1)!;
    expect(keysOf(payload)).toEqual(['id', 'start_time', 'status', 'updated_at']);
    expect(rpc).toEqual({
      name: 'ringside_update_class',
      idParam: 'p_class_id',
      fields: { status: 'upcoming', start_time: '10:15' },
    });
  });

  it('keeps status when a judge picks No Status on a class already upcoming', async () => {
    await table.set('class-1', cachedClass({ classStatus: 'upcoming' }));

    await table.updateClass('class-1', { classStatus: 'upcoming' });

    const [, , payload, , rpc] = queue.mock.calls.at(-1)!;
    expect(keysOf(payload)).toEqual(['id', 'status', 'updated_at']);
    expect(rpc).toEqual({
      name: 'ringside_update_class',
      idParam: 'p_class_id',
      fields: { status: 'upcoming' },
    });
  });

  it('writes the whole merged row locally', async () => {
    await table.set('class-1', cachedClass());

    await table.updateClass('class-1', { areaCount: 3 });

    const stored = await table.get('class-1');
    expect(stored).toMatchObject({
      areaCount: 3,
      name: 'Container Novice A',
      ringPhase: 'walkthrough',
    });
  });
});

describe('updateTrial sends only changed columns (MYK9-2636)', () => {
  let table: ReplicatedTrialsTable;
  let queue: ReturnType<typeof spyOnWriteAndQueue>['queue'];

  beforeEach(async () => {
    table = new ReplicatedTrialsTable();
    await clearStores(table);
    queue = spyOnWriteAndQueue(table).queue;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('queues exactly name, id and updated_at for a rename', async () => {
    await table.set('trial-1', cachedTrial());

    await table.updateTrial('trial-1', { name: 'Saturday Trial A' });

    const [operation, rowId, payload] = queue.mock.calls.at(-1)!;
    expect(operation).toBe('UPDATE');
    expect(rowId).toBe('trial-1');
    expect(keysOf(payload)).toEqual(['id', 'name', 'updated_at']);
    expect(payload).toMatchObject({ id: 'trial-1', name: 'Saturday Trial A' });
  });

  it('keeps the show dependency on the narrowed write', async () => {
    await table.set('trial-1', cachedTrial());

    await table.updateTrial('trial-1', { registryId: 'UKC' }, ['show-mutation-1']);

    const [, , payload, dependsOn] = queue.mock.calls.at(-1)!;
    expect(keysOf(payload)).toEqual(['id', 'registry_id', 'updated_at']);
    expect(dependsOn).toEqual(['show-mutation-1']);
  });

  it('sends a server-owned column when the caller sets it', async () => {
    await table.set('trial-1', cachedTrial());

    await table.updateTrial('trial-1', { status: 'completed', statusBeforeClose: 'in_progress' });

    expect(keysOf(queue.mock.calls.at(-1)![2])).toEqual([
      'id',
      'status',
      'status_before_close',
      'updated_at',
    ]);
  });
});
