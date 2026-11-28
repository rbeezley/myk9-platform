/**
 * MYK9-2364 (PR A), owner decision 2026-11-28: no partial role views. While any role source has
 * not loaded, the View dropdown is off, one line says so, and the list shows everyone.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { ClubMembersManager } from './ClubMembersManager';

const m = vi.hoisted(() => ({
  getClubAdmins: vi.fn(),
  getClubShowManagers: vi.fn(),
  getClubOfficers: vi.fn(),
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    getUserRoles: () => ['club_admin'],
    hasRole: () => false,
    refreshPermissions: vi.fn(),
    userWithRoles: {
      databaseUserId: 'person-1',
      scopes: [{ scopeType: 'club', roleId: 'club_admin', scopeId: 'club-1' }],
    },
  }),
}));

vi.mock('@/store/userStore', () => ({
  useUserStore: () => ({ people: [], loadUsers: vi.fn() }),
}));

vi.mock('@/services/database/clubs', () => ({ countUpcomingClubShows: vi.fn(() => 0) }));

vi.mock('@/services/database/club-memberships', () => ({
  getClubMembers: vi.fn(() =>
    Promise.resolve([
      {
        id: 'member-1',
        clubId: 'club-1',
        personId: 'person-1',
        personName: 'Ada Lovelace',
        personEmail: 'ada@example.com',
        membershipType: 'full',
        membershipStatus: 'active',
        joinedDate: '2026-01-01',
      },
    ])
  ),
  countActiveClubMembers: vi.fn(() => 1),
  getClubAdmins: m.getClubAdmins,
  getClubShowManagers: m.getClubShowManagers,
  getClubOfficers: m.getClubOfficers,
}));

const LINE = "Roles couldn't load right now, so everyone is shown";
const viewSelect = () => screen.getByRole('combobox', { name: 'View: Member views' });

describe('ClubMembersManager role views need every role source', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.getClubAdmins.mockResolvedValue([
      { personId: 'person-1', personName: 'Ada Lovelace', personEmail: 'ada@example.com' },
    ]);
    m.getClubShowManagers.mockResolvedValue([]);
    m.getClubOfficers.mockResolvedValue([]);
  });

  it('a failed role source disables the dropdown, says so once and shows everyone, even on ?view=officers', async () => {
    m.getClubAdmins.mockRejectedValue(new Error('network'));
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />, {
      initialRoute: '/?view=officers',
    });

    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(LINE)).toBeInTheDocument());
    expect(viewSelect()).toBeDisabled();
    expect(viewSelect()).toHaveTextContent(/^All$/);
    expect(screen.queryByText("Can't tell who matches yet")).not.toBeInTheDocument();
    expect(screen.queryByText('Nobody in this view')).not.toBeInTheDocument();
    expect(screen.queryByText(/found so far/)).not.toBeInTheDocument();
  });

  it('a role source still loading disables the dropdown and shows everyone', async () => {
    m.getClubAdmins.mockReturnValue(new Promise(() => {}));
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />, {
      initialRoute: '/?view=admins',
    });

    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    expect(viewSelect()).toBeDisabled();
    expect(screen.getByText(LINE)).toBeInTheDocument();
  });

  it('with every source loaded the dropdown is on and an empty Officers view is the normal empty state', async () => {
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />, {
      initialRoute: '/?view=officers',
    });

    expect(await screen.findByText('Nobody in this view')).toBeInTheDocument();
    expect(viewSelect()).toBeEnabled();
    expect(screen.queryByText(LINE)).not.toBeInTheDocument();
  });

  it('with roles unavailable, search and Status are not offered, and the typed text is kept', async () => {
    m.getClubAdmins.mockRejectedValue(new Error('network'));
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />, {
      initialRoute: '/?status=lapsed&q=zzz',
    });

    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByText(LINE)).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Status' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /Search people/ })).not.toBeInTheDocument();
  });

  it('a kept search applies again once roles load', async () => {
    let resolveAdmins: (admins: unknown[]) => void = () => {};
    m.getClubAdmins.mockReturnValue(
      new Promise(resolve => {
        resolveAdmins = resolve;
      })
    );
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />, {
      initialRoute: '/?q=zzz',
    });

    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /Search people/ })).not.toBeInTheDocument();

    resolveAdmins([]);
    expect(await screen.findByText('No Members Found')).toBeInTheDocument();
    expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument();
    expect(await screen.findByRole('textbox', { name: /Search people/ })).toBeEnabled();
    expect(screen.getByRole('textbox', { name: /Search people/ })).toHaveValue('zzz');
  });
});
