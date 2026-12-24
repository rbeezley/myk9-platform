/**
 * MYK9-2364 (PR B): the header Add menu is the way in for people not yet on the roster. Each item
 * opens the dialog that already existed and calls the same service as before. These tests carry
 * over what ClubAdminsTab.test.tsx asserted for adding an admin by email (the Admins tab is gone).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor, within } from '@/test/utils/testUtils';
import { ClubMembersManager } from './ClubMembersManager';

const m = vi.hoisted(() => ({
  getClubAdmins: vi.fn(),
  getClubShowManagers: vi.fn(),
  addClubAdminByEmail: vi.fn(),
  addClubMember: vi.fn(),
  refreshPermissions: vi.fn(),
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    getUserRoles: () => ['club_admin'],
    hasRole: () => false,
    refreshPermissions: m.refreshPermissions,
    userWithRoles: {
      databaseUserId: 'person-1',
      scopes: [{ scopeType: 'club', roleId: 'club_admin', scopeId: 'club-1' }],
    },
  }),
}));
vi.mock('@/store/userStore', () => {
  const people = [
    { id: 'person-new', firstName: 'Katherine', lastName: 'Johnson', email: 'kj@example.com' },
  ];
  return { useUserStore: () => ({ people, loadUsers: vi.fn() }) };
});
vi.mock('@/lib/notifications', () => ({
  notifications: { success: m.notifySuccess, error: m.notifyError },
}));
vi.mock('@/services/database/clubs', () => ({
  countUpcomingClubShows: vi.fn(() => Promise.resolve(0)),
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
  addClubMember: m.addClubMember,
  updateClubMember: vi.fn(),
  removeClubMember: vi.fn(),
  getClubAdmins: m.getClubAdmins,
  addClubAdminByEmail: m.addClubAdminByEmail,
  removeClubAdmin: vi.fn(),
  getClubShowManagers: m.getClubShowManagers,
  setClubShowManagerAccess: vi.fn(),
  getClubOfficers: vi.fn(() => Promise.resolve([])),
  addClubOfficer: vi.fn(),
  removeClubOfficer: vi.fn(),
}));
vi.mock('@/services/database/club-memberships/committee', () => ({
  getCommittee: vi.fn(() => Promise.resolve([])),
  addCommitteeMember: vi.fn(),
  removeCommitteeMember: vi.fn(),
  moveCommitteeMember: vi.fn(),
}));

function renderList() {
  return render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);
}

async function chooseFromAddMenu(user: ReturnType<typeof userEvent.setup>, item: string) {
  await user.click(await screen.findByRole('button', { name: 'Add' }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
}

async function submitEmail(user: ReturnType<typeof userEvent.setup>, email: string) {
  await chooseFromAddMenu(user, 'Add admin by email');
  await user.type(await screen.findByLabelText('Email'), email);
  await user.click(screen.getByRole('button', { name: 'Add admin' }));
}

async function confirmAdd(user: ReturnType<typeof userEvent.setup>) {
  const dialog = await screen.findByRole('alertdialog');
  await user.click(within(dialog).getByRole('button', { name: 'Add admin' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  m.getClubAdmins.mockResolvedValue([]);
  m.getClubShowManagers.mockResolvedValue([]);
  m.refreshPermissions.mockResolvedValue(undefined);
});

describe('the header Add menu', () => {
  it('offers the four ways to bring in someone not on the roster, and no Add Member button', async () => {
    const user = userEvent.setup();
    renderList();

    await user.click(await screen.findByRole('button', { name: 'Add' }));

    for (const name of [
      'Add member',
      'Add admin by email',
      'Appoint show secretary',
      'Add officer by name',
    ]) {
      expect(await screen.findByRole('menuitem', { name })).toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: 'Add Member' })).not.toBeInTheDocument();
  });

  it('Appoint show secretary is off until the secretary list is known', async () => {
    m.getClubShowManagers.mockRejectedValue(new Error('network'));
    const user = userEvent.setup();
    renderList();

    await screen.findByText('Ada Lovelace');
    await user.click(await screen.findByRole('button', { name: 'Add' }));
    const item = await screen.findByRole('menuitem', { name: /Appoint show secretary/ });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).toHaveTextContent('(list unavailable)');
    // The reason stays in the accessible description (the name is the plain action).
    expect(item).toHaveAccessibleDescription(/list unavailable/);
  });

  it('Add member adds the chosen person with the chosen type', async () => {
    m.addClubMember.mockResolvedValue({});
    const user = userEvent.setup();
    renderList();

    await chooseFromAddMenu(user, 'Add member');
    await user.type(await screen.findByLabelText('Person'), 'Kath');
    await user.click(await screen.findByText('Johnson, Katherine'));
    await user.click(screen.getByRole('button', { name: 'Add Member' }));

    await waitFor(() =>
      expect(m.addClubMember).toHaveBeenCalledWith({
        clubId: 'club-1',
        personId: 'person-new',
        membershipType: 'full',
      })
    );
  });

  it('Add admin by email asks to confirm the address and club before adding anyone', async () => {
    const user = userEvent.setup();
    renderList();

    await submitEmail(user, 'new@example.test');

    expect(
      await screen.findByText('Add new@example.test as an admin of Heartland Club?')
    ).toBeInTheDocument();
    expect(m.addClubAdminByEmail).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(m.addClubAdminByEmail).not.toHaveBeenCalled();
    // Cancelling the confirm returns to the form with the address still in it.
    expect(await screen.findByLabelText('Email')).toHaveValue('new@example.test');
  });

  it('Add admin by email says why it is refused while the club waits (MYK9-3435)', async () => {
    const message = 'You can add other people once myK9Show approves your club.';
    m.addClubAdminByEmail.mockRejectedValue({ code: '42501', message });
    const user = userEvent.setup();
    renderList();

    await submitEmail(user, 'new.admin@example.test');
    await confirmAdd(user);

    await waitFor(() => expect(m.notifyError).toHaveBeenCalledWith(message));
  });

  it('Add admin by email trims the address, says it is done, and refreshes permissions', async () => {
    m.addClubAdminByEmail.mockResolvedValue('added');
    const user = userEvent.setup();
    renderList();

    await submitEmail(user, '  new.admin@example.test ');
    await confirmAdd(user);

    await waitFor(() =>
      expect(m.addClubAdminByEmail).toHaveBeenCalledWith('club-1', 'new.admin@example.test')
    );
    await waitFor(() =>
      expect(m.notifySuccess).toHaveBeenCalledWith(
        'new.admin@example.test is now an admin of this club.'
      )
    );
    expect(m.refreshPermissions).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByLabelText('Email')).not.toBeInTheDocument());
  });

  it('tells the admin to check the address when no account matches, and keeps it in the form', async () => {
    m.addClubAdminByEmail.mockResolvedValue('no_account');
    const user = userEvent.setup();
    renderList();

    await submitEmail(user, 'new@example.test');
    await confirmAdd(user);

    await waitFor(() =>
      expect(m.notifyError).toHaveBeenCalledWith(
        "We couldn't add new@example.test. Check the address, and make sure they have a myK9 account they have signed in to, then try again."
      )
    );
    expect(m.notifySuccess).not.toHaveBeenCalled();
    expect(m.refreshPermissions).not.toHaveBeenCalled();
    expect(await screen.findByLabelText('Email')).toHaveValue('new@example.test');
  });

  it("shows the server's invalid-email message from a PostgREST error object", async () => {
    m.addClubAdminByEmail.mockRejectedValue({
      message: 'Enter a valid email address.',
      code: '22023',
    });
    const user = userEvent.setup();
    renderList();

    await submitEmail(user, 'nope@x');
    await confirmAdd(user);

    await waitFor(() => expect(m.notifyError).toHaveBeenCalledWith('Enter a valid email address.'));
  });

  it('Add admin by email is off while offline', async () => {
    const onLine = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    try {
      const user = userEvent.setup();
      renderList();

      await screen.findByText('Ada Lovelace');
      await user.click(await screen.findByRole('button', { name: 'Add' }));
      const item = await screen.findByRole('menuitem', { name: /Add admin by email/ });
      expect(item).toHaveAttribute('aria-disabled', 'true');
      expect(item).toHaveAccessibleDescription(/offline/);
    } finally {
      onLine.mockRestore();
    }
  });

  it('lists the club admins, including one who is not a member, in the Admins view', async () => {
    m.getClubAdmins.mockResolvedValue([
      { personId: 'person-1', personName: 'Ada Lovelace', personEmail: 'ada@example.com' },
      { personId: 'person-9', personName: 'Nina Outsider', personEmail: 'nina@example.com' },
    ]);
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />, {
      initialRoute: '/?view=admins',
    });

    expect(await screen.findByText('Nina Outsider')).toBeInTheDocument();
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getAllByText('Admin')).toHaveLength(2);
    expect(screen.getByText('Not a club member')).toBeInTheDocument();
    expect(m.getClubAdmins).toHaveBeenCalledWith('club-1');
  });
});
