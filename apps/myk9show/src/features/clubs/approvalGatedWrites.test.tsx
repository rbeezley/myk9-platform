import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@/test/utils/testUtils';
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

// "held" is also what loading shows, so a refusal is read only once every question is answered.
async function renderSettled(ui: React.ReactElement, questions: number) {
  const client = new QueryClient();
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  await waitFor(() => {
    const queries = client.getQueryCache().getAll();
    expect(queries).toHaveLength(questions);
    expect(queries.every(q => q.state.status !== 'pending')).toBe(true);
  });
  // React Query tells its observers on a timer.
  await act(() => new Promise<void>(resolve => setTimeout(resolve, 0)));
}

describe('approval-gated writes (MYK9-3435)', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('asks the judge write question, not whether the directory is open', async () => {
    roles = [UserRole.SECRETARY, UserRole.CLUB_ADMIN];
    rpc.mockResolvedValue({ data: false, error: null });
    await renderSettled(<Judge />, 1);
    expect(rpc).toHaveBeenCalledWith('has_role', { role_name: 'secretary' });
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
    await renderSettled(
      <>
        <Judge />
        <Club />
      </>,
      2
    );
    expect(rpc).toHaveBeenCalledTimes(3);
    expect(screen.getByText('judge held')).toBeInTheDocument();
    expect(screen.getByText('club held')).toBeInTheDocument();
  });

  const refocus = () =>
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });

  it('keeps a yes through a failed recheck, and drops it on a no', async () => {
    roles = [UserRole.SECRETARY];
    rpc.mockResolvedValue({ data: true, error: null });
    render(<Judge />);
    expect(await screen.findByText('judge allowed')).toBeInTheDocument();

    rpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    refocus();
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(screen.getByText('judge allowed')).toBeInTheDocument();

    rpc.mockResolvedValue({ data: false, error: null });
    refocus();
    expect(await screen.findByText('judge held')).toBeInTheDocument();
    focusManager.setFocused(undefined);
  });

  it('never holds or asks for a site admin', () => {
    roles = [UserRole.SITE_ADMIN];
    render(<Club />);
    expect(screen.getByText('club allowed')).toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalled();
  });
});
