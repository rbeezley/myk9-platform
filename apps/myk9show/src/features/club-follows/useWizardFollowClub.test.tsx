import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  render,
  renderHook,
  screen,
  waitFor,
  userEvent,
  act,
  createTestQueryClient,
} from '@/test/utils/testUtils';
import { FollowClubOption } from './FollowClubOption';
import { FOLLOW_TICK_WAIT_MS, useWizardFollowClub } from './useWizardFollowClub';
import * as api from './clubFollowApi';

vi.mock('./clubFollowApi', async importOriginal => ({
  ...(await importOriginal<typeof import('./clubFollowApi')>()),
  fetchClubFollowState: vi.fn(),
  followClub: vi.fn(),
  recordClubFollowIntent: vi.fn(),
}));

const viewer = vi.hoisted(() => ({ isSignedIn: true }));
vi.mock('@/hooks/useDirectoryViewer', () => ({
  useDirectoryViewer: () => ({
    isGuest: !viewer.isSignedIn,
    isSignedIn: viewer.isSignedIn,
    authLoading: false,
    principalKey: 'p',
  }),
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={createTestQueryClient()}>{children}</QueryClientProvider>
);

beforeEach(() => {
  vi.clearAllMocks();
  viewer.isSignedIn = true;
  vi.mocked(api.fetchClubFollowState).mockResolvedValue({ enabled: true, following: false });
  vi.mocked(api.followClub).mockResolvedValue();
  vi.mocked(api.recordClubFollowIntent).mockResolvedValue();
});

describe('useWizardFollowClub', () => {
  const hook = (enabled = true) =>
    renderHook(() => useWizardFollowClub({ clubId: 'c1', showId: 's1', enabled }), { wrapper });

  it('is pre-ticked and sends her tick for the show when she submits, never following itself', async () => {
    const { result } = hook();
    await waitFor(() => expect(result.current.visible).toBe(true));
    expect(result.current.checked).toBe(true);
    await act(async () => {
      await result.current.record();
    });
    expect(api.recordClubFollowIntent).toHaveBeenCalledWith('s1', true);
    expect(api.followClub).not.toHaveBeenCalled();
  });

  it('refreshes the club follow queries when she leaves the page after sending her tick', async () => {
    const client = createTestQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { result, unmount } = renderHook(
      () => useWizardFollowClub({ clubId: 'c1', showId: 's1', enabled: true }),
      {
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      }
    );
    await waitFor(() => expect(result.current.visible).toBe(true));
    unmount();
    expect(spy).not.toHaveBeenCalled();

    const second = renderHook(
      () => useWizardFollowClub({ clubId: 'c1', showId: 's1', enabled: true }),
      {
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      }
    );
    await waitFor(() => expect(second.result.current.visible).toBe(true));
    await act(async () => {
      await second.result.current.record();
    });
    second.unmount();
    expect(spy).toHaveBeenCalledWith({ queryKey: ['club-follow'] });
  });

  it('sends an untick as off, so the server follows nothing', async () => {
    const { result } = hook();
    await waitFor(() => expect(result.current.visible).toBe(true));
    act(() => result.current.setChecked(false));
    await act(async () => {
      await result.current.record();
    });
    expect(api.recordClubFollowIntent).toHaveBeenCalledWith('s1', false);
  });

  it.each([
    ['the club turned following off', { enabled: false, following: false }],
    ['she already follows it', { enabled: true, following: true }],
  ])('hides the box and sends nothing when %s', async (_label, state) => {
    vi.mocked(api.fetchClubFollowState).mockResolvedValue(state);
    const { result } = hook();
    await waitFor(() => expect(api.fetchClubFollowState).toHaveBeenCalled());
    await act(async () => {
      await result.current.record();
    });
    expect(result.current.visible).toBe(false);
    expect(api.recordClubFollowIntent).not.toHaveBeenCalled();
  });

  it('never asks for staff keying an entry or a signed-out visitor', async () => {
    const { result } = hook(false);
    viewer.isSignedIn = false;
    const second = hook();
    await act(async () => {
      await result.current.record();
      await second.result.current.record();
    });
    expect(api.fetchClubFollowState).not.toHaveBeenCalled();
    expect(api.recordClubFollowIntent).not.toHaveBeenCalled();
  });

  it('a failed or stuck tick never throws and never holds the entry for long', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { result } = hook();
      await waitFor(() => expect(result.current.visible).toBe(true));
      vi.mocked(api.recordClubFollowIntent).mockRejectedValueOnce(new Error('offline'));
      await act(async () => {
        await expect(result.current.record()).resolves.toBeUndefined();
      });
      vi.mocked(api.recordClubFollowIntent).mockReturnValueOnce(new Promise<void>(() => {}));
      let done = false;
      const pending = act(async () => {
        await result.current.record();
        done = true;
      });
      await vi.advanceTimersByTimeAsync(FOLLOW_TICK_WAIT_MS + 50);
      await pending;
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('FollowClubOption', () => {
  it('shows the ticked box with the plain promise, and unticking reaches the hook', async () => {
    const Harness: React.FC = () => {
      const follow = useWizardFollowClub({ clubId: 'c1', showId: 's1', enabled: true });
      return <FollowClubOption follow={follow} clubName="Heartland Scent Work Club" />;
    };
    render(<Harness />);
    const box = await screen.findByRole('checkbox', { name: /follow this club for new trials/i });
    expect(box).toBeChecked();
    expect(screen.getByText(/every email has a link to stop/i)).toBeInTheDocument();
    await userEvent.click(box);
    expect(box).not.toBeChecked();
  });
});
