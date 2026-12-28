import type { ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestQueryClient } from '@/test/utils/testUtils';

const h = vi.hoisted(() => ({
  update: vi.fn(),
  setJudgeDayCapacity: vi.fn(),
  overrides: [] as unknown[],
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: (table: string) =>
      table === 'shows'
        ? {
            update: (row: unknown) => {
              h.update(row);
              return {
                eq: () => ({ select: async () => ({ data: [{ id: 's1' }], error: null }) }),
              };
            },
          }
        : {
            select: () => ({
              eq: () => ({ eq: async () => ({ data: h.overrides, error: null }) }),
            }),
          },
  },
}));
vi.mock('@/components/shows/waitListSettingsQuery', () => ({
  waitListSettingsQueryOptions: () => ({
    queryKey: ['waitlist-settings-test'],
    queryFn: async () => ({ config: { defaultJudgeDayCapacity: 125 } }),
  }),
}));
vi.mock('@/hooks/queries/useJudgeDayCapacity', () => ({
  judgeDayCapacityKey: (showId: string) => ['capacity', showId],
  useJudgeDayCapacity: () => ({
    isKnown: true,
    judgeDays: [
      {
        judgeId: 'j1',
        judgeName: 'Ann',
        showDate: '2027-03-06',
        confirmedCount: 3,
        classIds: ['c1', 'c2'],
      },
    ],
  }),
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => true }));
vi.mock('@/hooks/useOptionalReplicationSyncActions', () => ({
  useOptionalReplicationSyncActions: () => undefined,
}));
vi.mock('@/services/database/judges/judgeDayCapacity', () => ({
  setJudgeDayCapacity: h.setJudgeDayCapacity,
}));

import { useJudgeDayLimits } from '../useJudgeDayLimits';

const setup = () => {
  const client = createTestQueryClient();
  return renderHook(() => useJudgeDayLimits('s1'), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
};

describe('useJudgeDayLimits (MYK9-3700)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.overrides = [
      { person_id: 'j1', class_id: 'c1', day_capacity_override: 50 },
      { person_id: 'j1', class_id: 'c2', day_capacity_override: 60 },
      { person_id: 'j1', class_id: 'other-day', day_capacity_override: 99 },
    ];
  });

  it("reads a judge-day's own limit as the server does: the highest of that day's classes", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.rows?.[0]?.own).toBe(60));
  });

  it("writes the show's number, then each changed judge-day", async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.rows).not.toBeNull());

    await result.current.save({
      defaultLimit: 100,
      days: [{ judgeId: 'j1', date: '2027-03-06', limit: null }],
    });

    expect(h.update).toHaveBeenCalledWith({ default_judge_day_capacity: 100 });
    expect(h.setJudgeDayCapacity).toHaveBeenCalledWith('s1', 'j1', '2027-03-06', null);
  });
});
