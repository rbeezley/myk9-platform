import { renderHook, waitFor } from '@testing-library/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useMyMemberClubIds } from './useMyMemberClubIds';

const read = vi.hoisted(() => vi.fn());
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ eq: read }) }) }) },
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

const save = () => localStorage.setItem('myk9.member-clubs.p1', JSON.stringify(['club-1']));
const clubsFor = (personId: string) =>
  renderHook(() => useMyMemberClubIds(personId), { wrapper }).result;

describe('useMyMemberClubIds (MYK9-3675, MYK9-3679)', () => {
  afterEach(() => {
    onlineManager.setOnline(true);
    localStorage.clear();
    read.mockReset();
  });

  it('answers offline from the last saved list for that person only', () => {
    onlineManager.setOnline(false);
    save();
    expect(clubsFor('p1').current).toEqual(['club-1']);
    expect(clubsFor('p2').current).toEqual([]);
  });

  it('does not use the saved list while the online read is pending', () => {
    read.mockReturnValue(new Promise(() => {}));
    save();
    expect(clubsFor('p1').current).toEqual([]);
  });

  it('does not use the saved list after the online read fails', async () => {
    read.mockResolvedValue({ data: null, error: new Error('nope') });
    save();
    const result = clubsFor('p1');
    await waitFor(() => expect(read).toHaveBeenCalled());
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(result.current).toEqual([]);
  });

  it('answers from the server once it has read', async () => {
    read.mockResolvedValue({ data: [{ club_id: 'club-2' }], error: null });
    save();
    const result = clubsFor('p1');
    await waitFor(() => expect(result.current).toEqual(['club-2']));
  });
});
