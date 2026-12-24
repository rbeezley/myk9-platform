/**
 * MYK9-3457: one refresh of a show's class rows reads the saved entries once, for that show only.
 * Real replicated tables (fake-indexeddb), so the show index itself is what is exercised.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mockSupabase } from '@/test/mocks/supabase';
import { replicatedClassesTable } from '@/services/replication';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';
import { readTrialClassRows } from '../useShowClassRows';

const TRIALS = ['trial-1', 'trial-2', 'trial-3'];

beforeEach(async () => {
  vi.restoreAllMocks();
  mockSupabase.auth.getSession.mockResolvedValue({
    data: { session: { user: { id: 'u-1', is_anonymous: false } } },
    error: null,
  });
  await replicatedClassesTable.clearCache();
  await replicatedEntriesTable.clearCache();
  await replicatedClassesTable.batchSet(
    TRIALS.map(trialId => ({ id: `class-${trialId}`, trialId, startTime: '09:00' })) as never
  );
  await replicatedEntriesTable.batchSet([
    { id: 'e-1', showId: 'show-1', classId: 'class-trial-1' },
    { id: 'e-2', showId: 'show-1', classId: 'class-trial-1' },
    { id: 'e-3', showId: 'show-1', classId: 'class-trial-2' },
    { id: 'e-other', showId: 'show-2', classId: 'class-elsewhere' },
  ] as never);
});

describe('readTrialClassRows entry counts', () => {
  it("reads this show's entries once for every trial and counts them per class", async () => {
    const byShow = vi.spyOn(replicatedEntriesTable, 'getEntriesByShow');
    const everything = vi.spyOn(replicatedEntriesTable, 'getAllOrThrow');

    const rows = await readTrialClassRows('show-1', TRIALS);

    expect(byShow).toHaveBeenCalledTimes(1);
    expect(byShow).toHaveBeenCalledWith('show-1');
    expect(everything).not.toHaveBeenCalled();
    expect(
      Object.fromEntries(rows.map(row => [row.id, (row as { entries: unknown[] }).entries.length]))
    ).toMatchObject({
      'class-trial-1': 2,
      'class-trial-2': 1,
      'class-trial-3': 0,
    });
  });
});
