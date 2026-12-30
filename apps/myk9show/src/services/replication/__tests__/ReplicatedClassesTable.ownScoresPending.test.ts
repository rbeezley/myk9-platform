// @vitest-environment jsdom
/**
 * MYK9-3796: a judge scores every dog offline and taps "Mark class complete". On
 * reconnect the first score reaches the server, which derives the class
 * `in_progress`; a pull lands there, before the other scores. That is the server
 * not having caught up, not someone else's change, so nothing is asked.
 * Runs the real class and entry tables, mutation manager and dirty-row decision.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  configureConflictSurfacing,
  MutationManager,
  type RowRefetchAdapter,
} from '@myk9/replication';
import type { Database } from '@/types/supabase';

vi.mock('@myk9/core', () => ({ logger: { log: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/services/database/supabaseClient', () => ({ supabase: { from: vi.fn() } }));

import {
  ReplicatedClassesTable,
  rowToClass,
  type ReplicatedClass,
} from '../ReplicatedClassesTable';
import { replicatedEntriesTable } from '../ReplicatedEntriesTable';
import type { ReplicatedEntry } from '../ReplicatedEntriesTable';

type ClassRow = Database['public']['Tables']['classes']['Row'];
type Enriched = ClassRow & { version: number };

const USER = 'judge-1';

class ProbeClassesTable extends ReplicatedClassesTable {
  server: Enriched | undefined;
  protected override getRowRefetchAdapter() {
    const real = super.getRowRefetchAdapter();
    return {
      ...real,
      fetchRowsById: async () => (this.server ? [this.server] : []),
    } as unknown as RowRefetchAdapter<never, ReplicatedClass>;
  }
}

function serverRow(overrides: Partial<ClassRow> & { version: number; id: string }): Enriched {
  return {
    trial_id: 'trial-1',
    name: 'Novice A',
    allow_waitlist: false,
    status: 'upcoming',
    status_source: 'derived',
    scored_count: 0,
    actual_end_time: null,
    created_at: '2026-10-12T08:00:00Z',
    updated_at: '2026-10-12T08:00:00Z',
    ...overrides,
  } as unknown as Enriched;
}

describe("a pull that lands before the judge's own scores (MYK9-3796)", () => {
  let manager: MutationManager;
  let table: ProbeClassesTable;
  let classId: string;
  let entryIds: string[];
  let conflicts: Array<{ fields: string[] }>;
  const onConflict = (event: Event) => conflicts.push((event as CustomEvent).detail);

  beforeEach(async () => {
    classId = `class-${crypto.randomUUID()}`;
    entryIds = [`${classId}-dog-1`, `${classId}-dog-2`];
    conflicts = [];
    configureConflictSurfacing(true);
    window.addEventListener('replication:conflict', onConflict);

    const client = { from: vi.fn(), rpc: vi.fn() } as unknown as SupabaseClient;
    manager = new MutationManager(client, {
      getCurrentUserId: async () => USER,
      getCurrentUploadContext: async () => ({ authUserId: USER, supabaseClient: client }),
    });
    table = new ProbeClassesTable();
    table.setMutationManager(manager);
    await table.set(classId, rowToClass(serverRow({ id: classId, version: 3 })), false, undefined, 3);
  });

  afterEach(async () => {
    window.removeEventListener('replication:conflict', onConflict);
    await manager.clearAllMutations();
    manager.destroy();
    await table.delete(classId);
    for (const id of entryIds) await replicatedEntriesTable.delete(id);
    vi.restoreAllMocks();
  });

  /** Both dogs scored on this phone, then "Mark class complete", as the ringside writes it. */
  async function scoreBothAndMarkComplete() {
    await replicatedEntriesTable.batchSet(
      entryIds.map(id => ({ id, classId, isScored: true }) as unknown as ReplicatedEntry)
    );
    await table.updateClass(classId, {
      classStatus: 'completed',
      ringPhase: null,
      ringPhaseTime: null,
    });
  }

  async function pull(server: Enriched) {
    table.server = server;
    await manager.rowRefetchers.request('classes', classId);
  }

  const syncStatus = async () => (await table.getReplicatedRow(classId))?.syncStatus;

  it('asks nothing while the server has counted only the first score', async () => {
    await scoreBothAndMarkComplete();

    await pull(serverRow({ id: classId, version: 4, status: 'in_progress', scored_count: 1 }));

    expect(conflicts).toHaveLength(0);
    expect(await syncStatus()).not.toBe('conflict');
    expect((await table.getReplicatedRow(classId))?.data.classStatus).toBe('completed');
  });

  it('asks nothing while a score is still queued, whatever the counts say', async () => {
    await scoreBothAndMarkComplete();
    vi.spyOn(manager, 'getPendingMutationsForTable').mockResolvedValue([
      { tableName: 'entries', rowId: entryIds[1] },
    ] as never);

    await pull(serverRow({ id: classId, version: 4, status: 'in_progress', scored_count: 2 }));

    expect(conflicts).toHaveLength(0);
  });

  it('still asks when the server has every score and the class is not complete', async () => {
    await scoreBothAndMarkComplete();

    await pull(serverRow({ id: classId, version: 5, status: 'in_progress', scored_count: 2 }));

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.fields).toEqual(['classStatus']);
  });

  it('still asks when a person reopened the class', async () => {
    await scoreBothAndMarkComplete();

    await pull(
      serverRow({
        id: classId,
        version: 4,
        status: 'in_progress',
        status_source: 'manual',
        scored_count: 1,
      })
    );

    expect(conflicts).toHaveLength(1);
  });
});
