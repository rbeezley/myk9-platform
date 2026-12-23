import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { UserRole } from '@/types/auth-types';

const rpc = vi.fn();
let roles: UserRole[] = [];

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi
        .fn()
        .mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ userWithRoles: { id: 'user-1', roles } }),
}));

const { DIRECTORY_WAITS_FOR_APPROVAL_TEXT, mayWaitForDirectory, useApprovalAllowsStaffWrites } =
  await import('./directoryWaitsForApproval');
const { DirectoryWaitsForApprovalNote } = await import('./DirectoryWaitsForApprovalNote');

describe('mayWaitForDirectory', () => {
  it('is true only for a secretary or club admin who is not a site admin', () => {
    expect(mayWaitForDirectory([UserRole.SECRETARY])).toBe(true);
    expect(mayWaitForDirectory([UserRole.CLUB_ADMIN, UserRole.EXHIBITOR])).toBe(true);
    expect(mayWaitForDirectory([UserRole.SECRETARY, UserRole.SITE_ADMIN])).toBe(false);
    expect(mayWaitForDirectory([UserRole.EXHIBITOR])).toBe(false);
    expect(mayWaitForDirectory(undefined)).toBe(false);
  });
});

describe('DirectoryWaitsForApprovalNote', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('says why search is empty when the server says the club is not approved yet', async () => {
    roles = [UserRole.SECRETARY, UserRole.CLUB_ADMIN];
    rpc.mockResolvedValue({ data: false, error: null });
    render(<DirectoryWaitsForApprovalNote />);
    expect(await screen.findByText(DIRECTORY_WAITS_FOR_APPROVAL_TEXT)).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith('can_read_dog_directory');
  });

  it('stays silent once the club is approved', async () => {
    roles = [UserRole.SECRETARY];
    rpc.mockResolvedValue({ data: true, error: null });
    render(<DirectoryWaitsForApprovalNote />);
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(screen.queryByTestId('directory-waits-for-approval')).not.toBeInTheDocument();
  });

  it('stays silent when the check fails, rather than claiming a wait', async () => {
    roles = [UserRole.SECRETARY];
    rpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    render(<DirectoryWaitsForApprovalNote />);
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(screen.queryByTestId('directory-waits-for-approval')).not.toBeInTheDocument();
  });

  it('never asks the server for an exhibitor or a site admin', () => {
    roles = [UserRole.EXHIBITOR];
    render(<DirectoryWaitsForApprovalNote />);
    roles = [UserRole.SITE_ADMIN, UserRole.SECRETARY];
    render(<DirectoryWaitsForApprovalNote />);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('useApprovalAllowsStaffWrites (MYK9-3435)', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  function Probe() {
    return <p>{useApprovalAllowsStaffWrites() ? 'allowed' : 'held'}</p>;
  }

  it('holds staff writes when the approval check fails', async () => {
    roles = [UserRole.SECRETARY];
    rpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    render(<Probe />);
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(screen.getByText('held')).toBeInTheDocument();
  });

  it('allows them once the server says the club is approved', async () => {
    roles = [UserRole.SECRETARY];
    rpc.mockResolvedValue({ data: true, error: null });
    render(<Probe />);
    expect(await screen.findByText('allowed')).toBeInTheDocument();
  });

  it('never holds a site admin', () => {
    roles = [UserRole.SITE_ADMIN];
    render(<Probe />);
    expect(screen.getByText('allowed')).toBeInTheDocument();
  });
});
