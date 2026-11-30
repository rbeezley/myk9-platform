import { render, screen } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

vi.mock('@/services/rbac/RBACService', () => {
  const baseRow = {
    old_value: null,
    new_value: { role: 'secretary' },
    ip_address: null,
    user_agent: null,
    created_at: new Date(Date.now() - 3600000).toISOString(),
  };
  return {
    rbacService: {
      getAuditLogs: vi.fn().mockResolvedValue([
        {
          ...baseRow,
          id: 'log-named',
          action: 'role_assigned',
          user_id: 'actor-id-1',
          actor_name: 'Alex Admin',
          target_type: 'user',
          target_id: 'target-id-1',
          target_name: 'Sam Secretary',
        },
        {
          ...baseRow,
          id: 'log-unnamed',
          action: 'role_revoked',
          created_at: new Date(Date.now() - 7200000).toISOString(),
          user_id: 'actor-id-2',
          target_type: 'role',
          target_id: 'role-id-2',
        },
      ]),
      clearAllCache: vi.fn(),
      clearUserCache: vi.fn(),
    },
  };
});

const { default: PermissionAuditPage } = await import('../PermissionAuditPage');

describe('PermissionAuditPage names', () => {
  it('shows actor and target names with the ids still present', async () => {
    render(<PermissionAuditPage />);

    expect(await screen.findByText('Alex Admin')).toBeInTheDocument();
    expect(screen.getByText('Sam Secretary')).toBeInTheDocument();
    expect(screen.getByText('actor-id-1')).toBeInTheDocument();
    expect(screen.getByText('target-id-1')).toBeInTheDocument();
  });

  it('still renders the id when no name resolved', async () => {
    render(<PermissionAuditPage />);

    expect(await screen.findByText('actor-id-2')).toBeInTheDocument();
    expect(screen.getByText('role-id-2')).toBeInTheDocument();
    expect(screen.queryByText(/undefined/)).not.toBeInTheDocument();
  });

  it('copies an id to the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const user = userEvent.setup();
    render(<PermissionAuditPage />);

    const [copyActor] = await screen.findAllByRole('button', { name: 'Copy actor id' });
    await user.click(copyActor!);

    expect(writeText).toHaveBeenCalledWith('actor-id-1');
  });
});
