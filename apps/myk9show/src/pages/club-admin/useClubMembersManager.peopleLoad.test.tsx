import { renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { loadUsers, storeState } = vi.hoisted(() => ({
  loadUsers: vi.fn(),
  storeState: { people: [] as { id: string }[], isLoading: false },
}));

vi.mock('@/store/userStore', () => ({
  useUserStore: () => ({ ...storeState, loadUsers }),
}));
vi.mock('@/services/database/club-memberships', () => ({
  getClubMembers: vi.fn().mockResolvedValue([]),
  countActiveClubMembers: vi.fn().mockReturnValue(0),
  getClubOfficers: vi.fn().mockResolvedValue([]),
  addClubMember: vi.fn(),
  updateClubMember: vi.fn(),
  removeClubMember: vi.fn(),
  addClubOfficer: vi.fn(),
  removeClubOfficer: vi.fn(),
  getClubShowManagers: vi.fn().mockResolvedValue([]),
  setClubShowManagerAccess: vi.fn(),
}));
vi.mock('@/services/database/clubs', () => ({
  countUpcomingClubShows: vi.fn().mockResolvedValue(0),
}));

import { useClubMembersManager } from './useClubMembersManager';

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('useClubMembersManager people directory load (MYK9-3195)', () => {
  beforeEach(() => {
    loadUsers.mockReset();
    storeState.people = [];
    storeState.isLoading = false;
  });

  it('does not restart the people read when the directory is already loaded', () => {
    storeState.people = [{ id: 'p1' }];
    renderHook(() => useClubMembersManager('club-1'), { wrapper });
    expect(loadUsers).not.toHaveBeenCalled();
  });

  it('does not start a second read while one is already running', () => {
    storeState.isLoading = true;
    renderHook(() => useClubMembersManager('club-1'), { wrapper });
    expect(loadUsers).not.toHaveBeenCalled();
  });

  it('loads the directory once when nothing is there yet', () => {
    renderHook(() => useClubMembersManager('club-1'), { wrapper });
    expect(loadUsers).toHaveBeenCalledTimes(1);
  });
});
