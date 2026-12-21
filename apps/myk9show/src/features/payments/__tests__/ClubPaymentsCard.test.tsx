import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { ClubPaymentsCard } from '../ClubPaymentsCard';
import * as accountModule from '../useClubStripeAccount';
import type { ClubStripeAccount } from '../useClubStripeAccount';
import { useClubFinancialReconciliation } from '@/features/financial/useClubFinancialReconciliation';
import { useClubShowPayoutFigures } from '../useClubShowPayoutFigures';
import { payoutFigures, payoutFiguresWith } from '../clubShowPayoutFiguresFixtures';

// MYK9-2542: this suite is the club admin's tab; ClubPaymentsCard.viewers.test.tsx covers the
// site admin who is not this club's admin.
vi.mock('../useCanOpenClubPayments', async importOriginal => ({
  ...(await importOriginal<typeof import('../useCanOpenClubPayments')>()),
  useIsThisClubsAdmin: () => true,
}));

vi.mock('../useClubStripeAccount', async importOriginal => {
  const original = await importOriginal<typeof accountModule>();
  return {
    ...original,
    useClubStripeAccount: vi.fn(),
    startConnectOnboarding: vi.fn(),
  };
});

// The reconciliation card (MYK9-54 task 3.1) makes its own React Query calls
// through the shared financial service and the payout-figures RPC. This suite is
// about the bank-account connect/status flow, so both hooks are stubbed to an
// empty, settled result — the card's own behavior is covered by
// ClubFinancialReconciliationCard.test.tsx.
vi.mock('@/features/financial/useClubFinancialReconciliation', () => ({
  useClubFinancialReconciliation: vi.fn(() => ({
    rows: [],
    isLoading: false,
    isError: false,
    isSuccess: true,
    refetch: vi.fn(),
  })),
}));

// MYK9-1984: the bank's name and last four come from Stripe; ClubBankDetails.test.tsx covers
// them. Here the read stays settled and empty so no test reaches the edge function.
vi.mock('../clubBank', async importOriginal => ({
  ...(await importOriginal<typeof import('../clubBank')>()),
  useClubBankDetails: () => ({
    data: { destination: null, sign_in_email: null },
    isLoading: false,
    isError: false,
    isSuccess: true,
    refetch: vi.fn(),
  }),
}));

vi.mock('../useClubShowPayoutFigures', () => ({
  useClubShowPayoutFigures: vi.fn(),
}));

const mockedUseAccount = vi.mocked(accountModule.useClubStripeAccount);
const mockedStartOnboarding = vi.mocked(accountModule.startConnectOnboarding);
const mockedReconciliation = vi.mocked(useClubFinancialReconciliation);
const mockedFigures = vi.mocked(useClubShowPayoutFigures);

