import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { queryClient } from '@/lib/queryClient';
import { useStatusChangeRefreshingShowData } from '../useStatusChangeRefreshingShowData';

const mocks = vi.hoisted(() => ({ changeSecretaryEntryStatus: vi.fn() }));
vi.mock('@/services/secretary/entry-workflow', () => ({
  changeSecretaryEntryStatus: mocks.changeSecretaryEntryStatus,
}));

describe('useStatusChangeRefreshingShowData (MYK9-2703)', () => {
  it('marks the show AKC submission data stale after a review decision', async () => {
    mocks.changeSecretaryEntryStatus.mockResolvedValue({ ok: true });
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const { result } = renderHook(() => useStatusChangeRefreshingShowData('show-1'));

    const params = { entryId: 'e1' } as unknown as Parameters<typeof result.current>[0];
    await expect(result.current(params)).resolves.toEqual({ ok: true });

    expect(mocks.changeSecretaryEntryStatus).toHaveBeenCalledWith(params);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['akc-submission-data', 'show-1'] });
  });
});
