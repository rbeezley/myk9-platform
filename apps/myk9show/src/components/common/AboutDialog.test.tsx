import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import { AboutDialog } from './AboutDialog';

const pwa = vi.hoisted(() => ({
  checkForPwaUpdate: vi.fn(),
  applyPwaUpdate: vi.fn(),
  onUpdateAvailable: vi.fn(() => () => {}),
}));
vi.mock('@/services/pwa/pwaUpdate', () => pwa);

const renderOpen = () => render(<AboutDialog open onOpenChange={() => {}} />);

describe('AboutDialog update check', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pwa.onUpdateAvailable.mockReturnValue(() => {});
    pwa.checkForPwaUpdate.mockResolvedValue(false);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('checks automatically on open and keeps "up to date" on screen', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderOpen();
    expect(await screen.findByText("You're up to date")).toBeInTheDocument();
    expect(pwa.checkForPwaUpdate).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(screen.getByText("You're up to date")).toBeInTheDocument();
    expect(screen.queryByText('Check for updates')).not.toBeInTheDocument();
  });

  it('offers Update Now when the automatic check finds an update', async () => {
    pwa.checkForPwaUpdate.mockResolvedValue(true);
    renderOpen();
    expect(await screen.findByText('Update Now')).toBeInTheDocument();
  });

  it('lets the user check again', async () => {
    renderOpen();
    await screen.findByText("You're up to date");
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(pwa.checkForPwaUpdate).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("You're up to date")).toBeInTheDocument();
  });

  it('does not claim "up to date" while offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    renderOpen();
    expect(await screen.findByText("Can't check while offline")).toBeInTheDocument();
    expect(pwa.checkForPwaUpdate).not.toHaveBeenCalled();
  });
});
