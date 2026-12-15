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
import { useWizardFollowClub } from './useWizardFollowClub';
import * as api from './clubFollowApi';

vi.mock('./clubFollowApi', async importOriginal => ({
  ...(await importOriginal<typeof import('./clubFollowApi')>()),
  fetchClubFollowState: vi.fn(),
  followClub: vi.fn(),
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
});

describe('useWizardFollowClub', () => {
  it('is pre-ticked and follows the club when she submits', async () => {
    const { result } = renderHook(() => useWizardFollowClub({ clubId: 'c1', enabled: true }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.visible).toBe(true));
    expect(result.current.checked).toBe(true);
    await act(async () => {
      await result.current.record();
    });
    expect(api.followClub).toHaveBeenCalledWith('c1');
  });

  it('follows nothing when she unticks the box', async () => {
    const { result } = renderHook(() => useWizardFollowClub({ clubId: 'c1', enabled: true }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.visible).toBe(true));
    act(() => result.current.setChecked(false));
    await act(async () => {
      await result.current.record();
    });
    expect(api.followClub).not.toHaveBeenCalled();
  });

  it.each([
    ['the club turned following off', { enabled: false, following: false }],
    ['she already follows it', { enabled: true, following: true }],
  ])('hides the box and follows nothing when %s', async (_label, state) => {
    vi.mocked(api.fetchClubFollowState).mockResolvedValue(state);
    const { result } = renderHook(() => useWizardFollowClub({ clubId: 'c1', enabled: true }), {
      wrapper,
    });
    await waitFor(() => expect(api.fetchClubFollowState).toHaveBeenCalled());
    await act(async () => {
      await result.current.record();
    });
    expect(result.current.visible).toBe(false);
    expect(api.followClub).not.toHaveBeenCalled();
  });

  it('never asks for staff keying an entry or a signed-out visitor', async () => {
    const { result } = renderHook(() => useWizardFollowClub({ clubId: 'c1', enabled: false }), {
      wrapper,
    });
    viewer.isSignedIn = false;
    const second = renderHook(() => useWizardFollowClub({ clubId: 'c1', enabled: true }), {
      wrapper,
    });
    await act(async () => {
      await result.current.record();
      await second.result.current.record();
    });
    expect(api.fetchClubFollowState).not.toHaveBeenCalled();
    expect(api.followClub).not.toHaveBeenCalled();
  });

  it('a failed follow never throws, so the entry still goes through', async () => {
    vi.mocked(api.followClub).mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useWizardFollowClub({ clubId: 'c1', enabled: true }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.visible).toBe(true));
    await act(async () => {
      await expect(result.current.record()).resolves.toBeUndefined();
    });
  });
});

describe('FollowClubOption', () => {
  it('shows the ticked box with the plain promise, and unticking reaches the hook', async () => {
    const Harness: React.FC = () => {
      const follow = useWizardFollowClub({ clubId: 'c1', enabled: true });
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
