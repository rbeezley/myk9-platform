import { render, screen } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { fireEvent } from '@testing-library/react';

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
        {
          ...baseRow,
          id: 'log-user-role',
          action: 'club_admin_reactivated',
          created_at: new Date(Date.now() - 9000000).toISOString(),
          user_id: 'actor-id-3',
          actor_name: 'Riley Reviewer',
          target_type: 'user_role',
          target_id: 'user-role-id-3',
          target_name: 'Casey Morgan, Club Admin',
        },
        {
          ...baseRow,
          id: 'log-formula',
          action: 'role_assigned',
          created_at: new Date(Date.now() - 9500000).toISOString(),
          user_id: 'actor-id-4',
          actor_name: '+Pat Formula',
          target_type: 'club',
          target_id: 'club-id-4',
          target_name: '=HYPERLINK("http://x.test")',
        },
      ]),
      clearAllCache: vi.fn(),
      clearUserCache: vi.fn(),
    },
  };
});

const { default: PermissionAuditPage } = await import('../PermissionAuditPage');

function readBlob(blob: Blob | undefined): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!blob) return reject(new Error('no export blob'));
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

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
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    render(<PermissionAuditPage />);

    const [copyActor] = await screen.findAllByRole('button', { name: 'Copy actor id' });
    await user.click(copyActor!);

    expect(writeText).toHaveBeenCalledWith('actor-id-1');
  });

  it('shows the person and role on a role row with its id still copyable', async () => {
    render(<PermissionAuditPage />);

    expect(await screen.findByText('Casey Morgan, Club Admin')).toBeInTheDocument();
    expect(screen.getByText('user-role-id-3')).toBeInTheDocument();
  });

  it('finds a row by its target name in search', async () => {
    render(<PermissionAuditPage />);
    await screen.findByText('Casey Morgan, Club Admin');

    fireEvent.change(screen.getByPlaceholderText('Search audit logs'), {
      target: { value: 'Casey Morgan' },
    });

    expect(await screen.findByText('user-role-id-3')).toBeInTheDocument();
    expect(screen.queryByText('role-id-2')).not.toBeInTheDocument();
  });

  it('puts the target name in the CSV export', async () => {
    const user = userEvent.setup();
    let blob: Blob | undefined;
    URL.createObjectURL = vi.fn((value: Blob | MediaSource) => {
      blob = value as Blob;
      return 'blob:audit';
    });
    URL.revokeObjectURL = vi.fn();
    render(<PermissionAuditPage />);
    await screen.findByText('Casey Morgan, Club Admin');

    await user.click(screen.getByRole('button', { name: /Export/ }));

    expect(await readBlob(blob)).toContain(
      '"Casey Morgan, Club Admin","user_role","user-role-id-3"'
    );
  });

  async function exportCsv(search?: string): Promise<string> {
    const user = userEvent.setup();
    let blob: Blob | undefined;
    URL.createObjectURL = vi.fn((value: Blob | MediaSource) => {
      blob = value as Blob;
      return 'blob:audit';
    });
    URL.revokeObjectURL = vi.fn();
    render(<PermissionAuditPage />);
    await screen.findByText('Casey Morgan, Club Admin');
    if (search) {
      fireEvent.change(screen.getByPlaceholderText('Search audit logs'), {
        target: { value: search },
      });
      await screen.findByText('user-role-id-3');
    }
    await user.click(screen.getByRole('button', { name: /Export/ }));
    return readBlob(blob);
  }

  it('keeps a formula-looking name from being evaluated in a spreadsheet', async () => {
    const csv = await exportCsv();

    expect(csv).toContain('"\t=HYPERLINK(""http://x.test"")"');
    expect(csv).toContain('"\t+Pat Formula"');
  });

  it('exports only the rows the search leaves in the table', async () => {
    const csv = await exportCsv('Casey Morgan');

    expect(csv).toContain('Casey Morgan, Club Admin');
    expect(csv).not.toContain('Sam Secretary');
    expect(csv).not.toContain('Pat Formula');
  });
});
