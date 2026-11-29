// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import {
  endpointHostForLog,
  isPushEndpointRefused,
  PushEndpointRefusedError,
  sendGuardedNotification,
} from './pushSend.ts';

const keys = { p256dh: 'p', auth: 'a' };

describe('sendGuardedNotification', () => {
  it('sends to an allowed push service with the payload and options untouched', async () => {
    const sendNotification = vi.fn().mockResolvedValue({ statusCode: 201 });
    const endpoint = 'https://fcm.googleapis.com/fcm/send/abc';

    await sendGuardedNotification({ sendNotification }, { endpoint, keys }, 'body', {
      timeout: 5,
    });

    expect(sendNotification).toHaveBeenCalledWith({ endpoint, keys }, 'body', { timeout: 5 });
  });

  it('hands the transport the canonical URL that passed the check, not the stored string', async () => {
    const sendNotification = vi.fn().mockResolvedValue({ statusCode: 201 });
    // WHATWG URL lowercases the host and resolves the dot segment; a legacy parser given
    // the raw string could derive a different authority.
    const stored = 'https://FCM.googleapis.com/fcm/./send/abc';

    await sendGuardedNotification({ sendNotification }, { endpoint: stored, keys }, 'body');

    expect(sendNotification).toHaveBeenCalledWith(
      { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys },
      'body',
      undefined
    );
  });

  it('refuses an endpoint that is not a URL, with no request', async () => {
    const sendNotification = vi.fn();
    await expect(
      sendGuardedNotification({ sendNotification }, { endpoint: 'not a url', keys }, 'body')
    ).rejects.toBeInstanceOf(PushEndpointRefusedError);
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it('makes no request to a host outside the allowlist and rejects with host-only text', async () => {
    const sendNotification = vi.fn();
    const endpoint = 'https://169.254.169.254/latest/meta-data?secret=1';

    const failure = await sendGuardedNotification(
      { sendNotification },
      { endpoint, keys },
      'body'
    ).catch((err: unknown) => err);

    expect(sendNotification).not.toHaveBeenCalled();
    expect(isPushEndpointRefused(failure)).toBe(true);
    expect((failure as PushEndpointRefusedError).message).toBe(
      'push endpoint host not allowed: 169.254.169.254'
    );
    expect((failure as PushEndpointRefusedError).message).not.toContain('secret');
    expect((failure as { statusCode?: number }).statusCode).toBeUndefined();
  });

  it('logs only the host of an endpoint, and a placeholder for garbage', () => {
    expect(endpointHostForLog('https://evil.test/path?token=abc')).toBe('evil.test');
    expect(endpointHostForLog('not a url token=abc')).toBe('unparseable');
  });
});
