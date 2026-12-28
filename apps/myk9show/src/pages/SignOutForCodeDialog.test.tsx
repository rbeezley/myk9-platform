import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import { SignOutForCodeDialog } from './SignOutForCodeDialog';

const signOut = vi.fn(() => Promise.resolve());
const resolveWarning = vi.fn();
let online = true;
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ signOut, getUserRoles: () => ['exhibitor'] }),
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useNetworkStatus: () => ({ isOnline: online }) }));
vi.mock('@/hooks/useGlobalSyncStatus', () => ({
  useGlobalSyncStatus: () => ({ status: 'synced' }),
}));
vi.mock('@/components/layout/signOutWarning', () => ({
  resolveSignOutWarning: (args: unknown) => resolveWarning(args),
}));
vi.mock('@/components/layout/SignOutWarningDialog', () => ({
  SignOutWarningDialog: ({ context, onConfirm }: { context: unknown; onConfirm: () => void }) =>
    context ? <button onClick={onConfirm}>Sign out anyway</button> : null,
}));

const onCancel = vi.fn();
const renderDialog = () =>
  render(
    <SignOutForCodeDialog
      userName="Amanda"
      showName="Spring Trial"
      role="judge"
      passcode="j9f3b"
      onCancel={onCancel}
    />
  );
const pressContinue = () =>
  userEvent.setup().click(screen.getByRole('button', { name: 'Sign out and use code' }));

describe('SignOutForCodeDialog (MYK9-3677)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    online = true;
    window.sessionStorage.clear();
  });

  it('shows the unsent-work warning and signs out only after it is confirmed', async () => {
    resolveWarning.mockResolvedValue({ mode: 'unsent', unsent: null });
    renderDialog();
    await pressContinue();

    const confirm = await screen.findByRole('button', { name: 'Sign out anyway' });
    expect(onCancel).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
    await userEvent.setup().click(confirm);
    expect(signOut).toHaveBeenCalledWith('/at-show?passcode=1', { thisDeviceOnly: true });
  });

  it('judges offline at the tap, so a lost signal gets the offline warning', async () => {
    online = false;
    resolveWarning.mockResolvedValue(null);
    renderDialog();
    await pressContinue();

    await waitFor(() =>
      expect(resolveWarning).toHaveBeenCalledWith({ isOffline: true, roles: ['exhibitor'] })
    );
  });
});
