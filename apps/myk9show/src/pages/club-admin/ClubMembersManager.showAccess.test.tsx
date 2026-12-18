import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { createTestQueryClient, render, screen, waitFor } from '@/test/utils/testUtils';
import { queryKeys } from '@/lib/queryClient';
import { ClubMembersManager } from './ClubMembersManager';

const {
  getClubShowManagers,
  setClubShowManagerAccess,
  countUpcomingClubShows,
  notificationSuccess,
  notificationError,
  ensureRecentReauth,
  stepUpPromptPending,
} = vi.hoisted(() => ({
  ensureRecentReauth: vi.fn(),
  stepUpPromptPending: vi.fn(() => false),
  getClubShowManagers: vi.fn(),
  countUpcomingClubShows: vi.fn(),
  setClubShowManagerAccess: vi.fn(),
  notificationSuccess: vi.fn(),
  notificationError: vi.fn(),
}));

vi.mock('@/features/step-up/ensureRecentReauth', () => ({
  ensureRecentReauth,
  useStepUpPromptPending: stepUpPromptPending,
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    getUserRoles: () => ['club_admin'],
    hasRole: (role: string) => role === 'club_admin',
    userWithRoles: {
      scopes: [{ scopeType: 'club', roleId: 'club_admin', scopeId: 'club-1' }],
    },
  }),
}));

vi.mock('@/store/clubStore', () => {
  const state = {
    clubs: [{ id: 'club-1', name: 'Heartland Club' }],
    clubReadiness: 'fresh',
    ensureClubsReady: vi.fn(() => Promise.resolve({ status: 'fresh', clubs: state.clubs })),
  };
  return {
    useClubStore: (selector: (value: typeof state) => unknown) => selector(state),
  };
});

vi.mock('@/store/userStore', () => {
  const people = [
    { id: 'person-outsider', firstName: 'Katherine', lastName: 'Johnson', email: 'kj@example.com' },
  ];
  return { useUserStore: () => ({ people, loadUsers: vi.fn() }) };
});

vi.mock('@/services/database/club-memberships', () => ({
  getClubMembers: vi.fn().mockResolvedValue([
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
  ]),
  countActiveClubMembers: vi.fn(() => 1),
  getClubOfficers: vi.fn().mockResolvedValue([]),
  getClubShowManagers,
  addClubMember: vi.fn(),
  updateClubMember: vi.fn(),
  removeClubMember: vi.fn(),
  addClubOfficer: vi.fn(),
  removeClubOfficer: vi.fn(),
  setClubShowManagerAccess,
  getClubAdmins: vi.fn(() => Promise.resolve([])),
  addClubAdminByEmail: vi.fn(),
  removeClubAdmin: vi.fn(),
}));

vi.mock('@/services/database/clubs', () => ({
  countUpcomingClubShows,
}));

vi.mock('@/lib/notifications', () => ({
  notifications: {
    success: notificationSuccess,
    error: notificationError,
  },
}));

