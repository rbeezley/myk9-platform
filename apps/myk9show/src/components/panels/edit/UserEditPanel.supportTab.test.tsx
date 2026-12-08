import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { UserRole } from '@/types/auth-types';
import { UserEditPanel } from './UserEditPanel';

const { hasRole } = vi.hoisted(() => ({ hasRole: vi.fn() }));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: { id: 'admin-1' },
    hasRole,
    hasPermission: () => false,
    dbPermissions: [],
    rbacUserRoles: [],
    rbacScopedPermissions: [],
    rbacLoading: false,
    rbacError: null,
    rbacLastRefreshed: null,
    checkPermissionAsync: async () => false,
    refreshPermissions: async () => {},
  }),
}));
vi.mock('@/features/support/personSummary/PersonSummary', () => ({
  PersonSummary: () => <div>person summary body</div>,
}));

const panel = (supportSummary?: {
  authUserId: string | null;
  email: string | null;
  open?: boolean;
}) => (
  <UserEditPanel
    open
    onClose={() => {}}
    userId="p1"
    userName="Pat Person"
    initialUserData={{ id: 'p1', firstName: 'Pat', lastName: 'Person', email: 'pat@example.com' }}
    {...(supportSummary ? { supportSummary } : {})}
  />
);

describe('UserEditPanel Support tab (MYK9-2400)', () => {
  beforeEach(() => {
    hasRole.mockReset();
  });

  it('is offered to a site admin and opens on it for the deep link', () => {
    hasRole.mockImplementation((role: UserRole) => role === UserRole.SITE_ADMIN);
    render(panel({ authUserId: 'u1', email: 'pat@example.com', open: true }));
    expect(screen.getByRole('tab', { name: /support/i })).toBeInTheDocument();
    expect(screen.getByText('person summary body')).toBeInTheDocument();
  });

  it('is never offered to someone who is not a site admin', () => {
    hasRole.mockReturnValue(false);
    render(panel({ authUserId: 'u1', email: 'pat@example.com', open: true }));
    expect(screen.queryByRole('tab', { name: /support/i })).not.toBeInTheDocument();
    expect(screen.queryByText('person summary body')).not.toBeInTheDocument();
  });

  it('is not offered where the host did not ask for it', () => {
    hasRole.mockReturnValue(true);
    render(panel());
    expect(screen.queryByRole('tab', { name: /support/i })).not.toBeInTheDocument();
  });
});
