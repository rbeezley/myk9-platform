import { afterEach, describe, expect, it, vi } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { OFFLINE_CHECK_IN } from './myShowsCopy';

const mocks = vi.hoisted(() => ({
  mutateAsync: vi.fn(async () => 1),
  persist: undefined as undefined | ((input: unknown) => Promise<unknown>),
}));

vi.mock('@/hooks/mutations/useCheckInMutation', () => ({
  useCheckInMutation: () => ({ mutateAsync: mocks.mutateAsync }),
}));
vi.mock('@/hooks/useRefreshOnReturn', () => ({ useRefreshOnReturn: vi.fn() }));
vi.mock('./useMyEntriesData', () => ({
  useMyEntriesData: ({ persistCheckInStatus }: { persistCheckInStatus: typeof mocks.persist }) => {
    mocks.persist = persistCheckInStatus;
    return { refreshEntries: vi.fn() };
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
