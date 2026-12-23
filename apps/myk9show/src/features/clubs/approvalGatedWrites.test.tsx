import { beforeEach, describe, expect, it, vi } from 'vitest';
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

const { useMayAddClub, useMayWriteJudgeQualifications } = await import('./approvalGatedWrites');

function Judge() {
  return <p>{useMayWriteJudgeQualifications() ? 'judge allowed' : 'judge held'}</p>;
}
function Club() {
  return <p>{useMayAddClub() ? 'club allowed' : 'club held'}</p>;
}

describe('approval-gated writes (MYK9-3435)', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('asks the judge write question, not whether the directory is open', async () => {
    roles = [UserRole.SECRETARY, UserRole.CLUB_ADMIN];
    rpc.mockResolvedValue({ data: false, error: null });
    render(<Judge />);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('has_role', { role_name: 'secretary' }));
    expect(screen.getByText('judge held')).toBeInTheDocument();
  });

  it('allows a club when either role the insert accepts says yes', async () => {
    roles = [UserRole.CLUB_ADMIN];
    rpc.mockImplementation((name: string) =>
      Promise.resolve({ data: name === 'is_club_admin', error: null })
    );
    render(<Club />);
    expect(await screen.findByText('club allowed')).toBeInTheDocument();
  });

  it('holds both while the check fails', async () => {
    roles = [UserRole.SECRETARY];
    rpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    render(
      <>
        <Judge />
        <Club />
      </>
    );
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(3));
    expect(screen.getByText('judge held')).toBeInTheDocument();
    expect(screen.getByText('club held')).toBeInTheDocument();
  });

  it('never holds or asks for a site admin', () => {
    roles = [UserRole.SITE_ADMIN];
    render(<Club />);
    expect(screen.getByText('club allowed')).toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalled();
  });
});
