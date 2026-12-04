/**
 * MYK9-1031: the class read against the REAL replicated classes table (fake-indexeddb), so a field
 * dropped by a mapper between the replica row and the read shows up here. A hand-built row cannot
 * (LESSONS last-hop-drop): the first version of the results screens read `results_released_at` off
 * rows whose mapper omitted it, so every released class read as "Ready to post".
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { mockSupabase } from '@/test/mocks/supabase';
import { replicatedClassesTable } from '@/services/replication';
import { getClassesByTrialId } from '@/services/database/classes';

beforeEach(async () => {
  mockSupabase.auth.getSession.mockResolvedValue({
    data: { session: { user: { id: 'u-1', is_anonymous: false } } },
    error: null,
  });
  await replicatedClassesTable.clearCache();
  await replicatedClassesTable.batchSet([
    {
      id: 'class-released',
      trialId: 'trial-1',
      element: 'Containers',
      level: 'Novice',
      classStatus: 'Completed',
      startTime: '09:00',
      resultsReleasedAt: '2026-10-10T16:00:00Z',
      results_released_at: '2026-10-10T16:00:00Z',
      resultsVerifiedAt: '2026-10-10T15:00:00Z',
      resultsVerifiedBy: 'u-1',
    },
    {
      id: 'class-open',
      trialId: 'trial-1',
      element: 'Containers',
      level: 'Open',
      classStatus: 'Completed',
      startTime: '10:00',
      resultsReleasedAt: null,
      results_released_at: null,
      resultsVerifiedAt: '2026-10-10T15:00:00Z',
      resultsVerifiedBy: 'u-1',
    },
  ] as never);
});

describe('the class read on the real replicated class rows', () => {
  it('carries the release stamp the replica holds', async () => {
    const { data } = await getClassesByTrialId('trial-1');
    const stamps = Object.fromEntries(
      (data ?? []).map(row => [
        row.id,
        (row as { results_released_at?: unknown }).results_released_at,
      ])
    );
    expect(stamps).toEqual({ 'class-released': '2026-10-10T16:00:00Z', 'class-open': null });
  });

  it('carries the paper check the replica holds (last hop, MYK9-1031)', async () => {
    const { data } = await getClassesByTrialId('trial-1');
    const stamps = Object.fromEntries(
      (data ?? []).map(row => [
        row.id,
        (row as { results_verified_at?: unknown }).results_verified_at,
      ])
    );
    expect(stamps).toEqual({
      'class-released': '2026-10-10T15:00:00Z',
      'class-open': '2026-10-10T15:00:00Z',
    });
  });
});
