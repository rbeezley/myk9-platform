import { describe, it, expect, vi, beforeEach } from 'vitest';
import { waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { UserRole } from '@/types/auth-types';
import { useUserStore } from '@/store/userStore';
import type { User } from '@/types/user-types';
import { UserDataInitializer } from './UserDataInitializer';

const auth = vi.hoisted(() => ({ roles: [] as string[], user: { id: 'auth-1' } }));
const redactShowDeskRows = vi.hoisted(() => vi.fn(() => Promise.resolve()));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: auth.user,
    userWithRoles: { roles: auth.roles },
    rbacLoading: false,
  }),
}));
vi.mock('@/services/database/users/signOutPeopleRedaction', () => ({ redactShowDeskRows }));

const saved = [{ id: 'p1', firstName: 'Pat', phone: '555-0100' }] as unknown as User[];
const loadUsers = vi.fn(() => Promise.resolve());

describe('UserDataInitializer (MYK9-3350)', () => {
  beforeEach(() => {
    redactShowDeskRows.mockClear();
    loadUsers.mockClear();
    useUserStore.setState({ users: saved, people: saved, loadUsers });
  });

  // No reload is involved, so this holds offline and when the reload would fail.
  it('removes saved contacts for a former secretary who is still a chairman', async () => {
    auth.roles = [UserRole.CHAIRMAN];
    render(<UserDataInitializer />);

    await waitFor(() => expect(redactShowDeskRows).toHaveBeenCalled());
    expect(useUserStore.getState().users).toEqual([]);
    expect(useUserStore.getState().people).toEqual([]);
    expect(loadUsers).not.toHaveBeenCalled();
  });

  it('strips sent show-desk rows even when no directory is saved', async () => {
    useUserStore.setState({ users: [], people: [] });
    auth.roles = [UserRole.CHAIRMAN];
    render(<UserDataInitializer />);

    await waitFor(() => expect(redactShowDeskRows).toHaveBeenCalled());
  });

  it('keeps the saved directory and reloads it for a secretary', async () => {
    auth.roles = [UserRole.SECRETARY];
    render(<UserDataInitializer />);

    await waitFor(() =>
      expect(loadUsers).toHaveBeenCalledWith({
        includeRoleLabels: false,
        reuseSavedCopyFor: 'auth-1',
      })
    );
    expect(useUserStore.getState().people).toEqual(saved);
    expect(redactShowDeskRows).not.toHaveBeenCalled();
  });
});
