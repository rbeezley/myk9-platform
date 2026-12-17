import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { useShowStore } from '@/store/showStore';
import { ScopeType, UserRole } from '@/types/auth-types';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { groupEntriesByShowRegistration } from '../showRegistrationProjection';
import { EntryFocusedRegistration } from '../EntryFocusedRegistration';

// MYK9-2791: the form's payment actions follow the server's record-money right
// (public.is_show_operator): a site admin or a club-wide secretary of THIS show's club. A club
// admin, or a secretary of another club, still reads the ledger but is offered no action.
const mocks = vi.hoisted(() => ({
  useAuthContext: vi.fn(),
  useRegistrationPermissions: vi.fn(),
}));

vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: mocks.useAuthContext }));
vi.mock('@/hooks/useRegistrationPermissions', () => ({
  useRegistrationPermissions: mocks.useRegistrationPermissions,
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => false }));
vi.mock('@/features/messages/hooks/useCanSendTargetedShowMessages', () => ({
  useCanSendTargetedShowMessages: () => true,
}));

const SHOW_CLUB = 'club-a';

function scope(roleId: UserRole, scopeId: string) {
  return {
    userId: 'u1',
    roleId,
    scopeType: ScopeType.CLUB,
    scopeId,
    createdAt: new Date(0),
  };
}

function viewer(
  scopes: ReturnType<typeof scope>[],
  roles: { isSecretary?: boolean; isSiteAdmin?: boolean }
) {
  mocks.useAuthContext.mockReturnValue({
    userWithRoles: { scopes },
    personId: 'person-me',
    personIdentityState: 'resolved',
    hasRole: () => false,
  });
  mocks.useRegistrationPermissions.mockReturnValue({
    isSecretary: roles.isSecretary ?? false,
    isSiteAdmin: roles.isSiteAdmin ?? false,
    isClubAdmin: true,
  });
}

function dueForm() {
  const entry: EntryManagementEntry = {
    id: 'entry-1',
    registrationId: 'registration-1',
    entryNumber: '1',
    showId: 'show-1',
    dogId: 'dog-1',
    dogName: 'Poppy',
    ownerName: 'Alice Martin',
    ownerEmail: 'alice@example.com',
    handlerName: 'Alice Martin',
    classes: [
      {
        id: 'ce-1',
        classId: 'c-1',
        name: 'Container Novice A',
        number: '1',
        fee: 25,
        status: 'entered',
      },
    ],
    totalFee: 25,
    paidAmount: 0,
    entryStatus: EntryStatus.ACCEPTED,
    paymentStatus: PaymentStatus.PENDING,
    submittedAt: new Date('2026-07-12T13:42:00Z'),
    lastUpdated: new Date('2026-07-12T13:42:00Z'),
    confirmationNumber: 'MYK9-1001',
  };
  const form = groupEntriesByShowRegistration([entry])[0]!;
  return {
    ...form,
    enrollmentId: 'enrollment-1',
    totalAmount: 2500,
    totalAmountUnit: 'cents' as const,
  };
}

function renderForm() {
  render(
    <EntryFocusedRegistration
      registration={dueForm()}
      onStatusChange={vi.fn()}
      onCheckInStatusChange={vi.fn()}
      onOpenArmbandDialog={vi.fn()}
      onEntryRemoved={vi.fn()}
      onBulkStatusChange={vi.fn()}
      paymentLedger={{ record: vi.fn(), markPaidOnline: vi.fn(), todayInShowZone: '2026-09-17' }}
      showCheckInStatus={false}
    />
  );
}

const hasActions = () => screen.queryByRole('button', { name: 'Change payment' }) !== null;

describe('EntryFocusedRegistration payment actions follow the record-money right (MYK9-2791)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useShowStore.setState({
      shows: [{ id: 'show-1', clubId: SHOW_CLUB }] as never,
    });
  });

  it('a club admin with no secretary grant reads the ledger and has no payment actions', () => {
    viewer([scope(UserRole.CLUB_ADMIN, SHOW_CLUB)], {});
    renderForm();
    expect(hasActions()).toBe(false);
    expect(screen.queryByRole('button', { name: 'Record cash payment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record check payment' })).not.toBeInTheDocument();
    expect(screen.getAllByText('$25 still due').length).toBeGreaterThan(0);
    expect(screen.getByText('Payment')).toBeInTheDocument();
  });

  it('a club admin here who is a secretary elsewhere has no payment actions', () => {
    viewer([scope(UserRole.CLUB_ADMIN, SHOW_CLUB), scope(UserRole.SECRETARY, 'club-b')], {
      isSecretary: true,
    });
    renderForm();
    expect(hasActions()).toBe(false);
    expect(screen.queryByRole('button', { name: 'Record cash payment' })).not.toBeInTheDocument();
    expect(screen.getAllByText('$25 still due').length).toBeGreaterThan(0);
  });

  it("the show's club secretary sees the payment actions", () => {
    viewer([scope(UserRole.SECRETARY, SHOW_CLUB)], { isSecretary: true });
    renderForm();
    expect(hasActions()).toBe(true);
    expect(screen.getByRole('button', { name: 'Record cash payment' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record check payment' })).toBeInTheDocument();
  });

  it('a site admin sees the payment actions', () => {
    viewer([], { isSiteAdmin: true });
    renderForm();
    expect(hasActions()).toBe(true);
    expect(screen.getByRole('button', { name: 'Record cash payment' })).toBeInTheDocument();
  });
});
