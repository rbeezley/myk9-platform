/**
 * MYK9-2045 / MYK9-2364: officers in the one list. The role line says titles print and grant
 * nothing, the Secretary position reads "Club secretary", a typed-name officer is a row, and the
 * header Add menu's "Add officer by name" is the way to list someone with no account.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@/test/utils/testUtils';
import { ClubMembersManager } from './ClubMembersManager';

const { addClubOfficer, notifyError } = vi.hoisted(() => ({
  addClubOfficer: vi.fn(),
  notifyError: vi.fn(),
}));

vi.mock('@/lib/notifications', () => ({
  notifications: { success: vi.fn(), error: notifyError },
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    getUserRoles: () => ['club_admin'],
    hasRole: () => false,
    userWithRoles: {
      scopes: [{ scopeType: 'club', roleId: 'club_admin', scopeId: 'club-1' }],
    },
  }),
}));

vi.mock('@/store/clubStore', () => {
  const state = {
    clubs: [{ id: 'club-1', name: 'Heartland Club' }],
    clubReadiness: 'fresh',
    ensureClubsReady: vi.fn(() => Promise.resolve({ status: 'fresh', clubs: [] })),
    loadClubs: vi.fn(),
  };
  return {
    useClubStore: (selector: (value: typeof state) => unknown) => selector(state),
  };
});

vi.mock('@/store/userStore', () => ({
  useUserStore: () => ({ people: [], loadUsers: vi.fn() }),
}));

vi.mock('@/services/database/club-memberships', () => ({
  getClubMembers: vi.fn(() => Promise.resolve([])),
  countActiveClubMembers: vi.fn(() => 0),
  getClubOfficers: vi.fn(() =>
    Promise.resolve([
      {
        id: 'o-1',
        clubId: 'club-1',
        personId: null,
        position: 'secretary',
        termStart: null,
        termEnd: null,
        electedDate: null,
        personName: 'Sam Typed',
      },
    ])
  ),
  addClubMember: vi.fn(),
  updateClubMember: vi.fn(),
  removeClubMember: vi.fn(),
  addClubOfficer,
  removeClubOfficer: vi.fn(),
  getClubShowManagers: vi.fn(() => Promise.resolve([])),
  setClubShowManagerAccess: vi.fn(),
  getClubAdmins: vi.fn(() => Promise.resolve([])),
  addClubAdminByEmail: vi.fn(),
  removeClubAdmin: vi.fn(),
}));

vi.mock('@/services/database/club-memberships/committee', () => ({
  getCommittee: vi.fn(() => Promise.resolve([])),
  addCommitteeMember: vi.fn(),
  removeCommitteeMember: vi.fn(),
  moveCommitteeMember: vi.fn(),
}));

vi.mock('@/services/database/clubs', () => ({
  countUpcomingClubShows: vi.fn(() => Promise.resolve(0)),
}));

vi.mock('@/services/rbac/RBACService', () => ({
  rbacService: {
    ensureUserHasRole: vi.fn(),
    revokeRole: vi.fn(),
    clearAllCache: vi.fn(),
    clearUserCache: vi.fn(),
  },
}));

async function openAddOfficerByName(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Add' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Add officer by name' }));
}

describe('ClubMembersManager officers in the one list', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('says officer titles print and change nothing else, and lists a typed officer as a row', async () => {
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);

    expect(await screen.findByText('Sam Typed')).toBeInTheDocument();
    expect(screen.getByText('Club secretary')).toBeInTheDocument();
    expect(
      screen.getByText(/Officer titles print in your premium list and change nothing else/)
    ).toBeInTheDocument();
  });

  it('shows the Event Committee as its own card under the list (MYK9-2064)', async () => {
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);

    const heading = await screen.findByRole('heading', { name: 'Event Committee' });
    expect(screen.getByRole('button', { name: 'Add committee member' })).toBeInTheDocument();
    const list = screen.getByText('Sam Typed');
    expect(list.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Its own card: not inside the card that holds the people list.
    const cardOf = (element: HTMLElement) => element.closest('[class*="rounded-2xl"]');
    expect(cardOf(heading)).not.toBeNull();
    expect(cardOf(heading)).not.toBe(cardOf(list));
  });

  it('Add officer by name saves a typed name with no account and the chosen position', async () => {
    const user = userEvent.setup();
    addClubOfficer.mockResolvedValue({});
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);

    await openAddOfficerByName(user);
    await user.type(screen.getByLabelText('Not on myK9Show? Type their name'), '  Pat Typed ');
    await user.selectOptions(screen.getByLabelText('Position'), 'treasurer');
    await user.click(screen.getByRole('button', { name: 'Assign Officer' }));

    expect(addClubOfficer).toHaveBeenCalledWith({
      clubId: 'club-1',
      displayName: 'Pat Typed',
      position: 'treasurer',
    });
  });

  it('says a duplicate typed name already holds the position, in plain words', async () => {
    const user = userEvent.setup();
    addClubOfficer.mockRejectedValue({ code: '23505', message: 'duplicate key value' });
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);

    await openAddOfficerByName(user);
    await user.type(screen.getByLabelText('Not on myK9Show? Type their name'), 'Sam Typed');
    await user.selectOptions(screen.getByLabelText('Position'), 'secretary');
    await user.click(screen.getByRole('button', { name: 'Assign Officer' }));

    await vi.waitFor(() =>
      expect(notifyError).toHaveBeenCalledWith(
        'That person already holds this position, or we could not save the change.'
      )
    );
  });
});
