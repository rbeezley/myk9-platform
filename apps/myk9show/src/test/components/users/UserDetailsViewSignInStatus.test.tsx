/**
 * MYK9-2559: the person page's Account block tells a site admin why someone cannot sign
 * in. Renders the real UserDetailsView and the real hook; only the RPC is faked.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { onlineManager } from '@tanstack/react-query';

import { render, screen } from '@/test/utils/testUtils';
import UserDetailsView from '@/components/users/UserDetails/UserDetailsView';
import type { User } from '@/types/dog-types';
import { UserRole } from '@/types/auth-types';
import { resetPageActions } from '@/test/utils/pageActions';

const hasPermission = vi.fn();
const rpc = vi.fn();

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { rpc: (...args: unknown[]) => rpc(...args) },
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: { id: 'current-user-id' },
    getUserRoles: () => ['site_admin'],
    hasPermission,
  }),
}));
vi.mock('@/hooks/useRoleBasedData', () => ({ useRoleBasedPeople: () => ({ people: [] }) }));
vi.mock('@/hooks/queries/useUsersQuery', () => ({
  useUpdateUserMutation: () => ({ mutateAsync: vi.fn() }),
  usePermanentDeleteUserMutation: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock('@/store/userStore', () => ({ useUserStore: () => ({ loadUsers: vi.fn() }) }));
vi.mock('@/components/users/UserDetails/UserDetailsTabs', () => ({ default: () => null }));
vi.mock('@/components/users/UserDetails/JudgeAvailabilityCard', () => ({ default: () => null }));
vi.mock('@/components/users/UserDetails/UserDetailsDialogs', () => ({ default: () => null }));
vi.mock('@/components/users/UserDetails/useSendUserInvitation', () => ({
  useSendUserInvitation: () => ({ sendInvitation: vi.fn(), isSending: false }),
}));

const makeUser = (overrides: Partial<User> = {}): User =>
  ({
    id: 'user-123',
    firstName: 'Pat',
    lastName: 'Secretary',
    email: 'pat@example.test',
    roles: [UserRole.SECRETARY],
    dogs: [],
    ...overrides,
  }) as User;

function renderView(user: User) {
  return render(<UserDetailsView person={user} />);
}

const reply = (row: Record<string, unknown>) => ({ data: [row], error: null });

beforeEach(() => {
  vi.clearAllMocks();
  hasPermission.mockReturnValue(true);
  rpc.mockResolvedValue({ data: null, error: null });
  resetPageActions();
});

afterEach(() => {
  onlineManager.setOnline(true);
});

describe('UserDetailsView Account block for a site admin (MYK9-2559)', () => {
  it('asks the server about this person', async () => {
    rpc.mockResolvedValue(
      reply({
        has_account: true,
        email_confirmed_at: '2026-11-20T15:00:00Z',
        last_sign_in_at: null,
        account_status: 'active',
        invited_at: null,
      })
    );
    renderView(makeUser({ user_id: 'auth-uuid' }));

    await screen.findByText('Email confirmed on Nov 20, 2026');
    expect(rpc).toHaveBeenCalledWith('get_person_sign_in_status', { p_person_id: 'user-123' });
    expect(screen.getByText('Last sign-in')).toBeInTheDocument();
    expect(screen.getByText('Never')).toBeInTheDocument();
    expect(screen.queryByText('Sign-In Access')).not.toBeInTheDocument();
  });

  it('shows unconfirmed with the last sign-in date', async () => {
    rpc.mockResolvedValue(
      reply({
        has_account: true,
        email_confirmed_at: null,
        last_sign_in_at: '2026-11-25T15:00:00Z',
        account_status: 'active',
        invited_at: null,
      })
    );
    renderView(makeUser({ user_id: 'auth-uuid' }));

    expect(await screen.findByText('Email not confirmed')).toBeInTheDocument();
    expect(screen.getByText('Nov 25, 2026')).toBeInTheDocument();
  });

  it('shows no account', async () => {
    rpc.mockResolvedValue(
      reply({
        has_account: false,
        email_confirmed_at: null,
        last_sign_in_at: null,
        account_status: 'active',
        invited_at: null,
      })
    );
    renderView(makeUser());

    expect(await screen.findByText('No account')).toBeInTheDocument();
    expect(screen.queryByText('Last sign-in')).not.toBeInTheDocument();
  });

  it('keeps the Suspended wording for a suspended account', async () => {
    rpc.mockResolvedValue(
      reply({
        has_account: true,
        email_confirmed_at: '2026-11-20T15:00:00Z',
        last_sign_in_at: '2026-11-25T15:00:00Z',
        account_status: 'suspended',
        invited_at: null,
      })
    );
    renderView(makeUser({ user_id: 'auth-uuid', status: 'suspended' }));

    expect(await screen.findByText('Email confirmed on Nov 20, 2026')).toBeInTheDocument();
    expect(screen.getByText('Suspended')).toBeInTheDocument();
  });

  it('says it is checking while the answer is on its way', () => {
    rpc.mockReturnValue(new Promise(() => {}));
    renderView(makeUser());

    expect(screen.getByText('Checking sign-in status')).toBeInTheDocument();
  });

  it('says it needs a connection when the read fails, never "No account"', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('network down') });
    renderView(makeUser());

    expect(await screen.findByText('Needs a connection')).toBeInTheDocument();
    expect(screen.queryByText('No account')).not.toBeInTheDocument();
  });

  it('says it needs a connection while offline, without calling the server', async () => {
    onlineManager.setOnline(false);
    const { unmount } = renderView(makeUser());

    expect(await screen.findByText('Needs a connection')).toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalledWith('get_person_sign_in_status', expect.anything());
    // Unmount before coming back online so the paused read does not fire into the next test.
    unmount();
  });
});

describe('UserDetailsView Account block for everyone else', () => {
  it('never calls the RPC and keeps the old row', () => {
    hasPermission.mockReturnValue(false);
    renderView(makeUser({ user_id: 'auth-uuid' }));

    // Other hooks on the page (can_edit_person) use the RPC client; only ours matters here.
    expect(rpc).not.toHaveBeenCalledWith('get_person_sign_in_status', expect.anything());
    expect(screen.getByText('Sign-In Access')).toBeInTheDocument();
    expect(screen.getByText('Can sign in')).toBeInTheDocument();
    expect(screen.queryByText('Last sign-in')).not.toBeInTheDocument();
  });
});
