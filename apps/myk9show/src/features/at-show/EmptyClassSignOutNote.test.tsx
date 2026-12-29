import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestQueryClient, render, screen, waitFor } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import { EmptyClassSignOutNote } from './EmptyClassSignOutNote';

const signOut = vi.fn(() => Promise.resolve());
const canWork = vi.fn();
const resolveWarning = vi.fn();
let user: { id: string; is_anonymous?: boolean } | null;

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user,
    userWithRoles: { databaseUserId: 'person-1', scopes: [] },
    hasRole: () => false,
    personIdentityState: 'resolved',
    signOut,
    getUserRoles: () => ['exhibitor'],
  }),
}));
vi.mock('@/pages/accountCanWorkShow', () => ({
  accountCanWorkShow: (...args: unknown[]) => canWork(...args),
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useNetworkStatus: () => ({ isOnline: true }) }));
vi.mock('@/hooks/useGlobalSyncStatus', () => ({
  useGlobalSyncStatus: () => ({ status: 'synced' }),
}));
vi.mock('@/components/layout/signOutWarning', () => ({
  resolveSignOutWarning: (args: unknown) => resolveWarning(args),
}));
vi.mock('@/components/layout/SignOutWarningDialog', () => ({
  SignOutWarningDialog: ({ onConfirm, onCancel }: Record<string, () => void>) => (
    <>
      <button onClick={onCancel}>Stay</button>
      <button onClick={onConfirm}>Sign out anyway</button>
    </>
  ),
}));

const LINE = /Scoring this class\?/;
const BUTTON = { name: 'Sign out and use code' };

describe('EmptyClassSignOutNote (MYK9-3717)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    user = { id: 'auth-1' };
    canWork.mockResolvedValue(false);
    resolveWarning.mockResolvedValue(null);
    window.sessionStorage.clear();
  });

  it('signs out this device to code entry for an account the show does not know', async () => {
    render(<EmptyClassSignOutNote showId="show-1" />);
    await userEvent.setup().click(await screen.findByRole('button', BUTTON));

    await waitFor(() =>
      expect(signOut).toHaveBeenCalledWith('/at-show?passcode=1', { thisDeviceOnly: true })
    );
    expect(window.sessionStorage.length).toBe(0);
  });

  it('warns about unsent work first, and staying leaves the button usable', async () => {
    resolveWarning.mockResolvedValue({ mode: 'unsent', unsent: null });
    render(<EmptyClassSignOutNote showId="show-1" />);
    const events = userEvent.setup();
    await events.click(await screen.findByRole('button', BUTTON));
    expect(signOut).not.toHaveBeenCalled();

    await events.click(await screen.findByRole('button', { name: 'Stay' }));
    expect(signOut).not.toHaveBeenCalled();
    expect(screen.getByRole('button', BUTTON)).toBeEnabled();
  });

  it('says nothing to someone who works the show', async () => {
    canWork.mockResolvedValue(true);
    render(<EmptyClassSignOutNote showId="show-1" />);
    await waitFor(() => expect(canWork).toHaveBeenCalled());
    expect(screen.queryByText(LINE)).not.toBeInTheDocument();
  });

  it('offers nothing on a return visit until the new check answers', async () => {
    const queryClient = createTestQueryClient();
    const first = render(<EmptyClassSignOutNote showId="show-1" />, { queryClient });
    await screen.findByRole('button', BUTTON);
    first.unmount();

    // The secretary assigned them meanwhile, and the signal is slow.
    canWork.mockReturnValue(new Promise(() => {}));
    render(<EmptyClassSignOutNote showId="show-1" />, { queryClient });
    await waitFor(() => expect(canWork).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(LINE)).not.toBeInTheDocument();
  });

  it.each([
    ['a code holder', { id: 'anon-1', is_anonymous: true }],
    ['a signed-out visitor', null],
  ])('says nothing to %s', (_name, who) => {
    user = who;
    render(<EmptyClassSignOutNote showId="show-1" />);
    expect(canWork).not.toHaveBeenCalled();
    expect(screen.queryByText(LINE)).not.toBeInTheDocument();
  });
});
