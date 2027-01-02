import { describe, expect, it, vi } from 'vitest';

import { attemptSignIn, blockedMessage, parseDeviceId } from './signInGate';

const row = {
  outcome: 'blocked',
  show_id: null,
  role: null,
  passcode_generation: null,
  person_id: null,
  blocked_scope: 'network',
  retry_after_seconds: 600,
  remaining_attempts: 0,
};

function run(result: { data: unknown; error: unknown }) {
  const persistAlert = vi.fn().mockResolvedValue(undefined);
  const logError = vi.fn();
  const gate = attemptSignIn({
    network: '203.0.113.10',
    letter: 'j',
    attempt: async () => result,
    persistAlert,
    logError,
    now: () => new Date('2026-12-23T12:00:00Z'),
  });
  return { gate, persistAlert };
}

const paused = (scope: 'device' | 'network' | 'platform') => ({
  kind: 'response',
  status: 429,
  body: {
    error: 'rate_limited',
    message: blockedMessage(scope, 600),
    retry_after_seconds: 600,
    remaining_attempts: 0,
  },
});

describe('attemptSignIn', () => {
  it('answers a paused network with the true wait and raises an alert keyed by network and day', async () => {
    const { gate, persistAlert } = run({ data: [row], error: null });

    expect(await gate).toEqual(paused('network'));
    expect(persistAlert).toHaveBeenCalledWith(
      expect.objectContaining({ dedupe_key: 'passcode_network_paused:203.0.113.10:2026-12-23' })
    );
  });

  it('does not alert for one paused device', async () => {
    const { gate, persistAlert } = run({
      data: [{ ...row, blocked_scope: 'device' }],
      error: null,
    });

    expect(await gate).toEqual(paused('device'));
    expect(persistAlert).not.toHaveBeenCalled();
  });

  it('answers the site-wide brake with what works now and one alert per letter and day', async () => {
    const { gate, persistAlert } = run({
      data: [{ ...row, blocked_scope: 'platform', retry_after_seconds: 7200 }],
      error: null,
    });

    const response = await gate;
    expect(response).toMatchObject({
      kind: 'response',
      status: 429,
      body: { error: 'rate_limited', message: blockedMessage('platform', 7200) },
    });
    expect(persistAlert).toHaveBeenCalledTimes(1);
    expect(persistAlert).toHaveBeenCalledWith({
      source: 'validate-passcode',
      severity: 'error',
      title: 'Passcode sign-in brake is on',
      detail: { letter: 'j', retry_after_seconds: 7200 },
      dedupe_key: 'passcode_brake:j:2026-12-23',
    });
  });

  it('passes a checked attempt through', async () => {
    const attempt = { ...row, outcome: 'invalid', blocked_scope: null, retry_after_seconds: 0 };
    const { gate, persistAlert } = run({ data: [attempt], error: null });

    expect(await gate).toEqual({ kind: 'attempt', attempt });
    expect(persistAlert).not.toHaveBeenCalled();
  });

  it('fails closed when the call rejects and the alert cannot be saved', async () => {
    const logError = vi.fn();

    const result = await attemptSignIn({
      network: '203.0.113.10',
      letter: 'j',
      attempt: async () => {
        throw new Error('connection reset');
      },
      persistAlert: async () => {
        throw new Error('alerts down');
      },
      logError,
    });

    expect(result).toEqual({
      kind: 'response',
      status: 503,
      body: {
        error: 'rate_limit_unavailable',
        message: 'Passcode validation is temporarily unavailable. Please try again.',
      },
    });
    expect(logError.mock.calls).toEqual([
      ['Passcode sign-in check unavailable', new Error('connection reset')],
      ['Failed to persist passcode sign-in alert', new Error('alerts down')],
    ]);
  });

  it('alerts with the component and network only, never the code', async () => {
    const { gate, persistAlert } = run({ data: null, error: { message: 'down' } });
    await gate;

    expect(persistAlert).toHaveBeenCalledWith({
      source: 'validate-passcode',
      severity: 'error',
      title: 'Passcode sign-in check unavailable',
      detail: { component: 'attempt_passcode_sign_in', network: '203.0.113.10' },
      dedupe_key: 'attempt_passcode_sign_in:203.0.113.10',
    });
  });

  it.each([
    ['an error', { data: null, error: { message: 'down' } }],
    ['no row', { data: [], error: null }],
    ['an unknown outcome', { data: [{ ...row, outcome: 'maybe' }], error: null }],
  ])('fails closed on %s', async (_label, result) => {
    const { gate, persistAlert } = run(result);

    expect(await gate).toMatchObject({ kind: 'response', status: 503 });
    expect(persistAlert).toHaveBeenCalledTimes(1);
  });
});

describe('blockedMessage', () => {
  it.each([
    [30, '1 minute'],
    [600, '10 minutes'],
    [23 * 3600, '23 hours'],
    [121 * 60, '2 hours 1 minute'],
  ])('states a wait of %i seconds as %s', (seconds, wait) => {
    expect(blockedMessage('device', seconds)).toContain(wait);
  });

  it('tells a braked phone what to do instead of a wait', () => {
    const message = blockedMessage('platform', 7200);
    expect(message).toContain('Join the Wi-Fi the show staff use');
    expect(message).not.toContain('secretary');
    expect(message).not.toMatch(/hour|minute/);
  });
});

describe('parseDeviceId', () => {
  it('accepts only a UUID', () => {
    expect(parseDeviceId('6F1C2A34-1111-4222-8333-444455556666')).toBe(
      '6f1c2a34-1111-4222-8333-444455556666'
    );
    expect(parseDeviceId('x'.repeat(500))).toBeNull();
    expect(parseDeviceId(undefined)).toBeNull();
  });
});
