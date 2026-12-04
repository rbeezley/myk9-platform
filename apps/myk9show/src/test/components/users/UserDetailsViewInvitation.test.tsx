/**
 * MYK9-134 — the invitation action must be REACHABLE from the page the app
 * actually opens.
 *
 * This issue existed because `UserSecurityActions` (Send password reset /
 * Generate reset link) lives inside `UserDetailsDialog`, which nothing renders —
 * 11 tests passed against a component no user can open. So these tests render
 * the real `UserDetailsView` and assert the action is present and wired,
 * not that a component in isolation behaves. It lives in the header Actions
 * menu (CRUD standard decision 6), so the page's registration is what's read.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import UserDetailsView from '@/components/users/UserDetails/UserDetailsView';
import type { User } from '@/types/dog-types';
import { UserRole } from '@/types/auth-types';
import { mockSupabase } from '@/test/mocks/supabase';
import { registeredPageActions, resetPageActions, runPageAction } from '@/test/utils/pageActions';

const hasPermission = vi.fn().mockReturnValue(true);
const sendInvitation = vi.fn();

// The Account block's sign-in status read is covered in UserDetailsViewSignInStatus.test.tsx.
const signInQuery = vi.hoisted(() => ({ current: { status: 'loading' } as unknown }));
const statusHook = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/queries/usePersonSignInStatus', () => ({
  usePersonSignInStatus: (...args: unknown[]) => {
    statusHook(...args);
    return signInQuery.current;
  },
}));

const readyRead = (row: Record<string, unknown>) => ({
  status: 'ready',
  row: { has_account: true, email_confirmed_at: null, last_sign_in_at: null, ...row },
});

vi.mock('@/hooks/useRBAC', () => ({ useRBAC: () => ({ hasPermission }) }));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: { id: 'current-user-id' },
    getUserRoles: () => ['site_admin'],
    hasPermission,
  }),
}));

vi.mock('@/hooks/useRoleBasedData', () => ({ useRoleBasedPeople: () => [] }));

vi.mock('@/hooks/queries/useUsersQuery', () => ({
  useUpdateUserMutation: () => ({ mutateAsync: vi.fn() }),
  useDeleteUserMutation: () => ({ mutateAsync: vi.fn() }),
  usePermanentDeleteUserMutation: () => ({ mutateAsync: vi.fn() }),
}));

vi.mock('@/store/userStore', () => ({ useUserStore: () => ({ loadUsers: vi.fn() }) }));

vi.mock('@/hooks/useDogStoreCompat', () => ({
  useOwnerDogsWithQuery: () => ({
    dogs: [],
    isLoading: false,
    error: null,
    refetch: vi.fn(),
    isStale: false,
  }),
  useDogStoreCompat: () => ({
    dogs: [],
    addDog: vi.fn(),
    updateDog: vi.fn(),
    deleteDog: vi.fn(),
    getDogsByOwner: () => [],
    isLoading: false,
    error: null,
  }),
}));

vi.mock('@/components/users/UserDetails/UserDetailsTabs', () => ({
  default: () => <div data-testid="user-details-tabs" />,
}));
vi.mock('@/components/users/UserDetails/JudgeAvailabilityCard', () => ({
  default: () => <div data-testid="judge-availability-card" />,
}));
vi.mock('@/components/users/UserDetails/UserDetailsDialogs', () => ({
  default: () => <div data-testid="user-details-dialogs" />,
}));

// The hook is unit-tested separately; here we only care that the page wires it.
vi.mock('@/components/users/UserDetails/useSendUserInvitation', () => ({
  useSendUserInvitation: () => ({ sendInvitation, isSending: false }),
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
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <UserDetailsView person={user} />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  hasPermission.mockReturnValue(true);
  signInQuery.current = { status: 'loading' };
  resetPageActions();
});

const SIGN_IN_ITEMS = ['Send invitation', 'Send sign-in link', 'Send password reset'];
const signInItems = () => registeredPageActions().filter(label => SIGN_IN_ITEMS.includes(label));

describe('UserDetailsView — sign-in actions fit her state (MYK9-2559)', () => {
  it.each([
    ['no account', { has_account: false }, ['Send invitation']],
    [
      'a confirmed account',
      { email_confirmed_at: '2026-11-01T00:00:00Z' },
      ['Send sign-in link', 'Send password reset'],
    ],
    ['invited and not yet accepted', { invited_at: '2026-11-20T00:00:00Z' }, ['Send invitation']],
    ['a self-signup, invited_at null', { invited_at: null }, ['Send password reset']],
    ['a self-signup, invited_at absent', {}, ['Send password reset']],
  ])('offers exactly the right items for %s', (_label, row, labels) => {
    signInQuery.current = readyRead(row);
    renderView(makeUser());

    expect(signInItems()).toEqual(labels);
  });

  it('keys on the read, not on person.user_id', () => {
    // A mapped user_id says nothing about whether she confirmed.
    signInQuery.current = readyRead({});
    renderView(makeUser({ user_id: 'auth-uuid' }));

    expect(signInItems()).toEqual(['Send password reset']);
  });

  it.each([{ status: 'loading' }, { status: 'unavailable' }, { status: 'missing' }])(
    'offers no sign-in item while the read is $status',
    query => {
      signInQuery.current = query;
      renderView(makeUser({ user_id: 'auth-uuid' }));

      expect(signInItems()).toEqual([]);
      // Positive control: the page registered, just without the sign-in item.
      expect(registeredPageActions()).toContain('Change photo');
    }
  );

  it('offers the same items to a suspended person', () => {
    signInQuery.current = readyRead({ email_confirmed_at: '2026-11-01T00:00:00Z' });
    renderView(makeUser({ status: 'suspended' } as Partial<User>));

    expect(signInItems()).toEqual(['Send sign-in link', 'Send password reset']);
    expect(registeredPageActions()).toContain('Reinstate account');
  });

  it('calls Send password reset with the person id, through the real function call', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: { ok: true, outcome: 'sent', deliveredTo: 'pat@auth.example.test' },
      error: null,
    });
    signInQuery.current = readyRead({});
    renderView(makeUser());

    runPageAction('Send password reset');

    await waitFor(() =>
      expect(mockSupabase.functions.invoke).toHaveBeenCalledWith('admin-generate-reset-link', {
        body: { personId: 'user-123' },
      })
    );
    expect(sendInvitation).not.toHaveBeenCalled();
  });

  it('Send Sign-In Link still uses the invitation path', async () => {
    signInQuery.current = readyRead({ email_confirmed_at: '2026-11-01T00:00:00Z' });
    renderView(makeUser());

    runPageAction('Send sign-in link');

    await waitFor(() =>
      expect(sendInvitation).toHaveBeenCalledWith(
        expect.objectContaining({ personId: 'user-123', email: 'pat@example.test' })
      )
    );
  });

  it('sends the invitation with the saved email when chosen', async () => {
    signInQuery.current = readyRead({ has_account: false });
    renderView(makeUser());

    runPageAction('Send invitation');

    await waitFor(() =>
      expect(sendInvitation).toHaveBeenCalledWith(
        expect.objectContaining({ personId: 'user-123', email: 'pat@example.test' })
      )
    );
  });

  it('shows "No account" on the RENDERED page for a person who cannot sign in', () => {
    // Asserted against UserDetailsView's own `properties`, not AccountSummaryCard:
    // nothing renders that card, so a test there would pass while the page kept
    // showing a literal "Active" — the very trap MYK9-134 is about.
    // A viewer without admin:manage keeps the one row (a site admin's rows are in
    // UserDetailsViewSignInStatus.test.tsx).
    hasPermission.mockReturnValue(false);
    renderView(makeUser());

    expect(screen.getByText('No account')).toBeInTheDocument();
  });

  it('shows "Can sign in" on the rendered page once an identity exists', () => {
    hasPermission.mockReturnValue(false);
    renderView(makeUser({ user_id: 'auth-uuid' }));

    expect(screen.getByText('Can sign in')).toBeInTheDocument();
  });

  it('never claims a blanket "Active" status on the rendered page', () => {
    renderView(makeUser());

    expect(screen.queryByText('Active')).not.toBeInTheDocument();
  });

  it('hides every sign-in item from a caller without admin:manage and never calls the read', async () => {
    hasPermission.mockReturnValue(false);
    signInQuery.current = null;
    renderView(makeUser());

    expect(signInItems()).toEqual([]);
    // The read is asked for only on behalf of a site admin.
    expect(statusHook).toHaveBeenCalledWith('user-123', false);
    expect(mockSupabase.functions.invoke).not.toHaveBeenCalled();
    // Positive control: the page did register, just without the gated items.
    expect(registeredPageActions()).toContain('Change photo');
  });
});
