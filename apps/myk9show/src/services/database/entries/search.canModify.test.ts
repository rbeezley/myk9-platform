import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// MYK9-2688: both canModifyEntry read paths gate on the show's closing moment in the show's
// entry-window zone (first trial's). A 5:00 PM close in Chicago (CDT) is 22:00Z, so 4:59 PM is
// 21:59Z (open) and 5:01 PM is 22:01Z (closed).
const { mockShowsTable, mockTrialsTable, postgrestShow, forcePostgrest } = vi.hoisted(() => ({
  mockShowsTable: { getShowById: vi.fn() },
  mockTrialsTable: { getTrialsByShow: vi.fn() },
  postgrestShow: { current: null as Record<string, unknown> | null },
  forcePostgrest: { current: false },
}));

vi.mock('@/services/replication/ReplicatedShowsTable', () => ({
  replicatedShowsTable: mockShowsTable,
}));
vi.mock('@/services/replication/ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: mockTrialsTable,
}));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({ replicatedEntriesTable: {} }));
vi.mock('@/services/replication/ReplicatedDogsTable', () => ({ replicatedDogsTable: {} }));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({ replicatedClassesTable: {} }));
vi.mock('../_shared/replication-fallback', () => ({
  withReplicationFallback: (
    primary: () => Promise<unknown>,
    fallback: () => Promise<unknown>
  ): Promise<unknown> => (forcePostgrest.current ? fallback() : primary()),
}));
vi.mock('../supabaseClient', async importOriginal => ({
  ...(await importOriginal<typeof import('../supabaseClient')>()),
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          single: () => Promise.resolve({ data: postgrestShow.current, error: null }),
        }),
      }),
    }),
  },
}));

import { canModifyEntry } from './search';

const TRIALS = [
  { id: 'trial-b', date: '2026-08-02', timezone: 'America/Denver' },
  { id: 'trial-a', date: '2026-08-01', timezone: 'America/Chicago' },
];

function useReplicatedShow(entryCloseTime?: string) {
  forcePostgrest.current = false;
  mockShowsTable.getShowById.mockResolvedValue({
    id: 'show-1',
    status: 'published',
    entryCloseDate: '2026-06-30',
    entryCloseTime,
  });
  mockTrialsTable.getTrialsByShow.mockResolvedValue(TRIALS);
}

function usePostgrestShow(entryCloseTime?: string) {
  forcePostgrest.current = true;
  postgrestShow.current = {
    status: 'published',
    entry_close_date: '2026-06-30',
    entry_close_time: entryCloseTime ?? null,
    trials: TRIALS,
  };
}

describe('canModifyEntry closing moment', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  describe.each([
    ['replicated', useReplicatedShow],
    ['PostgREST', usePostgrestShow],
  ])('%s path', (_name, arrange) => {
    it('allows a change at 4:59 PM for a 5:00 PM close', async () => {
      arrange('17:00');
      vi.setSystemTime(new Date('2026-06-30T21:59:00Z'));
      expect(await canModifyEntry('show-1')).toEqual({ canModify: true });
    });

    it('refuses a change at 5:01 PM for a 5:00 PM close', async () => {
      arrange('17:00');
      vi.setSystemTime(new Date('2026-06-30T22:01:00Z'));
      expect(await canModifyEntry('show-1')).toEqual({
        canModify: false,
        reason: 'Entry deadline has passed',
      });
    });

    it('with no stored time, stays open through the close day and closes the next midnight', async () => {
      arrange(undefined);
      vi.setSystemTime(new Date('2026-07-01T04:30:00Z')); // 11:30 PM CDT on the close day
      expect((await canModifyEntry('show-1')).canModify).toBe(true);
      vi.setSystemTime(new Date('2026-07-01T05:01:00Z')); // 12:01 AM CDT the next day
      expect((await canModifyEntry('show-1')).canModify).toBe(false);
    });
  });
});
