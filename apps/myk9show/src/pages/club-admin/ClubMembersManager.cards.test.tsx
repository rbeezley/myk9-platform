/**
 * MYK9-2364 (PR B): the cards and notices around the one list. The requests card sits above the
 * list with a count in each heading and the same RPC arguments as before; the secretary warnings
 * the old Show secretaries tab carried show above the list; a role source that failed to load says
 * so with a retry and is never shown as "nobody".
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { ClubMembersManager } from './ClubMembersManager';

const m = vi.hoisted(() => ({
  getClubShowManagers: vi.fn(),
  getClubOfficers: vi.fn(),
  countUpcomingClubShows: vi.fn(),
  listClubRoleRequests: vi.fn(),
  approveClubRoleRequest: vi.fn(),
  denyClubRoleRequest: vi.fn(),
  listClubMembershipRequests: vi.fn(),
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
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
vi.mock('@/lib/notifications', () => ({
  notifications: { success: m.notifySuccess, error: m.notifyError },
}));
vi.mock('@/services/database/clubs', () => ({ countUpcomingClubShows: m.countUpcomingClubShows }));
vi.mock('@/services/database/club-membership-requests', () => ({
  listClubMembershipRequests: m.listClubMembershipRequests,
  approveClubMembershipRequest: vi.fn(),
  denyClubMembershipRequest: vi.fn(),
}));
vi.mock('@/services/database/role-requests', () => ({
  listClubRoleRequests: m.listClubRoleRequests,
  approveClubRoleRequest: m.approveClubRoleRequest,
  denyClubRoleRequest: m.denyClubRoleRequest,
}));
vi.mock('@/services/database/club-memberships/committee', () => ({
  getCommittee: vi.fn(() => Promise.resolve([])),
  addCommitteeMember: vi.fn(),
  removeCommitteeMember: vi.fn(),
  moveCommitteeMember: vi.fn(),
}));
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
  addClubMember: vi.fn(),
  updateClubMember: vi.fn(),
  removeClubMember: vi.fn(),
  getClubAdmins: vi.fn(() => Promise.resolve([])),
  addClubAdminByEmail: vi.fn(),
  removeClubAdmin: vi.fn(),
  getClubShowManagers: m.getClubShowManagers,
  setClubShowManagerAccess: vi.fn(),
  getClubOfficers: m.getClubOfficers,
  addClubOfficer: vi.fn(),
  removeClubOfficer: vi.fn(),
}));

const secretaryRequest = {
  id: 'role-request-1',
  authUserId: 'auth-1',
  personId: 'person-9',
  requestedRole: 'secretary',
  requestedScope: 'club',
  clubId: 'club-1',
  clubName: 'Heartland Club',
  showId: null,
  status: 'pending',
  requesterNote: 'I run entries for this club.',
  reviewerNote: null,
  reviewedBy: null,
  reviewerName: null,
  reviewerEmail: null,
  reviewedAt: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  requesterName: 'Rita Requester',
  requesterEmail: 'rita@example.com',
};

const appointed = {
  personId: 'person-hired',
  personName: 'Grace Hopper',
  personEmail: 'grace@example.com',
  isClubMember: false,
  membershipStatus: null,
};

function renderList() {
  return render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);
}

beforeEach(() => {
  vi.clearAllMocks();
  m.getClubShowManagers.mockResolvedValue([appointed]);
  m.getClubOfficers.mockResolvedValue([]);
  m.countUpcomingClubShows.mockResolvedValue(0);
  m.listClubRoleRequests.mockResolvedValue([]);
  m.listClubMembershipRequests.mockResolvedValue([]);
  m.approveClubRoleRequest.mockResolvedValue(undefined);
  m.denyClubRoleRequest.mockResolvedValue(undefined);
});

describe('requests card above the list', () => {
  it('is absent when nothing is waiting', async () => {
    renderList();

    await screen.findByText('Ada Lovelace');
    expect(screen.queryByText('Show secretary requests')).not.toBeInTheDocument();
    expect(screen.queryByText('Membership requests')).not.toBeInTheDocument();
  });

  it('lists a pending secretary request with a count in its heading, above the people list', async () => {
    m.listClubRoleRequests.mockResolvedValue([secretaryRequest]);
    renderList();

    const heading = await screen.findByText('Show secretary requests');
    expect(heading.parentElement).toHaveTextContent('1');
    expect(screen.getByText('Rita Requester')).toBeInTheDocument();
    expect(screen.getByText(/I run entries for this club/)).toBeInTheDocument();
    const row = await screen.findByText('Ada Lovelace');
    expect(heading.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('approves the exact secretary request id', async () => {
    m.listClubRoleRequests.mockResolvedValue([secretaryRequest]);
    const user = userEvent.setup();
    renderList();

    await screen.findByText('Rita Requester');
    await user.click(screen.getByRole('button', { name: /approve/i }));

    await waitFor(() => expect(m.approveClubRoleRequest).toHaveBeenCalledWith('role-request-1'));
    expect(m.notifySuccess).toHaveBeenCalledWith(
      'Request approved. They can now run this club’s shows.'
    );
  });

  it('denies the exact secretary request id with the typed note', async () => {
    m.listClubRoleRequests.mockResolvedValue([secretaryRequest]);
    const user = userEvent.setup();
    renderList();

    await screen.findByText('Rita Requester');
    await user.click(screen.getByRole('button', { name: /deny/i }));
    await user.type(await screen.findByRole('textbox'), 'Not this season');
    await user.click(screen.getByRole('button', { name: 'Deny request' }));

    await waitFor(() =>
      expect(m.denyClubRoleRequest).toHaveBeenCalledWith('role-request-1', 'Not this season')
    );
  });

  it('says so, with a retry, when the secretary requests could not be loaded', async () => {
    m.listClubRoleRequests.mockRejectedValue(new Error('network'));
    renderList();

    expect(
      await screen.findByText(/We couldn't load pending show-access requests/)
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('still shows the secretary requests when the show secretaries list failed to load', async () => {
    // Two different queries: the requests card must not vanish with the managers fetch.
    m.getClubShowManagers.mockRejectedValue(new Error('network'));
    m.listClubRoleRequests.mockResolvedValue([secretaryRequest]);
    renderList();

    expect(await screen.findByText('Rita Requester')).toBeInTheDocument();
    expect(await screen.findByText(/couldn't load show secretaries just now/)).toBeInTheDocument();
  });
});

describe('notices above the list', () => {
  it('never renders a failed secretary lookup as "nobody has access", and retries it', async () => {
    m.getClubShowManagers.mockRejectedValueOnce(new Error('network'));
    const user = userEvent.setup();
    renderList();

    const notice = await screen.findByText(/couldn't load show secretaries just now/);
    expect(notice).toHaveTextContent('who holds that role is unknown here');
    expect(screen.queryByText(/nobody appointed/)).not.toBeInTheDocument();
    m.getClubShowManagers.mockClear();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(m.getClubShowManagers).toHaveBeenCalledWith('club-1'));
  });

  it('retries a failed officers load from its notice', async () => {
    m.getClubOfficers.mockRejectedValueOnce(new Error('network'));
    const user = userEvent.setup();
    renderList();

    await screen.findByText(/couldn't load officer titles just now/);
    m.getClubOfficers.mockClear();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(m.getClubOfficers).toHaveBeenCalledWith('club-1'));
  });

  it('warns when a club with upcoming shows has nobody appointed', async () => {
    m.getClubShowManagers.mockResolvedValue([]);
    m.countUpcomingClubShows.mockResolvedValue(3);
    renderList();

    expect(await screen.findByText(/3 upcoming shows and nobody appointed/i)).toBeVisible();
  });

  it('keeps the only-secretary warning for the revoke dialog, not the list header', async () => {
    m.countUpcomingClubShows.mockResolvedValue(2);
    renderList();

    await screen.findByText('Grace Hopper');
    expect(screen.queryByText(/only appointed secretary/i)).not.toBeInTheDocument();
  });

  it('stays quiet about the last secretary when no shows are upcoming', async () => {
    renderList();

    await screen.findByText('Grace Hopper');
    expect(screen.queryByText(/only appointed secretary/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/nobody appointed/i)).not.toBeInTheDocument();
  });

  it('stays quiet when two secretaries are appointed', async () => {
    m.getClubShowManagers.mockResolvedValue([
      appointed,
      { ...appointed, personId: 'person-two', personName: 'Alan Turing' },
    ]);
    m.countUpcomingClubShows.mockResolvedValue(2);
    renderList();

    await screen.findByText('Alan Turing');
    expect(screen.queryByText(/only appointed secretary/i)).not.toBeInTheDocument();
  });
});
