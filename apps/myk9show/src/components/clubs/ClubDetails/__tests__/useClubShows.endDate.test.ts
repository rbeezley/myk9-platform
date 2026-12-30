import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useClubShows } from '../useClubShows';
import type { Club } from '@/types/club-types';

const showState = {
  shows: [
    {
      id: 's1',
      name: 'Weekend Trial',
      clubId: 'club-1',
      startDate: '2099-02-09',
      endDate: '2099-02-10',
      location: 'Topeka, KS',
    },
  ],
};

vi.mock('@/store/showStore', () => ({
  useShowStore: (selector: (s: typeof showState) => unknown) => selector(showState),
}));
vi.mock('@/hooks/useDiscoverableShows', () => ({
  useDiscoverableShows: <T>(shows: T) => shows,
}));
vi.mock('@/hooks/useDirectoryViewer', () => ({
  useDirectoryViewer: () => ({
    isGuest: false,
    isSignedIn: true,
    authLoading: false,
    principalKey: 'user-1',
  }),
}));
vi.mock('@tanstack/react-query', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useQuery: () => ({ refetch: vi.fn() }),
}));

describe('useClubShows (MYK9-3742)', () => {
  it('passes the last day of a multi-day show to the club page cards', () => {
    const { result } = renderHook(() => useClubShows({ id: 'club-1' } as Club));

    expect(result.current.upcoming).toEqual([
      expect.objectContaining({ date: '2099-02-09', endDate: '2099-02-10' }),
    ]);
  });
});
