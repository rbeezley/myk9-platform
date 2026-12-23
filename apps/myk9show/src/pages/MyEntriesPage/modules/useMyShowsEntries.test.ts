import { afterEach, describe, expect, it, vi } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { OFFLINE_CHECK_IN } from './myShowsCopy';

const mocks = vi.hoisted(() => ({
  mutateAsync: vi.fn(async () => 1),
  persist: undefined as undefined | ((input: unknown) => Promise<unknown>),
  confirmedReads: 1,
}));

vi.mock('@/hooks/mutations/useCheckInMutation', () => ({
  useCheckInMutation: () => ({ mutateAsync: mocks.mutateAsync }),
}));
vi.mock('@/hooks/useRefreshOnReturn', () => ({ useRefreshOnReturn: vi.fn() }));
vi.mock('./useMyEntriesData', () => ({
  useMyEntriesData: ({ persistCheckInStatus }: { persistCheckInStatus: typeof mocks.persist }) => {
    mocks.persist = persistCheckInStatus;
    return {
      refreshEntries: vi.fn(),
      source: 'confirmed',
      isError: false,
      confirmedReads: mocks.confirmedReads,
    };
  },
}));

import { useMyShowsEntries } from './useMyShowsEntries';

const input = { entryId: 'e1', classId: 'e1', newStatus: 'checked-in' };

describe('useMyShowsEntries check-in', () => {
  afterEach(() => {
    onlineManager.setOnline(true);
    vi.restoreAllMocks();
    mocks.mutateAsync.mockClear();
  });

  it('refuses a check-in while offline instead of parking it', async () => {
    renderHook(() => useMyShowsEntries());
    onlineManager.setOnline(false);

    await expect(mocks.persist!(input)).rejects.toThrow(OFFLINE_CHECK_IN);
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it('refuses on a cold offline start, before React Query has noticed', async () => {
    renderHook(() => useMyShowsEntries());
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

    await expect(mocks.persist!(input)).rejects.toThrow(OFFLINE_CHECK_IN);
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it('sends it when online', async () => {
    renderHook(() => useMyShowsEntries());

    await mocks.persist!(input);
    expect(mocks.mutateAsync).toHaveBeenCalledWith(input);
  });
});

describe('useMyShowsEntries read freshness (MYK9-3365)', () => {
  it('is not current after a dropped connection until the server answers again', () => {
    mocks.confirmedReads = 1;
    const { result, rerender } = renderHook(() => useMyShowsEntries());
    expect(result.current.isCurrentRead).toBe(true);

    act(() => void window.dispatchEvent(new Event('offline')));
    act(() => void window.dispatchEvent(new Event('online')));
    expect(result.current.isCurrentRead).toBe(false);

    mocks.confirmedReads = 2;
    rerender();
    expect(result.current.isCurrentRead).toBe(true);
  });
});
