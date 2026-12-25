/**
 * MYK9-3579: "Mark not printed", then a reload before the reply. The server holds
 * this device's own void, spelled `+00:00` with its own `updated_at`, while the
 * queued UPDATE is still on the phone. That must not ask the secretary to choose
 * between two changes, nor send the void again: a voided record is immutable.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  configureConflictSurfacing,
  databaseManager,
  MutationManager,
  REPLICATION_STORES,
  refetchDirtyRowsById,
  type RowRefetchAdapter,
} from '@myk9/replication';
import {
  ReplicatedPaperworkPrintsTable,
  rowToPaperworkPrint,
} from './ReplicatedPaperworkPrintsTable';

vi.mock('@myk9/core', () => ({
  logger: { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const ID = 'print-1';
const AUTH = 'own-void-user';
const VOIDED_AT = '2026-12-25T04:54:30.120Z';

const stored = {
  id: ID,
  show_id: 'show-1',
  trial_id: 'trial-1',
  class_id: 'class-1',
  scope_kind: 'class' as const,
  report_id: 'scoresheet',
  coverage: {},
  fingerprint: 'f1',
  printed_by: AUTH,
  printed_by_name: 'Jordan',
  printed_at: '2026-12-25T04:54:10.000+00:00',
  voided_at: null as string | null,
  voided_by: null as string | null,
  void_reason: null as string | null,
  version: 1,
  created_at: '2026-12-25T04:54:10.000+00:00',
  updated_at: '2026-12-25T04:54:10.000+00:00',
};

/** The server row once a void has landed. */
const voided = (by: string) => ({
  ...stored,
  voided_at: '2026-12-25T04:54:30.12+00:00',
  voided_by: by,
  void_reason: 'Not printed',
  version: 2,
  updated_at: '2026-12-25T04:54:30.400001+00:00',
});

describe('ReplicatedPaperworkPrintsTable own void landed before the reply (MYK9-3579)', () => {
  let table: ReplicatedPaperworkPrintsTable;
  let manager: MutationManager;
  let conflicts: unknown[];
  let serverHasVoid: boolean;
  let updates: number;

  beforeEach(async () => {
    await databaseManager.reset();
    const db = await databaseManager.getDatabase('test');
    await db.clear(REPLICATION_STORES.PENDING_MUTATIONS);
    await db.clear(REPLICATION_STORES.FAILED_MUTATIONS);
    configureConflictSurfacing(true);
    conflicts = [];
    vi.stubGlobal('window', {
      dispatchEvent: (event: Event) => {
        if (event.type === 'replication:conflict') conflicts.push((event as CustomEvent).detail);
        return true;
      },
    });
    // Offline until a test says the server holds the void at version 2.
    serverHasVoid = false;
    updates = 0;
    const supabase = {
      from: () => ({
        update: () => {
          const builder = {
            eq: () => builder,
            select: async () => {
              if (!serverHasVoid) throw new TypeError('Failed to fetch');
              // The queued write still carries version 1, so it matches no row.
              updates++;
              return { data: [], error: null };
            },
          };
          return builder;
        },
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: { version: 2 }, error: null }) }),
        }),
      }),
    } as unknown as SupabaseClient;
    manager = new MutationManager(supabase, {
      retryBackoffBase: 60_000,
      getCurrentUserId: async () => AUTH,
      getCurrentUploadContext: async () => ({ authUserId: AUTH, supabaseClient: supabase }),
    });
    table = new ReplicatedPaperworkPrintsTable();
    await table.clearCache();
    table.setMutationManager(manager);
    await table.set(ID, rowToPaperworkPrint(stored), false, undefined, 1);
    await table.voidPrint({
      id: ID,
      voidedBy: AUTH,
      reason: 'Not printed',
      voidedAt: VOIDED_AT,
    });
  });

  afterEach(async () => {
    manager.destroy();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await databaseManager.reset();
  });

  const adapterServing = (row: ReturnType<typeof voided>) => {
    const target = table as unknown as {
      getRowRefetchAdapter: () => RowRefetchAdapter<never, { id: string }>;
    };
    const adapter = target.getRowRefetchAdapter();
    adapter.fetchRowsById = async () => [row] as never;
    return { target, adapter };
  };

  const pull = (row: ReturnType<typeof voided>) =>
    refetchDirtyRowsById(table, adapterServing(row).adapter as never, [ID], {
      conflictSurfacingEnabled: true,
    });

  it('settles quietly: no prompt, nothing left to send, the row clean', async () => {
    await pull(voided(AUTH));

    expect(conflicts).toEqual([]);
    expect(await manager.getPendingMutationsForRow('paperwork_prints', ID)).toEqual([]);
    const row = await table.getReplicatedRow(ID);
    expect(row?.isDirty).toBe(false);
    expect(row?.data.voidedBy).toBe(AUTH);
  });

  it('settles the same way when the queued write is sent again before any download', async () => {
    const { target, adapter } = adapterServing(voided(AUTH));
    vi.spyOn(target, 'getRowRefetchAdapter').mockReturnValue(adapter);
    table.setMutationManager(manager);
    serverHasVoid = true;

    await manager.sendRowNow('paperwork_prints', ID);

    await vi.waitFor(async () => {
      expect((await table.getReplicatedRow(ID))?.isDirty).toBe(false);
    });
    expect(updates).toBe(1);
    expect(conflicts).toEqual([]);
    expect(await manager.getPendingMutationsForRow('paperwork_prints', ID)).toEqual([]);
    expect(await manager.getFailedMutations()).toEqual([]);
  });

  it("still asks when someone else's void is what landed", async () => {
    await pull(voided('another-secretary'));

    expect(conflicts).toHaveLength(1);
    expect(await manager.getPendingMutationsForRow('paperwork_prints', ID)).toHaveLength(1);
  });
});
