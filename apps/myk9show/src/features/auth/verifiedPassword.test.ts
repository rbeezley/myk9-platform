import { afterEach, describe, expect, it, vi } from 'vitest';
import { isLinkStillOpen, setVerifiedPassword } from './verifiedPassword';

const respond = (status: number, body: unknown) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe('setVerifiedPassword', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('writes with the verified token, not whoever is signed in', async () => {
    const fetchSpy = respond(200, {});
    await setVerifiedPassword('verified-token', 'a-long-password');
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\/auth\/v1\/user$/),
      expect.objectContaining({
        method: 'PUT',
        headers: expect.objectContaining({ Authorization: 'Bearer verified-token' }),
        body: JSON.stringify({ password: 'a-long-password' }),
        // A save that never answers would hold off the sign-out at the end of the window.
        signal: expect.any(AbortSignal),
      })
    );
  });

  it('reports the server error code', async () => {
    respond(422, { error_code: 'same_password' });
    await expect(setVerifiedPassword('t', 'p')).rejects.toEqual({
      status: 422,
      code: 'same_password',
    });
  });

  it('reports no connection as status 0', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    await expect(setVerifiedPassword('t', 'p')).rejects.toEqual({ status: 0 });
  });
});

describe('isLinkStillOpen', () => {
  it('lasts 15 minutes on the device clock, however wrong that clock is', () => {
    const wrongClock = Date.UTC(2001, 0, 1);
    expect(isLinkStillOpen({ verifiedAt: wrongClock }, wrongClock + 14 * 60_000)).toBe(true);
    expect(isLinkStillOpen({ verifiedAt: wrongClock }, wrongClock + 16 * 60_000)).toBe(false);
    expect(isLinkStillOpen({}, wrongClock)).toBe(false);
  });
});
