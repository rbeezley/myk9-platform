/**
 * MYK9-2114: the PATCH that showed only `id` and `updated_at` was a save of a note the row
 * already held (the form had reopened empty, so the same note diffed as changed). The write is
 * narrowed to the columns that differ, so nothing but bookkeeping goes out. That is correct once
 * the form shows the saved note; this pins it so the symptom is understood, not "fixed" twice.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/services/database/supabaseClient', () => ({ supabase: { from: vi.fn() } }));

import { MutationManager } from '@myk9/replication';
import type { SupabaseClient } from '@supabase/supabase-js';
import { replicatedShowsTable } from '@/services/replication';
import { rowToShow } from '@/services/replication/showRowMapping';
import { useShowStore } from '../showStore';
import type { StoreShow } from '@/types/show-types';

describe('re-saving a note the show already holds (MYK9-2114)', () => {
  let manager: MutationManager | undefined;

  afterEach(async () => {
    await manager?.clearAllMutations();
    manager?.destroy();
    const { databaseManager } = await import('@myk9/replication');
    await databaseManager.reset();
  });

  it('sends only id and updated_at', async () => {
    const bodies: Record<string, unknown>[] = [];
    const client = {
      from: vi.fn(() => ({
        update: (payload: Record<string, unknown>) => {
          bodies.push(payload);
          const chain = {
            eq: () => chain,
            select: () => Promise.resolve({ data: [{ id: 's1', version: 4 }], error: null }),
          };
          return chain;
        },
      })),
    } as unknown as SupabaseClient;
    manager = new MutationManager(client, {
      maxRetries: 1,
      retryBackoffBase: 1,
      getCurrentUserId: async () => 'u1',
      getCurrentUploadContext: async () => ({ authUserId: 'u1', supabaseClient: client }),
    });
    replicatedShowsTable.setMutationManager(manager);
    const held = rowToShow({
      id: 's1',
      name: 'Fall',
      organization: 'AKC',
      start_date: '2026-11-07T00:00:00+00:00',
      end_date: '2026-11-08T00:00:00+00:00',
      confirmation_message: 'Park north.',
      version: 3,
    } as unknown as Parameters<typeof rowToShow>[0]);
    await replicatedShowsTable.replaceFromRemote('s1', held, 3);
    useShowStore.setState({
      shows: [held as unknown as StoreShow],
      error: null,
      isLoading: false,
    });

    await useShowStore.getState().updateShow('s1', { confirmationMessage: 'Park north.' });
    await manager.uploadPendingMutations();

    expect(bodies).toHaveLength(1);
    expect(Object.keys(bodies[0] ?? {}).sort()).toEqual(['id', 'updated_at']);
  });
});
