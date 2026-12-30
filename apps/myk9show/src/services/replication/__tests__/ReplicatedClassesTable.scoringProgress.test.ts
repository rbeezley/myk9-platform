// @vitest-environment jsdom
/**
 * MYK9-3796: a judge scores every dog offline and taps "Mark class complete". On
 * reconnect the first score reaches the server, which derives the class
 * `in_progress`; a pull lands there, before the other scores. That is scoring
 * progress, not someone else's change, so nothing is asked.
 * Runs the real class table, mutation manager and dirty-row decision.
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

describe('Mark class complete against server scoring progress (MYK9-3796)', () => {
  let manager: MutationManager;
  let table: ProbeClassesTable;
  let classId: string;
  let conflicts: Array<{ fields: string[] }>;
  const onConflict = (event: Event) => conflicts.push((event as CustomEvent).detail);

  beforeEach(async () => {
    classId = `class-${crypto.randomUUID()}`;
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
    await table.set(
      classId,
      rowToClass(serverRow({ id: classId, version: 3 })),
      false,
      undefined,
      3
    );
  });

  afterEach(async () => {
    window.removeEventListener('replication:conflict', onConflict);
    await manager.clearAllMutations();
    manager.destroy();
    await table.delete(classId);
    vi.restoreAllMocks();
  });

  /** "Mark class complete", as the ringside writes it. */
  async function markComplete() {
    await table.updateClass(classId, {
      classStatus: 'completed',
      ringPhase: null,
      ringPhaseTime: null,
    });
  }

  async function pull(overrides: Partial<ClassRow>) {
    table.server = serverRow({ id: classId, version: 4, status: 'in_progress', ...overrides });
    await manager.rowRefetchers.request('classes', classId);
  }

  it('asks nothing, keeps the completion and rebases the queued write', async () => {
    await markComplete();

    await pull({ scored_count: 1 });

    expect(conflicts).toHaveLength(0);
    const row = await table.getReplicatedRow(classId);
    expect(row?.syncStatus).not.toBe('conflict');
    expect(row?.data.classStatus).toBe('completed');
    const [queued] = await manager.getPendingMutationsForRow('classes', classId);
    expect(queued?.serverVersion).toBe(4);
    expect(queued?.rpc?.fields).toMatchObject({ status: 'completed' });
  });

  it.each([
    ['a person set the status', { status_source: 'manual' }],
    [
      'the class was reopened after completing',
      { reopened_after_closeout_at: '2026-10-12T09:00:00Z' },
    ],
  ])('still asks when %s', async (_why, overrides) => {
    await markComplete();

    await pull(overrides);

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.fields).toEqual(['classStatus']);
  });
});
