import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { queryClient } from '@/lib/queryClient';
import { useStatusChangeRefreshingShowData } from '../useStatusChangeRefreshingShowData';

const mocks = vi.hoisted(() => ({ changeSecretaryEntryStatus: vi.fn() }));
vi.mock('@/services/secretary/entry-workflow', () => ({
  changeSecretaryEntryStatus: mocks.changeSecretaryEntryStatus,
}));

describe('useStatusChangeRefreshingShowData failure (MYK9-2703)', () => {
  it('leaves the cache alone when the decision did not save', async () => {
    mocks.changeSecretaryEntryStatus.mockRejectedValue(new Error('not saved'));
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    invalidate.mockClear();
    const { result } = renderHook(() => useStatusChangeRefreshingShowData('show-1'));

    const params = { entryId: 'e1' } as unknown as Parameters<typeof result.current>[0];
    await expect(result.current(params)).rejects.toThrow('not saved');

    expect(invalidate).not.toHaveBeenCalled();
  });
});
