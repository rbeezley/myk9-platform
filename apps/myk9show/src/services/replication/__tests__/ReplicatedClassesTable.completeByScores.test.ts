// @vitest-environment jsdom
/**
 * MYK9-3796: a judge scores every dog offline and taps "Mark class complete". The queued
 * scores complete the class on the server, so no class write is queued to collide with the
 * statuses the server passes through on reconnect.
 * Runs the real ringside status write, class and entry tables and mutation queue.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MutationManager } from '@myk9/replication';
import type { Database } from '@/types/supabase';

vi.mock('@myk9/core', () => ({ logger: { log: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/services/database/supabaseClient', () => ({ supabase: { from: vi.fn() } }));

import { buildRingsideReplication } from '@/features/at-show/ringsideCapabilities';
import { replicatedClassesTable, rowToClass } from '../ReplicatedClassesTable';
import { replicatedEntriesTable, type ReplicatedEntry } from '../ReplicatedEntriesTable';

type ClassRow = Database['public']['Tables']['classes']['Row'];

describe('"Mark class complete" with the scores still queued (MYK9-3796)', () => {
  let manager: MutationManager;
  let classId: string;
  let entryIds: string[];

  beforeEach(() => {
    classId = `class-${crypto.randomUUID()}`;
    entryIds = [`${classId}-dog-1`, `${classId}-dog-2`];
    const client = {} as unknown as SupabaseClient;
    manager = new MutationManager(client, {
      getCurrentUserId: async () => 'judge-1',
      getCurrentUploadContext: async () => ({ authUserId: 'judge-1', supabaseClient: client }),
    });
    vi.spyOn(manager, 'scheduleUpload').mockImplementation(() => {});
    replicatedClassesTable.setMutationManager(manager);
  });

  afterEach(async () => {
    await manager.clearAllMutations();
    manager.destroy();
    await replicatedClassesTable.delete(classId);
    for (const id of entryIds) await replicatedEntriesTable.delete(id);
    vi.restoreAllMocks();
  });

  async function givenClass(statusSource = 'derived') {
    const row = {
      id: classId,
      trial_id: 'trial-1',
      name: 'Novice A',
      status: 'upcoming',
      status_source: statusSource,
    } as unknown as ClassRow;
    await replicatedClassesTable.set(classId, rowToClass(row), false, undefined, 3);
  }

  /** Two dogs; `scored` of them have a result, and `queued` of those are still to upload. */
  async function givenDogs({ scored, queued }: { scored: number; queued: number }) {
    await replicatedEntriesTable.batchSet(
      entryIds.map(
        (id, index) => ({ id, classId, isScored: index < scored }) as unknown as ReplicatedEntry
      )
    );
    for (const id of entryIds.slice(0, queued)) {
      await manager.queueMutation('entries', 'UPDATE', id, { id }, undefined, 1, {
        name: 'ringside_update_entry',
        fields: { is_scored: true },
      });
    }
  }

  const markComplete = () => buildRingsideReplication().updateClassStatus(classId, 'completed');
  const classWrites = () => manager.getPendingMutationsForRow('classes', classId);
  const classRow = () => replicatedClassesTable.getReplicatedRow(classId);

  it('queues no class write and reads complete on this device', async () => {
    await givenClass();
    await givenDogs({ scored: 2, queued: 2 });

    await markComplete();

    expect(await classWrites()).toHaveLength(0);
    const row = await classRow();
    expect(row?.data.classStatus).toBe('completed');
    expect(row?.isDirty).toBe(false);
    expect(row?.serverVersion).toBe(3);
  });

  it.each([
    ['no score is waiting to trigger the server', 'derived', { scored: 2, queued: 0 }],
    ['a dog has no result', 'derived', { scored: 1, queued: 1 }],
    ['a person set the status', 'manual', { scored: 2, queued: 2 }],
  ])('still sends the completion when %s', async (_why, statusSource, dogs) => {
    await givenClass(statusSource);
    await givenDogs(dogs);

    await markComplete();

    const [write] = await classWrites();
    expect(write?.rpc?.fields).toMatchObject({ status: 'completed' });
  });

  it('still sends it behind an unsent change to the class', async () => {
    await givenClass();
    await givenDogs({ scored: 2, queued: 2 });
    await buildRingsideReplication().updateClassStatus(classId, 'in_progress');

    await markComplete();

    expect((await classWrites()).map(write => write.rpc?.fields?.status)).toEqual([
      'in_progress',
      'completed',
    ]);
  });
});
