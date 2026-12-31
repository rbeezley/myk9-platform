import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockSupabase } from '@/test/mocks/supabase';
import {
  changePassword,
  PASSWORD_NONCE_SENT,
  PASSWORD_STEP_UP_CANCELLED,
  PasswordNonceRequired,
} from './passwordChange';
import { registerStepUpHost, resetStepUpStore, settleStepUp, useStepUpStore } from './stepUpStore';
import { testJwt } from './stepUpTestTokens';
import { readPendingLink, startPendingLink } from '@/features/auth/pendingLinkSignIn';

const USER = 'auth-user-1';

function sessionWith(token: string) {
  mockSupabase.auth.getSession.mockResolvedValue({
    data: { session: { access_token: token, user: { id: USER } } },
    error: null,
  });
}

describe('changePassword (MYK9-1208)', () => {
  beforeEach(() => {
    resetStepUpStore();
    mockSupabase.auth.updateUser.mockReset();
    mockSupabase.auth.updateUser.mockResolvedValue({ data: { user: null }, error: null });
    mockSupabase.auth.reauthenticate.mockReset();
    mockSupabase.auth.reauthenticate.mockResolvedValue({ data: {}, error: null });
    registerStepUpHost(async () => ({ userId: USER, email: 'a@example.com', hasPassword: true }));
  });

  it('a stale session asks for the password first, then changes it', async () => {
    sessionWith(testJwt(USER, 3_600, 'stale'));
    const change = changePassword('new-password-1');

    await vi.waitFor(() => expect(useStepUpStore.getState().account).not.toBeNull());
    expect(mockSupabase.auth.updateUser).not.toHaveBeenCalled();
    settleStepUp(testJwt(USER, 1, 'fresh'));

    await change;
    expect(mockSupabase.auth.updateUser).toHaveBeenCalledWith({ password: 'new-password-1' });
  });

  it('cancelling the prompt changes nothing', async () => {
    sessionWith(testJwt(USER, 3_600, 'stale'));
    const change = changePassword('new-password-1');
    await vi.waitFor(() => expect(useStepUpStore.getState().account).not.toBeNull());
    settleStepUp(null);

    await expect(change).rejects.toThrow(PASSWORD_STEP_UP_CANCELLED);
    expect(mockSupabase.auth.updateUser).not.toHaveBeenCalled();
  });

  it('a fresh confirmation goes straight through, with no prompt', async () => {
    sessionWith(testJwt(USER, 10, 'fresh'));
    await changePassword('new-password-1');
    expect(useStepUpStore.getState().promptId).toBe(0);
    expect(mockSupabase.auth.updateUser).toHaveBeenCalledWith({ password: 'new-password-1' });
  });

  it('a recovery-link session still has to confirm on the account page', async () => {
    sessionWith(testJwt(USER, 120, 'recovery', 'recovery'));
    const change = changePassword('new-password-1');
    await vi.waitFor(() => expect(useStepUpStore.getState().account).not.toBeNull());
    settleStepUp(null);

    await expect(change).rejects.toThrow(PASSWORD_STEP_UP_CANCELLED);
    expect(mockSupabase.auth.updateUser).not.toHaveBeenCalled();
  });

  it('when GoTrue wants the emailed code, sends it, then retries with the nonce', async () => {
    sessionWith(testJwt(USER, 10, 'fresh'));
    mockSupabase.auth.updateUser.mockResolvedValueOnce({
      data: { user: null },
      error: {
        status: 400,
        code: 'reauthentication_needed',
        message: 'Password update requires reauthentication',
      },
    });

    const first = changePassword('new-password-1');
    await expect(first).rejects.toBeInstanceOf(PasswordNonceRequired);
    await expect(first).rejects.toThrow(PASSWORD_NONCE_SENT);
    expect(mockSupabase.auth.reauthenticate).toHaveBeenCalledTimes(1);

    await changePassword('new-password-1', { nonce: '654 321' });
    expect(mockSupabase.auth.updateUser).toHaveBeenLastCalledWith({
      password: 'new-password-1',
      nonce: '654321',
    });
  });

  // MYK9-1815: both password pages show this error's message as it is.
  it.each([
    ['same_password', 422, 'That is the password you already have. Choose a different one.'],
    ['unexpected_failure', 500, 'We could not change your password. Please try again.'],
  ])(
    "a refused change (%s) is thrown in plain words, not the provider's",
    async (code, status, copy) => {
      sessionWith(testJwt(USER, 10, 'fresh'));
      mockSupabase.auth.updateUser.mockResolvedValueOnce({
        data: { user: null },
        error: { status, code, message: 'provider text that must never show' },
      });

      await expect(changePassword('new-password-1')).rejects.toThrow(copy);
    }
  );

  it('a code email that cannot be sent is reported in plain words', async () => {
    sessionWith(testJwt(USER, 10, 'fresh'));
    mockSupabase.auth.updateUser.mockResolvedValueOnce({
      data: { user: null },
      error: { status: 400, code: 'reauthentication_needed', message: 'requires reauthentication' },
    });
    mockSupabase.auth.reauthenticate.mockResolvedValueOnce({
      data: {},
      error: { status: 429, code: 'over_email_send_rate_limit', message: 'rate limit' },
    });

    await expect(changePassword('new-password-1')).rejects.toThrow(
      'Too many tries. Wait a minute, then try again.'
    );
  });
});

// MYK9-3840: a password saved here settles this sign-in's link, never another tab's.
describe('changePassword and a recorded link sign-in', () => {
  it.each([
    ['its own', 's-mine', null],
    ["another sign-in's", 's-other', 's-other'],
  ])('leaves what is right of %s record', async (_whose, recorded, left) => {
    mockSupabase.auth.getSession.mockResolvedValue({
      data: { session: { access_token: testJwt('u1', 10, '', 'otp', 's-mine') } },
      error: null,
    });
    mockSupabase.auth.updateUser.mockResolvedValue({ data: {}, error: null });
    startPendingLink({ sessionId: recorded, verifiedAt: Date.now(), screen: '/reset-password' });

    await changePassword('a-long-password', { nonce: '123456' });

    expect(readPendingLink()?.sessionId ?? null).toBe(left);
  });
});
