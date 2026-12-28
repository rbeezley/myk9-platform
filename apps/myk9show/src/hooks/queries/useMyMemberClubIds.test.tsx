import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { useMyMemberClubIds } from './useMyMemberClubIds';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('useMyMemberClubIds offline (MYK9-3675)', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('answers from the last saved list for that person only', () => {
    localStorage.setItem('myk9.member-clubs.p1', JSON.stringify(['club-1']));
    const mine = renderHook(() => useMyMemberClubIds('p1'), { wrapper });
    expect(mine.result.current).toEqual(['club-1']);
    const other = renderHook(() => useMyMemberClubIds('p2'), { wrapper });
    expect(other.result.current).toEqual([]);
  });
});
