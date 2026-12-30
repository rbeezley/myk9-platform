// @vitest-environment jsdom
/**
 * MYK9-3796: a judge scores every dog offline and taps "Mark class complete". On
 * reconnect a pull can read the class `in_progress` before the scores have all
 * landed. The completion's own upload decides whether anything needs asking.
 * Runs the real class table, entry table, mutation manager and dirty-row decision
 * against a fake server that replays like `ringside_update_class`.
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
import { replicatedEntriesTable, type ReplicatedEntry } from '../ReplicatedEntriesTable';

type ClassRow = Database['public']['Tables']['classes']['Row'];
type Enriched = ClassRow & { version: number };

const USER = 'judge-1';

function serverRow(overrides: Partial<ClassRow> & { version: number; id: string }): Enriched {
  return {
    trial_id: 'trial-1',
    name: 'Novice A',
    allow_waitlist: false,
    status: 'upcoming',
    status_source: 'derived',
    actual_end_time: null,
    created_at: '2026-10-12T08:00:00Z',
    updated_at: '2026-10-12T08:00:00Z',
    ...overrides,
  } as unknown as Enriched;
}

class ProbeClassesTable extends ReplicatedClassesTable {
  server: Enriched | undefined;
  protected override getRowRefetchAdapter() {
    return {
      ...super.getRowRefetchAdapter(),
      fetchRowsById: async () => (this.server ? [this.server] : []),
    } as unknown as RowRefetchAdapter<never, ReplicatedClass>;
  }
}

describe('an offline "Mark class complete" on reconnect (MYK9-3796)', () => {
  let manager: MutationManager;
  let table: ProbeClassesTable;
  let classId: string;
  let entryId: string;
  let conflicts: Array<{ fields: string[] }>;
  let sent: string[];
  let scoreFails: boolean;
  const onConflict = (event: Event) => conflicts.push((event as CustomEvent).detail);

  beforeEach(async () => {
    classId = `class-${crypto.randomUUID()}`;
    entryId = `${classId}-dog`;
    conflicts = [];
    sent = [];
    scoreFails = false;
    configureConflictSurfacing(true);
    window.addEventListener('replication:conflict', onConflict);

    const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
      sent.push(name);
      if (name === 'ringside_update_entry') {
        return scoreFails
          ? { data: null, error: { message: 'Failed to fetch' }, status: 0 }
          : { data: 2, error: null, status: 200 };
      }
      const server = table.server!;
      const fields = args.p_fields as { status: string };
      if (server.status === fields.status) return { data: server.version, error: null };
      if (args.p_expected_version === server.version) {
        return { data: server.version + 1, error: null };
      }
      return {
        data: null,
        error: { code: '40001', message: 'Version conflict', details: String(server.version) },
        status: 409,
      };
    });
    const client = { rpc } as unknown as SupabaseClient;
    manager = new MutationManager(client, {
      retryBackoffBase: 60_000,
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
    await replicatedEntriesTable.delete(entryId);
  });

  /** A score then "Mark class complete", as the ringside queues them offline. */
  async function scoreAndMarkComplete() {
    await replicatedEntriesTable.batchSet([
      { id: entryId, classId, isScored: true } as unknown as ReplicatedEntry,
    ]);
    await manager.queueMutation(
      'entries',
      'UPDATE',
      entryId,
      { id: entryId },
      undefined,
      1,
      { name: 'ringside_update_entry', fields: {} },
      false
    );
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

  const syncStatus = async () => (await table.getReplicatedRow(classId))?.syncStatus;

  it('asks nothing when a pull lands mid-upload, and the completion goes through', async () => {
    await scoreAndMarkComplete();

    await pull({});
    expect(conflicts).toHaveLength(0);

    table.server = serverRow({ id: classId, version: 5, status: 'completed' });
    await manager.uploadPendingMutations();

    expect(sent).toEqual(['ringside_update_entry', 'ringside_update_class']);
    expect(await manager.getPendingMutationsForRow('classes', classId)).toHaveLength(0);
    expect(conflicts).toHaveLength(0);
  });

  it('asks once the server refuses it: a dog added elsewhere, or a reopen', async () => {
    await scoreAndMarkComplete();
    await pull({ version: 5 });

    await manager.uploadPendingMutations();

    await vi.waitFor(async () => expect(await syncStatus()).toBe('conflict'));
    expect(conflicts.map(c => c.fields)).toEqual([['classStatus']]);
  });

  it('is not sent ahead of a score that has not gone up', async () => {
    await scoreAndMarkComplete();
    table.server = serverRow({ id: classId, version: 4, status: 'in_progress' });
    scoreFails = true;

    await manager.uploadPendingMutations();

    expect(sent).not.toContain('ringside_update_class');
    expect(conflicts).toHaveLength(0);
  });
});
