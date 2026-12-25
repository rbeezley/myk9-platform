import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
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
  rbacService: { getAllRoles: vi.fn(), assignRole: vi.fn(), revokeRole: vi.fn() },
}));

import { ManageUserRolesDialog } from '../ManageUserRolesDialog';

const user = { id: 'user-1', firstName: 'Jane', lastName: 'Doe' } as User;

function renderDialog(
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ManageUserRolesDialog open onOpenChange={vi.fn()} user={user} onSaved={vi.fn()} />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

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
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
    });
    queryClient.setQueryData(['user-role-assignments', user.id], []);
    renderDialog(queryClient);

    expect(await screen.findByText('Blue Ridge')).toBeInTheDocument();
    expect(roleBox(/secretary/i)).toBeChecked();
  });
});