function mockFigureRows(rows: ReturnType<typeof payoutFigures>[]) {
  mockedFigures.mockReturnValue({
    data: rows,
    isLoading: false,
    isError: false,
    isSuccess: true,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useClubShowPayoutFigures>);
}

/** One show still owed $50.00 whose payout is in `status`, as the figures RPC returns it. */
function showRow(status: string | null, failureReason: string | null = null) {
  mockFigureRows([
    status ? payoutFiguresWith(status, { payout_failure_reason: failureReason }) : payoutFigures(),
  ]);
}

function mockAccountState(data: ClubStripeAccount | null, overrides: Record<string, unknown> = {}) {
  const base = { data, isLoading: false, isError: false, refetch: vi.fn(), ...overrides };
  mockedUseAccount.mockReturnValue({
    // `isSuccess` is what the card reads to mean "we have a real answer", so the
    // fixture has to carry it or every settled-state test silently exercises the
    // unknown branch. Derived by default so overriding isLoading/isError stays
    // coherent, and still overridable alone for the never-asked (disabled) case.
    isSuccess: !base.isLoading && !base.isError,
    ...base,
  } as unknown as ReturnType<typeof accountModule.useClubStripeAccount>);
}

const connectedAccount = (flags: Partial<ClubStripeAccount>): ClubStripeAccount => ({
  id: 'csa-1',
  club_id: 'club-1',
  stripe_account_id: 'acct_test',
  onboarding_complete: false,
  payouts_enabled: false,
  ...flags,
});

beforeEach(() => {
  vi.clearAllMocks();
  // A row set by one test must not reach the next (CI shuffles).
  mockedReconciliation.mockReturnValue({
    rows: [],
    isLoading: false,
    isError: false,
    isSuccess: true,
    refetch: vi.fn(),
  });
  mockFigureRows([]);
  Object.defineProperty(window, 'location', {
    value: { ...window.location, assign: vi.fn(), search: '' },
    writable: true,
  });
});

describe('ClubPaymentsCard', () => {
  it('not connected: shows the connect button, NOT the checklist, NOT a redirect', () => {
    mockAccountState(null);
    render(<ClubPaymentsCard clubId="club-1" />);

    expect(screen.getByRole('button', { name: /connect bank account/i })).toBeInTheDocument();
    expect(screen.queryByText(/before you start/i)).not.toBeInTheDocument();
    expect(mockedStartOnboarding).not.toHaveBeenCalled();
  });

  it('not connected: explains the resting state instead of a bare CTA', () => {
    mockAccountState(null);
    render(<ClubPaymentsCard clubId="club-1" />);

    expect(screen.getByText(/no bank account is connected yet/i)).toBeInTheDocument();
  });

  it('clicking connect reveals the checklist with the SSN reassurance — still no redirect', async () => {
    mockAccountState(null);
    const user = userEvent.setup();
    render(<ClubPaymentsCard clubId="club-1" />);

    await user.click(screen.getByRole('button', { name: /connect bank account/i }));

    expect(screen.getByText(/before you start/i)).toBeInTheDocument();
    expect(screen.getByText(/federal banking law/i)).toBeInTheDocument();
    expect(screen.getByText(/never sees or stores this information/i)).toBeInTheDocument();
    expect(screen.getByText(/not a personal one/i)).toBeInTheDocument();
    expect(mockedStartOnboarding).not.toHaveBeenCalled();
  });

  it('Not now closes the checklist without starting Stripe onboarding', async () => {
    mockAccountState(null);
    const user = userEvent.setup();
    render(<ClubPaymentsCard clubId="club-1" />);

    await user.click(screen.getByRole('button', { name: /connect bank account/i }));
    const notNow = screen.getByRole('button', { name: 'Not now' });
    notNow.focus();
    await user.keyboard('{Enter}');

    expect(screen.queryByText(/before you start/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /connect bank account/i })).toBeInTheDocument();
    expect(mockedStartOnboarding).not.toHaveBeenCalled();
  });

  it('Continue to Stripe calls the onboard function with the club id, return path and EIN answer', async () => {
    mockAccountState(null);
    mockedStartOnboarding.mockResolvedValue('https://connect.stripe.com/setup/x');
    const user = userEvent.setup();
    render(<ClubPaymentsCard clubId="club-1" />);

    await user.click(screen.getByRole('button', { name: /connect bank account/i }));
    await user.click(screen.getByRole('radio', { name: /yes, the club has an ein/i }));
    await user.click(screen.getByRole('button', { name: /continue to stripe/i }));

    await waitFor(() => {
      expect(mockedStartOnboarding).toHaveBeenCalledWith(
        'club-1',
        '/club-admin/payments/club-1',
        true
      );
    });
    expect(window.location.assign).toHaveBeenCalledWith('https://connect.stripe.com/setup/x');
  });

  it('onboard failure shows an inline error with retry — never a dead button', async () => {
    mockAccountState(null);
    mockedStartOnboarding.mockRejectedValue(new Error('Stripe is unavailable'));
    const user = userEvent.setup();
    render(<ClubPaymentsCard clubId="club-1" />);

    await user.click(screen.getByRole('button', { name: /connect bank account/i }));
    await user.click(screen.getByRole('radio', { name: /no, the club doesn’t have one/i }));
    await user.click(screen.getByRole('button', { name: /continue to stripe/i }));

    expect(await screen.findByText(/stripe is unavailable/i)).toBeInTheDocument();
    expect(window.location.assign).not.toHaveBeenCalled();
    // The checklist's own button is the retry, still enabled.
    expect(screen.getByRole('button', { name: /continue to stripe/i })).toBeEnabled();
  });

  it('a retry sends the EIN answer shown now, after the treasurer changes it', async () => {
    mockAccountState(null);
    mockedStartOnboarding.mockRejectedValue(new Error('Stripe is unavailable'));
    const user = userEvent.setup();
    render(<ClubPaymentsCard clubId="club-1" />);

    await user.click(screen.getByRole('button', { name: /connect bank account/i }));
    await user.click(screen.getByRole('radio', { name: /no, the club doesn’t have one/i }));
    await user.click(screen.getByRole('button', { name: /continue to stripe/i }));
    await screen.findByText(/stripe is unavailable/i);

    await user.click(screen.getByRole('radio', { name: /yes, the club has an ein/i }));
    await user.click(screen.getByRole('button', { name: /continue to stripe/i }));

    await waitFor(() => expect(mockedStartOnboarding).toHaveBeenCalledTimes(2));
    expect(mockedStartOnboarding).toHaveBeenLastCalledWith(
      'club-1',
      '/club-admin/payments/club-1',
      true
    );
  });

  it('fail, Not now, reopen: no old error, no old answer, Continue waits for a new answer', async () => {
    mockAccountState(null);
    mockedStartOnboarding.mockRejectedValue(new Error('Stripe is unavailable'));
    const user = userEvent.setup();
    render(<ClubPaymentsCard clubId="club-1" />);

    await user.click(screen.getByRole('button', { name: /connect bank account/i }));
    await user.click(screen.getByRole('radio', { name: /no, the club doesn’t have one/i }));
    await user.click(screen.getByRole('button', { name: /continue to stripe/i }));
    await screen.findByText(/stripe is unavailable/i);

    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByText(/stripe is unavailable/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /connect bank account/i }));
    expect(screen.getByRole('radio', { name: /no, the club doesn’t have one/i })).not.toBeChecked();
    expect(screen.getByRole('button', { name: /continue to stripe/i })).toBeDisabled();
    expect(mockedStartOnboarding).toHaveBeenCalledTimes(1);
  });

  it('asks about the EIN before Stripe, and Continue waits for an answer (MYK9-1954)', async () => {
    mockAccountState(null);
    const user = userEvent.setup();
    render(<ClubPaymentsCard clubId="club-1" />);

    await user.click(screen.getByRole('button', { name: /connect bank account/i }));

    expect(
      screen.getByText(/does your club have its own tax id number \(ein\)\?/i)
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /continue to stripe/i })).toBeDisabled();
  });

  it('each EIN answer is a full-width tap row at least 44px high, and tapping the words selects it', async () => {
    mockAccountState(null);
    const user = userEvent.setup();
    render(<ClubPaymentsCard clubId="club-1" />);

    await user.click(screen.getByRole('button', { name: /connect bank account/i }));

    for (const name of [/yes, the club has an ein/i, /no, the club doesn’t have one/i]) {
      const row = screen.getByRole('radio', { name }).closest('label');
      expect(row).toHaveClass('min-h-[44px]', 'w-full');
    }
    await user.click(screen.getByText('Yes, the club has an EIN'));
    expect(screen.getByRole('radio', { name: /yes, the club has an ein/i })).toBeChecked();
  });

  it('No EIN: says plainly the account is in the treasurer’s own name, and drops the EIN item', async () => {
    mockAccountState(null);
    const user = userEvent.setup();
    render(<ClubPaymentsCard clubId="club-1" />);

    await user.click(screen.getByRole('button', { name: /connect bank account/i }));
    await user.click(screen.getByRole('radio', { name: /no, the club doesn’t have one/i }));

    expect(screen.getByText(/stripe sets the account up in your own name/i)).toBeInTheDocument();
    expect(screen.getByText(/getting an ein is free/i)).toBeInTheDocument();
    expect(screen.queryByText(/called an EIN/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /continue to stripe/i })).toBeEnabled();
  });

  it('onboarding incomplete: offers resume without the checklist', () => {
    mockAccountState(connectedAccount({ onboarding_complete: false }));
    render(<ClubPaymentsCard clubId="club-1" />);

    expect(screen.getByRole('button', { name: /finish setting up/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /connect bank account/i })).not.toBeInTheDocument();
  });

  it('onboarded but payouts pending: under-review state still offers a resume path', () => {
    // 2026-06-10 walkthrough: Stripe can pause an account with "actions
    // required" AFTER details_submitted (11 past-due items). The old copy
    // ("nothing more for you to do") deadlocked the treasurer — Stripe was
    // waiting on THEM and the card offered no way back into onboarding.
    mockAccountState(connectedAccount({ onboarding_complete: true, payouts_enabled: false }));
    render(<ClubPaymentsCard clubId="club-1" />);

    expect(screen.getByText(/under review by stripe/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /add missing information/i })).toBeInTheDocument();
    expect(screen.queryByText(/nothing\s+more for you to do/i)).not.toBeInTheDocument();
  });

  it('under-review resume button calls the onboard function (same resume link)', async () => {
    mockAccountState(connectedAccount({ onboarding_complete: true, payouts_enabled: false }));
    mockedStartOnboarding.mockResolvedValue('https://connect.stripe.com/setup/resume');
    const user = userEvent.setup();
    render(<ClubPaymentsCard clubId="club-1" />);

    await user.click(screen.getByRole('button', { name: /add missing information/i }));

    await waitFor(() => {
      expect(mockedStartOnboarding).toHaveBeenCalledWith('club-1', '/club-admin/payments/club-1');
    });
    expect(window.location.assign).toHaveBeenCalledWith('https://connect.stripe.com/setup/resume');
  });

  it('closing Stripe and coming back offers Finish setting up again and rereads (MYK9-3283)', async () => {
    const refetch = vi.fn();
    mockAccountState(connectedAccount({ onboarding_complete: false }), { refetch });
    mockedStartOnboarding.mockResolvedValue('https://connect.stripe.com/setup/resume');
    const user = userEvent.setup();
    render(<ClubPaymentsCard clubId="club-1" />);

    await user.click(screen.getByRole('button', { name: /finish setting up/i }));
    expect(await screen.findByRole('button', { name: 'Opening Stripe' })).toBeDisabled();

    // The installed app's X (or Back) restores this page from the back-forward cache.
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));

    expect(await screen.findByRole('button', { name: /finish setting up/i })).toBeEnabled();
    expect(refetch).toHaveBeenCalled();
  });

  it('payouts enabled: shows the green badge and no setup actions', () => {
    mockAccountState(connectedAccount({ onboarding_complete: true, payouts_enabled: true }));
    render(<ClubPaymentsCard clubId="club-1" />);

    expect(screen.getByText(/payouts enabled/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /connect bank account/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /finish setting up/i })).not.toBeInTheDocument();
    // MYK9-1984: the one action once payouts are on.
    expect(screen.getByRole('button', { name: 'Change bank account' })).toBeInTheDocument();
  });

  it('a finished set-up with payouts off still offers Change bank account (MYK9-1984)', () => {
    // Stripe turns payouts off over a failed deposit; changing the bank is the fix.
    mockAccountState(connectedAccount({ onboarding_complete: true, payouts_enabled: false }));
    render(<ClubPaymentsCard clubId="club-1" />);
    expect(screen.getByRole('button', { name: 'Change bank account' })).toBeInTheDocument();
  });

  it('an unfinished set-up offers no Change bank account (MYK9-1984)', () => {
    mockAccountState(connectedAccount({ onboarding_complete: false, payouts_enabled: false }));
    render(<ClubPaymentsCard clubId="club-1" />);
    expect(screen.queryByRole('button', { name: 'Change bank account' })).not.toBeInTheDocument();
  });

  it('query error: shows load failure with retry', () => {
    const refetch = vi.fn();
    mockAccountState(null, { isError: true, refetch });
    render(<ClubPaymentsCard clubId="club-1" />);

    expect(screen.getByText(/couldn't load your bank account status/i)).toBeInTheDocument();
  });

  it('does not add a second checkout/payment action alongside the Stripe onboarding flow (no-duplicate-checkout regression)', () => {
    // MYK9-54 explicitly forbids adding a duplicate checkout/payment action —
    // /exhibitor/payments remains the single canonical checkout surface. The
    // club reconciliation enrichment must only ever show read-only
    // status/copy/link-out affordances.
    mockAccountState(connectedAccount({ onboarding_complete: true, payouts_enabled: true }));
    render(<ClubPaymentsCard clubId="club-1" />);

    expect(screen.queryByRole('button', { name: /pay|checkout|charge/i })).not.toBeInTheDocument();
  });

  it('the box says when entry fees are sent, and never "automatically"', () => {
    mockAccountState(connectedAccount({ onboarding_complete: true, payouts_enabled: true }));
    render(<ClubPaymentsCard clubId="club-1" />);

    expect(
      screen.getByText(
        'Entry fees are sent to your club’s bank account within five business days of each show. Your club’s first payout is released after a short review.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/automatic/i)).not.toBeInTheDocument();
  });

  // MYK9-1959: the club is told before its show that its first payout waits for a review.
  it('a club setting up its bank account is told its first payout is reviewed', () => {
    mockAccountState(null);
    render(<ClubPaymentsCard clubId="club-1" />);

    expect(
      screen.getByText(/Your club’s first payout is released after a short review\./)
    ).toBeInTheDocument();
  });

  it('an account under review never says "automatically" either', () => {
    mockAccountState(connectedAccount({ onboarding_complete: true, payouts_enabled: false }));
    render(<ClubPaymentsCard clubId="club-1" />);

    expect(screen.queryByText(/automatic/i)).not.toBeInTheDocument();
  });

  // Owner decision A, 2026-11-26: the Bank account card owns every bank action, so a show
  // row only points at it.
  it("a show waiting on the bank account points at the Bank account card's one button", () => {
    mockAccountState(null);
    showRow(null);
    render(<ClubPaymentsCard clubId="club-1" />);

    expect(
      screen.getByText("Waiting for your club's bank account. See Bank account above.")
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Connect bank account' })).toHaveLength(1);
  });

  it('a club-account failure points at the Bank account card, with no Fix it on the row', () => {
    mockAccountState(connectedAccount({ onboarding_complete: true, payouts_enabled: true }));
    showRow('failed', 'club_account:account_closed: The bank account is closed');
    render(<ClubPaymentsCard clubId="club-1" />);

    expect(
      screen.getByText('Your bank account needs attention. See Bank account above.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /fix it/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /connect bank account/i })).not.toBeInTheDocument();
    expect(mockedStartOnboarding).not.toHaveBeenCalled();
  });
});
