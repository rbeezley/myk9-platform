/**
 * MYK9-2542 (owner decision 2026-11-28, "No, status only"): who sees the club's bank set-up.
 * A club admin, with or without site admin, gets today's card with its set-up buttons. A site
 * admin who is not this club's admin reads where the club stands in the third person, with no
 * set-up button; stripe-connect-onboard refuses that viewer too. The derivation runs for real
 * from the cached role scopes; only the auth context is stubbed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { ClubPaymentsCard } from '../ClubPaymentsCard';
import * as accountModule from '../useClubStripeAccount';
import type { ClubStripeAccount } from '../useClubStripeAccount';
import { ScopeType, UserRole } from '@/types/auth-types';
import type { RoleScope } from '@/types/auth-types';
import { useClubShowPayoutFigures } from '../useClubShowPayoutFigures';
import { payoutFigures, payoutFiguresWith } from '../clubShowPayoutFiguresFixtures';

const auth = vi.hoisted(() => ({
  userWithRoles: null as null | { roles: string[]; scopes: RoleScope[] },
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ userWithRoles: auth.userWithRoles }),
}));

vi.mock('../useClubStripeAccount', async importOriginal => ({
  ...(await importOriginal<typeof accountModule>()),
  useClubStripeAccount: vi.fn(),
  startConnectOnboarding: vi.fn(),
}));

// The real money card renders (decision 4, MYK9-2539: the site admin still reads the club's
// money); only its two server reads are stubbed, with one show waiting on the bank account.
vi.mock('@/features/financial/useClubFinancialReconciliation', () => ({
  useClubFinancialReconciliation: vi.fn(() => ({
    rows: [],
    isLoading: false,
    isError: false,
    isSuccess: true,
    refetch: vi.fn(),
  })),
}));

vi.mock('../useClubShowPayoutFigures', () => ({
  useClubShowPayoutFigures: vi.fn(),
}));

const mockedUseAccount = vi.mocked(accountModule.useClubStripeAccount);
const mockedFigures = vi.mocked(useClubShowPayoutFigures);

function mockFigures(rows: ReturnType<typeof payoutFigures>[]) {
  mockedFigures.mockReturnValue({
    data: rows,
    isLoading: false,
    isError: false,
    isSuccess: true,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useClubShowPayoutFigures>);
}

const clubAdminScope: RoleScope = {
  userId: 'u1',
  roleId: UserRole.CLUB_ADMIN,
  scopeType: ScopeType.CLUB,
  scopeId: 'club-1',
  createdAt: new Date('2026-01-01'),
};

const viewers = {
  clubAdmin: { roles: [UserRole.CLUB_ADMIN], scopes: [clubAdminScope] },
  siteAdminOnly: { roles: [UserRole.SITE_ADMIN], scopes: [] },
  // Club admin of a different club: still not this club's admin.
  siteAdminOfOtherClub: {
    roles: [UserRole.SITE_ADMIN, UserRole.CLUB_ADMIN],
    scopes: [{ ...clubAdminScope, scopeId: 'club-2' }],
  },
  both: { roles: [UserRole.SITE_ADMIN, UserRole.CLUB_ADMIN], scopes: [clubAdminScope] },
  // A club_admin grant pinned to one show of this club: is_club_admin(club_id) admits it.
  bothShowPinned: {
    roles: [UserRole.SITE_ADMIN, UserRole.CLUB_ADMIN],
    scopes: [{ ...clubAdminScope, scopeType: ScopeType.SHOW, scopeId: 'show-9', clubId: 'club-1' }],
  },
};

function mockAccount(data: ClubStripeAccount | null, overrides: Record<string, unknown> = {}) {
  const base = { data, isLoading: false, isError: false, refetch: vi.fn(), ...overrides };
  mockedUseAccount.mockReturnValue({
    isSuccess: !base.isLoading && !base.isError,
    ...base,
  } as unknown as ReturnType<typeof accountModule.useClubStripeAccount>);
}

const account = (flags: Partial<ClubStripeAccount>): ClubStripeAccount => ({
  id: 'csa-1',
  club_id: 'club-1',
  stripe_account_id: 'acct_test',
  onboarding_complete: false,
  payouts_enabled: false,
  ...flags,
});

const SET_UP_BUTTON =
  /connect bank account|continue to stripe|finish setting up|add missing information/i;

beforeEach(() => {
  vi.clearAllMocks();
  auth.userWithRoles = null;
  mockFigures([payoutFigures()]);
});

describe('ClubPaymentsCard by viewer', () => {
  it.each([
    ['club admin', viewers.clubAdmin],
    ['site admin who is also this club’s admin', viewers.both],
    ['site admin with a show-pinned club admin grant for this club', viewers.bothShowPinned],
  ])('a %s sees the club admin’s card, buttons included', (_label, viewer) => {
    auth.userWithRoles = viewer;
    mockAccount(account({ onboarding_complete: false }));
    render(<ClubPaymentsCard clubId="club-1" />);

    expect(screen.getByRole('button', { name: 'Finish setting up' })).toBeInTheDocument();
    expect(screen.getByText(/your club’s bank account/i)).toBeInTheDocument();
  });

  it.each([
    [null, 'This club has not connected a bank account yet.'],
    [account({ onboarding_complete: false }), 'This club has not finished bank set-up.'],
    [
      account({ onboarding_complete: true, payouts_enabled: false }),
      'This club has finished bank set-up, and payouts to its bank account are currently off.',
    ],
    [
      account({ onboarding_complete: true, payouts_enabled: true }),
      'This club’s bank account is connected, and payouts are switched on.',
    ],
  ])('a site admin only reads the club’s status with no set-up button (%#)', (row, sentence) => {
    auth.userWithRoles = viewers.siteAdminOnly;
    mockAccount(row);
    const { container } = render(<ClubPaymentsCard clubId="club-1" />);

    expect(screen.getByText(sentence)).toBeInTheDocument();
    expect(
      screen.getByText('Only this club’s admins can set up its bank account.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(container).not.toHaveTextContent(/\byour\b/i);
    // Decision 4 (MYK9-2539): the club's money stays on the tab, about the club.
    expect(screen.getByRole('heading', { name: 'Show reconciliation' })).toBeInTheDocument();
    expect(screen.getByText(/paid to the club\./)).toBeInTheDocument();
  });

  it('a site admin only reads the money card’s show rows about the club', () => {
    auth.userWithRoles = viewers.siteAdminOnly;
    mockAccount(null);
    mockFigures([
      payoutFiguresWith('failed', { payout_failure_reason: 'club_account:no_account: x' }),
    ]);
    const { container } = render(<ClubPaymentsCard clubId="club-1" />);

    expect(
      screen.getByText("The club's bank account needs attention. See Bank account above.")
    ).toBeInTheDocument();
    expect(container).not.toHaveTextContent(/\byour\b/i);
  });

  it('a site admin only reads the money card’s empty state about the club', () => {
    auth.userWithRoles = viewers.siteAdminOnly;
    mockAccount(null);
    mockFigures([]);
    render(<ClubPaymentsCard clubId="club-1" />);

    expect(screen.getByText(/once the club's first show collects entry fees/)).toBeInTheDocument();
  });

  it('a site admin who administers a different club is still status only', () => {
    auth.userWithRoles = viewers.siteAdminOfOtherClub;
    mockAccount(null);
    render(<ClubPaymentsCard clubId="club-1" />);

    expect(screen.getByText('This club has not connected a bank account yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: SET_UP_BUTTON })).not.toBeInTheDocument();
  });

  it('a site admin only sees a third-person load failure with a retry, not a set-up button', () => {
    auth.userWithRoles = viewers.siteAdminOnly;
    mockAccount(null, { isError: true });
    const { container } = render(<ClubPaymentsCard clubId="club-1" />);

    expect(screen.getByText("Couldn't load this club's bank account status.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: SET_UP_BUTTON })).not.toBeInTheDocument();
    expect(container).not.toHaveTextContent(/your club/i);
  });

  it('a site admin only offline with no cached answer sees it unavailable, not "no account"', () => {
    auth.userWithRoles = viewers.siteAdminOnly;
    // A paused query: not loading, not failed, not answered.
    mockAccount(null, { isLoading: false, isError: false, isSuccess: false });
    render(<ClubPaymentsCard clubId="club-1" />);

    expect(screen.getByText("Couldn't load this club's bank account status.")).toBeInTheDocument();
    expect(screen.queryByText(/^This club/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: SET_UP_BUTTON })).not.toBeInTheDocument();
  });

  it('a site admin only waiting on the account sees neither a status claim nor a button', () => {
    auth.userWithRoles = viewers.siteAdminOnly;
    mockAccount(null, { isLoading: true });
    render(<ClubPaymentsCard clubId="club-1" />);

    expect(screen.queryByText(/^This club/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: SET_UP_BUTTON })).not.toBeInTheDocument();
  });
});
