import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import { AboutDialog } from './AboutDialog';

const pwa = vi.hoisted(() => ({
  checkForPwaUpdateResult: vi.fn(),
  applyPwaUpdate: vi.fn(),
  onUpdateAvailable: vi.fn<(handler: () => void) => () => void>(() => () => {}),
}));
vi.mock('@/services/pwa/pwaUpdate', () => pwa);

const renderOpen = () => render(<AboutDialog open onOpenChange={() => {}} />);

describe('AboutDialog update check', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pwa.onUpdateAvailable.mockReturnValue(() => {});
    pwa.checkForPwaUpdateResult.mockResolvedValue('current');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('checks automatically on open and keeps "up to date" on screen', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderOpen();
    expect(await screen.findByRole('button', { name: /You're up to date/ })).toBeInTheDocument();
    expect(pwa.checkForPwaUpdateResult).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(screen.getByRole('button', { name: /You're up to date/ })).toBeInTheDocument();
  });

  it('announces the result through a polite live region', async () => {
    renderOpen();
    await screen.findByRole('button', { name: /You're up to date/ });
    expect(screen.getByRole('status')).toHaveTextContent("You're up to date");
  });

  it('offers Update Now when the automatic check finds an update', async () => {
    pwa.checkForPwaUpdateResult.mockResolvedValue('available');
    renderOpen();
    expect(await screen.findByText('Update Now')).toBeInTheDocument();
  });

  it('lets the user check again', async () => {
    renderOpen();
    await screen.findByRole('button', { name: /You're up to date/ });
    await userEvent.click(screen.getByRole('button', { name: /Check again/ }));
    await waitFor(() => expect(pwa.checkForPwaUpdateResult).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('button', { name: /You're up to date/ })).toBeInTheDocument();
  });

  it('does not claim "up to date" when the check could not run', async () => {
    pwa.checkForPwaUpdateResult.mockResolvedValue('unknown');
    renderOpen();
    expect(
      await screen.findByRole('button', { name: /Couldn't check for updates/ })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /You're up to date/ })).not.toBeInTheDocument();
  });

  it('ignores a slow check that finishes after an update arrives', async () => {
    let resolveCheck: (v: string) => void = () => {};
    pwa.checkForPwaUpdateResult.mockReturnValue(new Promise(r => (resolveCheck = r)));
    let notify: () => void = () => {};
    pwa.onUpdateAvailable.mockImplementation((h: () => void) => {
      notify = h;
      return () => {};
    });
    renderOpen();
    await waitFor(() => expect(pwa.checkForPwaUpdateResult).toHaveBeenCalled());
    act(() => notify());
    await act(async () => resolveCheck('current'));
    expect(screen.getByText('Update Now')).toBeInTheDocument();
  });

  it('does not claim "up to date" while offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    renderOpen();
    expect(
      await screen.findByRole('button', { name: /Can't check while offline/ })
    ).toBeInTheDocument();
    expect(pwa.checkForPwaUpdateResult).not.toHaveBeenCalled();
  });

  it('keeps keyboard focus on the same button through a slow retry and an update', async () => {
    renderOpen();
    const button = await screen.findByRole('button', { name: /Check again/ });
    button.focus();
    let finish: (v: string) => void = () => {};
    pwa.checkForPwaUpdateResult.mockReturnValue(new Promise(r => (finish = r)));
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByText('Checking…')).toBeInTheDocument();
    expect(button).toHaveFocus();
    await act(async () => finish('available'));
    expect(await screen.findByText('Update Now')).toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('says it is offline instead of spinning when Update Now is tapped offline', async () => {
    pwa.checkForPwaUpdateResult.mockResolvedValue('available');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValueOnce(true).mockReturnValue(false);
    renderOpen();
    await userEvent.click(await screen.findByText('Update Now'));
    expect(
      await screen.findByRole('button', { name: /Can't check while offline/ })
    ).toBeInTheDocument();
    expect(pwa.applyPwaUpdate).not.toHaveBeenCalled();
  });
});
