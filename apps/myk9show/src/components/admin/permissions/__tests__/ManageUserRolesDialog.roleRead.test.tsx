import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { QueryClient, onlineManager } from '@tanstack/react-query';
import { act, render, screen, userEvent } from '@/test/utils/testUtils';
import type { User } from '@/types/user-types';

type Result = { data: unknown[] | null; error: Error | null };

const secretaryRow = {
  id: 'ur-1',
  role_id: 'role-1',
  club_id: 'club-1',
  show_id: null,
  expires_at: null,
  roles: { name: 'secretary' },
};

let roleResult: Result;
let clubResult: Result;

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: (table: string) =>
      table === 'clubs'
        ? { select: () => ({ is: () => ({ order: () => Promise.resolve(clubResult) }) }) }
        : { select: () => ({ eq: () => ({ eq: () => Promise.resolve(roleResult) }) }) },
  },
}));

vi.mock('@/services/rbac/RBACService', () => ({
  rbacService: {
    getAllRoles: vi.fn().mockResolvedValue([]),
    assignRole: vi.fn(),
    revokeRole: vi.fn(),
    clearAllCache: vi.fn(),
  },
}));

import { rbacService } from '@/services/rbac/RBACService';
import { ManageUserRolesDialog } from '../ManageUserRolesDialog';

const user = { id: 'user-1', firstName: 'Jane', lastName: 'Doe' } as User;

const dialog = (forUser: User) => (
  <ManageUserRolesDialog open onOpenChange={vi.fn()} user={forUser} onSaved={vi.fn()} />
);

const newClient = (staleTime = 0) =>
  new QueryClient({ defaultOptions: { queries: { retry: false, staleTime } } });

const renderDialog = (queryClient = newClient()) => render(dialog(user), { queryClient });

const roleBox = (name: RegExp) => screen.queryByRole('checkbox', { name });

describe('ManageUserRolesDialog — reading the current roles', () => {
  beforeEach(() => {
    roleResult = { data: [secretaryRow], error: null };
    clubResult = { data: [{ id: 'club-1', name: 'Blue Ridge' }], error: null };
  });
  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it.each([
    ['role', () => (roleResult = { data: null, error: new Error('boom') })],
    ['club', () => (clubResult = { data: null, error: new Error('boom') })],
  ])('shows an error instead of boxes when the %s read fails, and retries', async (_, fail) => {
    fail();
    renderDialog();

    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't load/i);
    expect(roleBox(/secretary/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /save roles/i })).toBeDisabled();

    roleResult = { data: [secretaryRow], error: null };
    clubResult = { data: [{ id: 'club-1', name: 'Blue Ridge' }], error: null };
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));

    expect(await screen.findByText('Blue Ridge')).toBeInTheDocument();
    expect(roleBox(/secretary/i)).toBeChecked();
  });

  it('shows an error, not unticked boxes, when the read is paused offline', async () => {
    onlineManager.setOnline(false);
    renderDialog();

    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't load/i);
    expect(roleBox(/secretary/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /save roles/i })).toBeDisabled();
  });

  it('keeps an edit when the roles are read again', async () => {
    const queryClient = newClient();
    renderDialog(queryClient);
    await screen.findByText('Blue Ridge');

    await userEvent.click(screen.getByRole('checkbox', { name: /judge/i }));
    roleResult = { data: [{ ...secretaryRow, id: 'ur-2' }], error: null };
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['user-role-assignments', user.id] });
      // react-query tells its observers on the next tick
      await new Promise(resolve => setTimeout(resolve, 0));
    });

    expect(screen.getByRole('checkbox', { name: /judge/i })).toBeChecked();
  });

  it('starts from a new read, not from roles cached by an earlier opening', async () => {
    const queryClient = newClient(60_000);
    queryClient.setQueryData(['user-role-assignments', user.id], []);
    renderDialog(queryClient);

    expect(await screen.findByText('Blue Ridge')).toBeInTheDocument();
    expect(roleBox(/secretary/i)).toBeChecked();
  });

  it('starts over when the dialog moves to another person', async () => {
    const { rerender } = renderDialog();
    await screen.findByText('Blue Ridge');

    roleResult = { data: [], error: null };
    rerender(dialog({ ...user, id: 'user-2' }));
    await screen.findByRole('checkbox', { name: /secretary/i, checked: false });

    expect(screen.queryByText('Blue Ridge')).not.toBeInTheDocument();
  });

  it('saves nothing when the roles changed after the dialog read them', async () => {
    renderDialog();
    await screen.findByText('Blue Ridge');
    await userEvent.click(screen.getByRole('checkbox', { name: /secretary/i }));

    // Another admin grants a show-scoped secretary role in the meantime
    roleResult = {
      data: [secretaryRow, { ...secretaryRow, id: 'ur-9', show_id: 'show-9' }],
      error: null,
    };
    await userEvent.click(screen.getByRole('button', { name: /save roles/i }));

    expect(await screen.findByText(/roles changed/i)).toBeInTheDocument();
    expect(rbacService.revokeRole).not.toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: /secretary/i })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });
});
