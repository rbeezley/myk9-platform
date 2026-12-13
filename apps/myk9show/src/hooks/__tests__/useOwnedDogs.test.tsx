import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useOwnedDogs } from '../useOwnedDogs';

const ownerQuery = vi.hoisted(() => ({
  useDogsByOwnerQuery: vi.fn(),
}));
vi.mock('@/hooks/queries/useDogsDatabase', () => ownerQuery);

beforeEach(() => {
  ownerQuery.useDogsByOwnerQuery.mockReset();
});

describe('useOwnedDogs (MYK9-2975)', () => {
  it('reads only the one owner, never the whole roster', () => {
    ownerQuery.useDogsByOwnerQuery.mockReturnValue({ data: [] });
    renderHook(() => useOwnedDogs('person-1'));
    expect(ownerQuery.useDogsByOwnerQuery).toHaveBeenCalledWith('person-1', true);
  });

  it('stays off until the person is known', () => {
    ownerQuery.useDogsByOwnerQuery.mockReturnValue({ data: undefined });
    const { result } = renderHook(() => useOwnedDogs(undefined));
    expect(ownerQuery.useDogsByOwnerQuery).toHaveBeenCalledWith('', false);
    expect(result.current).toEqual([]);
  });

  it('maps rows to the id and owner the ownership helpers read', () => {
    ownerQuery.useDogsByOwnerQuery.mockReturnValue({
      data: [
        { id: 'dog-1', owner_id: 'person-1', name: 'Acorn' },
        { id: 'dog-2', owner_id: null },
      ],
    });
    const { result } = renderHook(() => useOwnedDogs('person-1'));
    expect(result.current).toEqual([
      { id: 'dog-1', ownerId: 'person-1' },
      { id: 'dog-2', ownerId: null },
    ]);
  });
});
