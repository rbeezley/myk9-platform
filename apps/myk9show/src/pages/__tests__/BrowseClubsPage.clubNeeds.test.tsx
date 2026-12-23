import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import type { Club } from '@/types/club-types';
vi.mock('@/features/clubs/approvalGatedWrites', () => ({
  useMayAddClub: () => true,
}));
vi.mock('@/features/clubs/directoryWaitsForApproval', () => ({
  useDirectoryWaitsForApproval: () => false,
}));
vi.mock('@/hooks/useValidatedClubContext', () => ({
  useCurrentValidatedClubContext: () => ({ status: 'not-applicable' }),
}));

import BrowseClubsPage from '../BrowseClubsPage';

const mockRpc = vi.hoisted(() => vi.fn());
let mockRoles: string[] = [];

vi.mock('@/lib/supabase', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/supabase')>();
  return { ...actual, supabase: { ...actual.supabase, rpc: mockRpc } };
});

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: { id: 'u1' },
    userWithRoles: { roles: mockRoles },
    refreshPermissions: vi.fn(),
    hasRole: (role: string) => mockRoles.includes(role),
    hasPermission: () => false,
  }),
}));

const club: Club = {
  id: 'club-1',
  name: 'Golden State Dog Club',
  email: '',
  phone: '',
  website: '',
  description: '',
  address: { street: '', city: 'Sacramento', state: 'CA', zipCode: '', country: 'US' },
  logo: '',
  coverImage: '',
  accentColor: '',
  upcomingShows: [],
  pastShows: [],
};

vi.mock('@/hooks/useBrowseClubsData', () => ({
  useBrowseClubsData: () => ({
    clubs: [club],
    filteredClubs: [club],
    isLoading: false,
    hasError: false,
    isOffline: false,
    handleRetry: vi.fn(),
    filters: { search: '' },
    setFilters: vi.fn(),
    hasActiveFilters: false,
    clearAllFilters: vi.fn(),
    clubShowCounts: new Map<string, number>(),
  }),
}));

vi.mock('@/store/clubStore', () => ({
  useClubStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ addClub: vi.fn(), selectClub: vi.fn(), clubs: [] }),
}));

const readiness = [
  {
    club_id: 'club-1',
    blockers: ['club_not_approved', 'payouts_not_enabled'],
    has_published_or_draft_show: false,
    request_status: null,
  },
];

describe('Clubs list: what each club still needs (MYK9-2514)', () => {
  beforeEach(() => {
    localStorage.clear();
    mockRpc.mockReset();
    mockRpc.mockResolvedValue({ data: readiness, error: null });
  });

  it('shows a site admin the lines, with deep links', async () => {
    mockRoles = ['site_admin'];
    render(<BrowseClubsPage />);

    expect(await screen.findByText('No show yet')).toBeInTheDocument();
    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith('admin_club_readiness');
    expect(screen.getByRole('link', { name: 'Waiting for approval' })).toHaveAttribute(
      'href',
      '/admin/onboarding'
    );
    expect(screen.getByRole('link', { name: 'No bank account' })).toHaveAttribute(
      'href',
      '/clubs/club-1?tab=payments'
    );
  });

  it('leaves the list exactly as it was for every other role, and never makes the call', async () => {
    mockRoles = ['secretary'];
    render(<BrowseClubsPage />);

    expect(await screen.findByText('Golden State Dog Club')).toBeInTheDocument();
    expect(mockRpc).not.toHaveBeenCalled();
    expect(screen.queryByTestId('club-needs')).toBeNull();
    expect(screen.queryByText('No show yet')).toBeNull();
  });

  it('hides the lines quietly when the call fails', async () => {
    mockRoles = ['site_admin'];
    mockRpc.mockResolvedValue({ data: null, error: new Error('offline') });
    render(<BrowseClubsPage />);

    expect(await screen.findByText('Golden State Dog Club')).toBeInTheDocument();
    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    expect(screen.queryByTestId('club-needs')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
