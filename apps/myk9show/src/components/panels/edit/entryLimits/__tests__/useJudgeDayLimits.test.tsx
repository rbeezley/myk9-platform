import type { ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { classAvailabilityQueryKey } from '@/hooks/useClassAvailability';
import { createTestQueryClient } from '@/test/utils/testUtils';

const h = vi.hoisted(() => ({
  update: vi.fn(),
  rpc: vi.fn(),
  syncTable: vi.fn(),
  overrides: [] as unknown[],
  readDefault: vi.fn(),
}));

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    rpc: h.rpc,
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
    staleTime: 5 * 60_000,
    queryFn: h.readDefault,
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
  useOptionalReplicationSyncActions: () => ({ syncTable: h.syncTable }),
}));

import { useJudgeDayLimits } from '../useJudgeDayLimits';

const setup = () => {
  const client = createTestQueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const view = renderHook(() => useJudgeDayLimits('s1'), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return { ...view, invalidate };
};

describe('useJudgeDayLimits (MYK9-3700)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.rpc.mockResolvedValue({ data: 2, error: null });
    h.syncTable.mockResolvedValue(undefined);
    h.readDefault.mockResolvedValue({ config: { defaultJudgeDayCapacity: 125 } });
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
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

  it("reads the show's number afresh, and shows none when that read fails", async () => {
    const client = createTestQueryClient();
    client.setQueryData(['waitlist-settings-test'], { config: { defaultJudgeDayCapacity: 90 } });
    h.readDefault.mockRejectedValue(new Error('down'));
    const { result } = renderHook(() => useJudgeDayLimits('s1'), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });

    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.defaultLimit).toBeNull();
    expect(result.current.rows).toBeNull();
  });

  const DAY = { judgeId: 'j1', date: '2027-03-06' };
  const payload = (capacity: number | null) => ({
    p_show_id: 's1',
    p_judge_id: 'j1',
    p_date: '2027-03-06',
    p_capacity: capacity,
  });
  const ready = async () => {
    const view = setup();
    await waitFor(() => expect(view.result.current.rows).not.toBeNull());
    return view;
  };

  it("writes the show's number, then each changed judge-day, and re-reads the figures", async () => {
    const { result, invalidate } = await ready();

    await result.current.save({ defaultLimit: 100, days: [{ ...DAY, limit: null }] });

    expect(h.update).toHaveBeenCalledWith({ default_judge_day_capacity: 100 });
    expect(h.rpc).toHaveBeenCalledWith('set_judge_day_capacity', payload(null));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['capacity', 's1'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: classAvailabilityQueryKey('s1') });
    expect(h.syncTable).toHaveBeenCalledWith('judge_assignments');
  });

  it('writes nothing while offline', async () => {
    const { result } = await ready();
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);

    await expect(
      result.current.save({ defaultLimit: 100, days: [{ ...DAY, limit: 50 }] })
    ).rejects.toThrow('offline');
    expect(h.update).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('fails on a refusal and can be run again', async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: 'denied' } });
    const { result } = await ready();
    const changes = { defaultLimit: null, days: [{ ...DAY, limit: 50 }] };

    await expect(result.current.save(changes)).rejects.toThrow('denied');
    await result.current.save(changes);
    expect(h.rpc).toHaveBeenCalledTimes(2);
    expect(h.rpc).toHaveBeenLastCalledWith('set_judge_day_capacity', payload(50));
  });
});