describe('ClubMembersManager show access', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ensureRecentReauth.mockResolvedValue({ confirmed: true, accessToken: 'token' });
    stepUpPromptPending.mockReturnValue(false);
    getClubShowManagers.mockResolvedValue([]);
    countUpcomingClubShows.mockResolvedValue(0);
  });

  it('makes no grant and says so when the password prompt is cancelled (MYK9-3195)', async () => {
    ensureRecentReauth.mockResolvedValue({ confirmed: false });
    const user = userEvent.setup();
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);

    await user.click(await screen.findByRole('button', { name: 'Actions for Ada Lovelace' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Appoint show secretary' }));

    await waitFor(() => {
      expect(notificationError).toHaveBeenCalledWith(
        'Nothing was changed. Confirm your password to change a show secretary.'
      );
    });
    expect(setClubShowManagerAccess).not.toHaveBeenCalled();
  });

  it('keeps the Appoint button idle while the password prompt is open (MYK9-3195)', async () => {
    let answer: (value: { confirmed: boolean; accessToken?: string }) => void = () => {};
    ensureRecentReauth.mockImplementation(
      () => new Promise(resolve => (answer = resolve as typeof answer))
    );
    setClubShowManagerAccess.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);

    await user.click(await screen.findByRole('button', { name: 'Add' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Appoint show secretary' }));
    await user.type(await screen.findByPlaceholderText('Search by name or email...'), 'Johnson');
    await user.click(await screen.findByRole('button', { name: /Johnson/ }));
    await user.click(screen.getByRole('button', { name: 'Appoint' }));

    await waitFor(() => expect(ensureRecentReauth).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Appointing...' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Appoint' })).toBeInTheDocument();
    expect(setClubShowManagerAccess).not.toHaveBeenCalled();

    answer({ confirmed: true, accessToken: 'token' });
    await waitFor(() =>
      expect(setClubShowManagerAccess).toHaveBeenCalledWith({
        clubId: 'club-1',
        personId: 'person-outsider',
        grant: true,
      })
    );
  });

  it('keeps the Appoint button idle when the server refuses and the prompt opens mid-request (MYK9-3195)', async () => {
    // The backstop path: the call is already pending (isPending) while the password prompt loads.
    stepUpPromptPending.mockReturnValue(true);
    setClubShowManagerAccess.mockImplementation(() => new Promise(() => {}));
    const user = userEvent.setup();
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);

    await user.click(await screen.findByRole('button', { name: 'Add' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Appoint show secretary' }));
    await user.type(await screen.findByPlaceholderText('Search by name or email...'), 'Johnson');
    await user.click(await screen.findByRole('button', { name: /Johnson/ }));
    await user.click(screen.getByRole('button', { name: 'Appoint' }));

    await waitFor(() => expect(setClubShowManagerAccess).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Appointing...' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Appoint' })).toBeInTheDocument();
  });

  it('makes no revoke and says so when the password prompt is cancelled (MYK9-3195)', async () => {
    ensureRecentReauth.mockResolvedValue({ confirmed: false });
    getClubShowManagers.mockResolvedValue([
      {
        personId: 'person-1',
        personName: 'Ada Lovelace',
        personEmail: 'ada@example.com',
        isClubMember: true,
        membershipStatus: 'active',
      },
    ]);
    const user = userEvent.setup();
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);

    await user.click(await screen.findByRole('button', { name: 'Actions for Ada Lovelace' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Revoke show secretary' }));
    await user.click(await screen.findByRole('button', { name: 'Revoke show secretary' }));

    await waitFor(() => {
      expect(notificationError).toHaveBeenCalledWith(
        'Nothing was changed. Confirm your password to change a show secretary.'
      );
    });
    expect(setClubShowManagerAccess).not.toHaveBeenCalled();
  });

  it('asks for the password before the grant call starts (MYK9-3195)', async () => {
    const order: string[] = [];
    ensureRecentReauth.mockImplementation(async () => {
      order.push('password');
      return { confirmed: true, accessToken: 'token' };
    });
    setClubShowManagerAccess.mockImplementation(async () => {
      order.push('grant');
    });
    const user = userEvent.setup();
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);

    await user.click(await screen.findByRole('button', { name: 'Actions for Ada Lovelace' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Appoint show secretary' }));

    await waitFor(() => expect(order).toEqual(['password', 'grant']));
  });

  it('uses the club-scoped access service and confirms the grant', async () => {
    setClubShowManagerAccess.mockResolvedValue(undefined);
    const user = userEvent.setup();
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.clubOfficials('club-1'), {
      adminNames: ['Club Admin'],
      secretaryNames: [],
    });
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />, { queryClient });

    await user.click(await screen.findByRole('button', { name: 'Actions for Ada Lovelace' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Appoint show secretary' }));

    await waitFor(() => {
      expect(setClubShowManagerAccess).toHaveBeenCalledWith({
        clubId: 'club-1',
        personId: 'person-1',
        grant: true,
      });
    });
    expect(notificationSuccess).toHaveBeenCalledWith(
      'Show secretary role granted to Ada Lovelace.'
    );
    expect(queryClient.getQueryState(queryKeys.clubOfficials('club-1'))?.isInvalidated).toBe(true);
  });

  it('shows an actionable error when the access change is rejected', async () => {
    setClubShowManagerAccess.mockRejectedValue(new Error('forbidden'));
    const user = userEvent.setup();
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);

    await user.click(await screen.findByRole('button', { name: 'Actions for Ada Lovelace' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Appoint show secretary' }));

    await waitFor(() => {
      expect(notificationError).toHaveBeenCalledWith(
        "We couldn't grant the show secretary role. Check your club access and try again."
      );
    });
  });

  it('revokes through the club-scoped access service and confirms the change', async () => {
    getClubShowManagers.mockResolvedValue([
      {
        personId: 'person-1',
        personName: 'Ada Lovelace',
        personEmail: 'ada@example.com',
        isClubMember: true,
        membershipStatus: 'active',
      },
    ]);
    setClubShowManagerAccess.mockResolvedValue(undefined);
    const user = userEvent.setup();
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.clubOfficials('club-1'), {
      adminNames: ['Club Admin'],
      secretaryNames: ['Ada Lovelace'],
    });
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />, { queryClient });

    await user.click(await screen.findByRole('button', { name: 'Actions for Ada Lovelace' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Revoke show secretary' }));
    expect(setClubShowManagerAccess).not.toHaveBeenCalled();

    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Revoke show secretary from Ada Lovelace?');
    const footer = dialog.querySelector('[class*="flex-col-reverse"]');
    expect(footer?.className).toContain('sm:flex-wrap');
    expect(footer?.className).toContain('sm:space-x-0');
    expect(screen.getByRole('button', { name: 'Keep as show secretary' })).toHaveClass(
      'w-full',
      'sm:w-auto'
    );
    expect(screen.getByRole('button', { name: 'Revoke show secretary' })).toHaveClass(
      'w-full',
      'sm:w-auto'
    );
    await user.click(await screen.findByRole('button', { name: 'Revoke show secretary' }));

    await waitFor(() => {
      expect(setClubShowManagerAccess).toHaveBeenCalledWith({
        clubId: 'club-1',
        personId: 'person-1',
        grant: false,
      });
    });
    expect(notificationSuccess).toHaveBeenCalledWith(
      'Show secretary role revoked from Ada Lovelace.'
    );
    expect(queryClient.getQueryState(queryKeys.clubOfficials('club-1'))?.isInvalidated).toBe(true);
  });

  it('shows an actionable error when revoke is rejected', async () => {
    getClubShowManagers.mockResolvedValue([
      {
        personId: 'person-1',
        personName: 'Ada Lovelace',
        personEmail: 'ada@example.com',
        isClubMember: true,
        membershipStatus: 'active',
      },
    ]);
    setClubShowManagerAccess.mockRejectedValue(new Error('forbidden'));
    const user = userEvent.setup();
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);

    await user.click(await screen.findByRole('button', { name: 'Actions for Ada Lovelace' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Revoke show secretary' }));
    await user.click(await screen.findByRole('button', { name: 'Revoke show secretary' }));

    await waitFor(() => {
      expect(notificationError).toHaveBeenCalledWith(
        "We couldn't revoke the show secretary role. Check your club access and try again."
      );
    });
  });
});

const hired = {
  personId: 'person-hired',
  personName: 'Grace Hopper',
  personEmail: 'grace@example.com',
  isClubMember: false,
  membershipStatus: null,
};

describe('ClubMembersManager show secretaries in the one list', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ensureRecentReauth.mockResolvedValue({ confirmed: true, accessToken: 'token' });
    countUpcomingClubShows.mockResolvedValue(0);
    setClubShowManagerAccess.mockResolvedValue(undefined);
  });

  it('reaches an appointee who has no membership row, in the Show secretaries view', async () => {
    // The wiring assertion: the roster cannot render this person, the merged list must.
    getClubShowManagers.mockResolvedValue([hired]);
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />, {
      initialRoute: '/?view=secretaries',
    });

    expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.getByText('Not a club member')).toBeInTheDocument();
    expect(screen.getByText('Show secretary')).toBeInTheDocument();
    expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument();
  });

  it('labels only the non-member as one', async () => {
    getClubShowManagers.mockResolvedValue([hired]);
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);

    await screen.findByText('Grace Hopper');
    // Ada is a member: one "Not a club member" badge, on the right person, not "everyone external".
    expect(screen.getAllByText('Not a club member')).toHaveLength(1);
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
  });

  it('revokes a non-member appointee from the row menu, only after the confirm', async () => {
    // Before the one list there was no control on the roster that could do this.
    getClubShowManagers.mockResolvedValue([hired]);
    const user = userEvent.setup();
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);

    await user.click(await screen.findByRole('button', { name: 'Actions for Grace Hopper' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Revoke show secretary' }));
    expect(setClubShowManagerAccess).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', { name: 'Revoke show secretary' }));

    await waitFor(() => {
      expect(setClubShowManagerAccess).toHaveBeenCalledWith({
        clubId: 'club-1',
        personId: 'person-hired',
        grant: false,
      });
    });
  });

  it('starts the next Appoint dialog with nothing selected after a successful appoint', async () => {
    getClubShowManagers.mockResolvedValue([]);
    const user = userEvent.setup();
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);

    await user.click(await screen.findByRole('button', { name: 'Add' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Appoint show secretary' }));
    await user.type(screen.getByLabelText('Person'), 'Kath');
    await user.click(await screen.findByText('Johnson, Katherine'));
    await user.click(screen.getByRole('button', { name: /^appoint$/i }));
    await waitFor(() => expect(setClubShowManagerAccess).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByLabelText('Person')).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Appoint show secretary' }));
    expect(await screen.findByRole('button', { name: /^appoint$/i })).toBeDisabled();
  });

  it('Add > Appoint show secretary offers people who are not club members and appoints the pick', async () => {
    getClubShowManagers.mockResolvedValue([]);
    const user = userEvent.setup();
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);

    await user.click(await screen.findByRole('button', { name: 'Add' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Appoint show secretary' }));
    expect(await screen.findByText(/Club membership is not required/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText('Person'), 'Kath');
    await user.click(await screen.findByText('Johnson, Katherine'));
    await user.click(screen.getByRole('button', { name: /^appoint$/i }));

    await waitFor(() => {
      expect(setClubShowManagerAccess).toHaveBeenCalledWith({
        clubId: 'club-1',
        personId: 'person-outsider',
        grant: true,
      });
    });
    expect(notificationSuccess).toHaveBeenCalledWith(
      'Show secretary role granted to Katherine Johnson.'
    );
  });
});

describe('ClubMembersManager show-access confirmations name the person', () => {
  // The toast resolved names from `members`, which cannot contain a non-member
  // appointee — the people this feature exists for. It fell back to "the member",
  // which is anonymous AND the one thing they are not. (Codex, PR #1895.)
  beforeEach(() => {
    vi.clearAllMocks();
    ensureRecentReauth.mockResolvedValue({ confirmed: true, accessToken: 'token' });
    countUpcomingClubShows.mockResolvedValue(0);
    setClubShowManagerAccess.mockResolvedValue(undefined);
  });

  it('names a non-member when revoking from the row menu', async () => {
    getClubShowManagers.mockResolvedValue([hired]);
    const user = userEvent.setup();
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);

    await user.click(await screen.findByRole('button', { name: 'Actions for Grace Hopper' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Revoke show secretary' }));
    expect(setClubShowManagerAccess).not.toHaveBeenCalled();
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(
      'Grace Hopper will no longer be able to create or run'
    );
    await user.click(await screen.findByRole('button', { name: 'Keep as show secretary' }));
    expect(setClubShowManagerAccess).not.toHaveBeenCalled();

    expect(notificationSuccess).not.toHaveBeenCalledWith(expect.stringContaining('the member'));
  });

  it('still names a member revoked from the roster menu', async () => {
    // The roster path must keep working — the fix adds a source, it does not replace one.
    getClubShowManagers.mockResolvedValue([
      {
        personId: 'person-1',
        personName: 'Ada Lovelace',
        personEmail: 'ada@example.com',
        isClubMember: true,
        membershipStatus: 'active',
      },
    ]);
    const user = userEvent.setup();
    render(<ClubMembersManager clubId="club-1" clubName="Heartland Club" />);

    await user.click(await screen.findByRole('button', { name: 'Actions for Ada Lovelace' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Revoke show secretary' }));
    await user.click(await screen.findByRole('button', { name: 'Revoke show secretary' }));

    await waitFor(() => {
      expect(notificationSuccess).toHaveBeenCalledWith(
        'Show secretary role revoked from Ada Lovelace.'
      );
    });
  });
});
