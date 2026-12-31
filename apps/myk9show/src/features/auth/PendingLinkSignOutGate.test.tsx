import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { testJwt } from '@/features/step-up/stepUpTestTokens';
import { deriveDefaultAuthStorageKey } from '@/services/database/persistedAuthUserId';
import { startPendingLink } from './pendingLinkSignIn';
import { PendingLinkSignOutGate } from './PendingLinkSignOutGate';

const mockGetSession = vi.fn();
const mockSignOut = vi.fn();

vi.mock('@/lib/supabase', () => ({
  supabase: { auth: { getSession: () => mockGetSession() } },
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ signOut: mockSignOut }),
}));

const token = (sessionId: string) => testJwt('u1', 10, '', 'otp', sessionId);
const storageKey = deriveDefaultAuthStorageKey(import.meta.env.VITE_SUPABASE_URL || '');
const open = (storedSession: string, minutesAgo: number) => {
  window.localStorage.setItem(storageKey, JSON.stringify({ access_token: token(storedSession) }));
  startPendingLink({
    sessionId: 's-link',
    verifiedAt: Date.now() - minutesAgo * 60_000,
    screen: '/reset-password',
  });
  return render(
    <PendingLinkSignOutGate>
      <p>Account page</p>
    </PendingLinkSignOutGate>
  );
};

describe('PendingLinkSignOutGate', () => {
  beforeEach(() => {
    window.localStorage.clear();
    // Offline with an expired token: auth-js takes tens of seconds to answer.
    mockGetSession.mockReset().mockReturnValue(new Promise(() => {}));
    mockSignOut.mockReset();
  });
  afterEach(() => {
    window.localStorage.clear();
  });

  // MYK9-3843: the account must not stay on screen while sign-out is still working.
  it('takes the app off screen at once when the stored link sign-in has run out', async () => {
    open('s-link', 16);
    await act(async () => {});
    expect(screen.queryByText('Account page')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Signing you out');
  });

  it.each([
    ['the link is still open', 's-link', 1],
    ['another sign-in is stored', 's-other', 16],
  ])('leaves the app alone while %s', async (_when, stored, minutesAgo) => {
    open(stored, minutesAgo);
    await act(async () => {});
    expect(screen.getByText('Account page')).toBeVisible();
  });
});
