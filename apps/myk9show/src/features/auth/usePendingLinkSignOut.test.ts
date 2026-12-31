import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { testJwt } from '@/features/step-up/stepUpTestTokens';
import { deriveDefaultAuthStorageKey } from '@/services/database/persistedAuthUserId';
import {
  clearPendingLink,
  expirePendingLink,
  holdPendingLink,
  readPendingLink,
  releasePendingLink,
  startPendingLink,
} from './pendingLinkSignIn';
import { usePendingLinkSignOut } from './usePendingLinkSignOut';

const mockGetSession = vi.fn();
const mockSignOut = vi.fn();

vi.mock('@/lib/supabase', () => ({
  supabase: { auth: { getSession: () => mockGetSession() } },
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ signOut: mockSignOut }),
}));

const tokenOf = (sessionId: string) => testJwt('u1', 10, '', 'otp', sessionId);
const sessionOf = (sessionId: string) => ({
  data: { session: { access_token: tokenOf(sessionId) } },
});
const storageKey = deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || '');
const start = (minutesAgo = 0) =>
  startPendingLink({
    sessionId: 's-link',
    verifiedAt: Date.now() - minutesAgo * 60_000,
    screen: '/reset-password',
  });
const tick = (ms = 1_000) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('usePendingLinkSignOut', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    mockGetSession.mockReset().mockResolvedValue(sessionOf('s-link'));
    mockSignOut.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const expectSignedOutOnce = () => {
    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(mockSignOut).toHaveBeenCalledWith('/reset-password', {
      thisDeviceOnly: true,
      stillWanted: expect.any(Function),
    });
    expect(readPendingLink()).toBeNull();
  };

  it('signs out when the window passes, wherever in the app they are', async () => {
    start();
    renderHook(usePendingLinkSignOut);
    await tick(14 * 60_000);
    expect(mockSignOut).not.toHaveBeenCalled();

    await tick(2 * 60_000);
    expectSignedOutOnce();
  });

  it('signs out at once when the app is opened after the window', async () => {
    start(16);
    renderHook(usePendingLinkSignOut);
    await tick(0);
    expectSignedOutOnce();
  });

  it('leaves a later sign-in alone and forgets the old link', async () => {
    mockGetSession.mockResolvedValue(sessionOf('s-later'));
    start(16);
    renderHook(usePendingLinkSignOut);
    await tick();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(readPendingLink()).toBeNull();
  });

  // Woken offline past the token's expiry, auth-js answers null but keeps the sign-in stored.
  it('signs out when only the stored sign-in can be read', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } });
    window.localStorage.setItem(storageKey, JSON.stringify({ access_token: tokenOf('s-link') }));
    start(16);
    renderHook(usePendingLinkSignOut);
    await tick(0);
    expectSignedOutOnce();
  });

  it('does nothing once a password was saved, in this tab or another', async () => {
    start(16);
    clearPendingLink('s-link');
    renderHook(usePendingLinkSignOut);
    await tick();
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it('waits for a save under way, then ends the sign-in if it failed', async () => {
    start(16);
    holdPendingLink('s-link', 35_000);
    renderHook(usePendingLinkSignOut);
    await tick(10_000);
    expect(mockSignOut).not.toHaveBeenCalled();

    releasePendingLink('s-link');
    await tick();
    expectSignedOutOnce();
  });

  it('treats a link the server called too old as run out', async () => {
    start();
    expirePendingLink('s-link');
    renderHook(usePendingLinkSignOut);
    await tick(0);
    expectSignedOutOnce();
  });

  // Signing out waits on push cleanup first; a link verified in that wait must survive.
  it('withdraws the sign-out if another sign-in has arrived by then', async () => {
    let wanted: boolean | undefined;
    mockSignOut.mockImplementation(
      async (_to, options: { stillWanted: () => Promise<boolean> }) => {
        mockGetSession.mockResolvedValue(sessionOf('s-later'));
        wanted = await options.stillWanted();
      }
    );
    start(16);
    renderHook(usePendingLinkSignOut);
    await tick(0);
    expect(wanted).toBe(false);
  });

  // Private or locked-down browsers: auth-js keeps the sign-in in memory, so the record must too.
  it('still signs out when the browser refuses storage', async () => {
    // The setup's stand-in storage is made of mocks, so they are what has to refuse.
    const calls = (['getItem', 'setItem', 'removeItem'] as const).map(name => {
      const mock = vi.mocked(window.localStorage[name]);
      const original = mock.getMockImplementation();
      mock.mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError');
      });
      return () => mock.mockImplementation(original as never);
    });
    try {
      start(16);
      renderHook(usePendingLinkSignOut);
      await tick(0);
      expectSignedOutOnce();
    } finally {
      calls.forEach(restore => restore());
    }
  });

  it('tries again when the sign-out fails', async () => {
    mockSignOut.mockRejectedValueOnce(new Error('nope'));
    start(16);
    renderHook(usePendingLinkSignOut);
    await tick(0);
    expect(readPendingLink()).not.toBeNull();

    await tick();
    expect(mockSignOut).toHaveBeenCalledTimes(2);
    expect(readPendingLink()).toBeNull();
  });
  // MYK9-3848: a new link opened after an old one ran out must get to verify first.
  describe('when the app loads on the link callback', () => {
    beforeEach(() => {
      window.history.replaceState({}, '', '/auth/callback?token_hash=new&type=recovery');
    });
    afterEach(() => {
      window.history.replaceState({}, '', '/');
    });

    it('stands back while the new link is verified, and leaves its sign-in alone', async () => {
      start(16);
      renderHook(usePendingLinkSignOut);
      await tick(10_000);
      expect(mockSignOut).not.toHaveBeenCalled();

      mockGetSession.mockResolvedValue(sessionOf('s-new'));
      startPendingLink({
        sessionId: 's-new',
        verifiedAt: Date.now(),
        screen: '/reset-password',
      });
      window.history.replaceState({}, '', '/reset-password');
      await tick(60_000);
      expect(mockSignOut).not.toHaveBeenCalled();
      expect(readPendingLink()?.sessionId).toBe('s-new');
    });

    it('still ends the old sign-in when the link fails and the page stays there', async () => {
      start(16);
      renderHook(usePendingLinkSignOut);
      await tick(29_000);
      expect(mockSignOut).not.toHaveBeenCalled();

      await tick(1_000);
      expectSignedOutOnce();
    });

    it('ends the old sign-in without taking them off the screen they chose', async () => {
      start(16);
      renderHook(usePendingLinkSignOut);
      await tick(5_000);
      window.history.replaceState({}, '', '/sign-up?resend=1');
      await tick();
      expect(mockSignOut).toHaveBeenCalledWith('/sign-up?resend=1', {
        thisDeviceOnly: true,
        stillWanted: expect.any(Function),
      });
      expect(readPendingLink()).toBeNull();
    });

    it('still returns to the password screen when the new link itself runs out', async () => {
      renderHook(usePendingLinkSignOut);
      start();
      window.history.replaceState({}, '', '/dogs');
      await tick(16 * 60_000);
      expectSignedOutOnce();
    });
  });
});
