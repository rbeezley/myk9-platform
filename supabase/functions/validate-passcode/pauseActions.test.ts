import { describe, expect, it, vi } from 'vitest';

import { handlePauseAction, type PauseActionArgs } from './pauseActions';

const status = { paused: true, scope: 'network', retry_after_seconds: 600, lifts_left: 2 };

function args(overrides: Partial<PauseActionArgs> = {}): PauseActionArgs {
  return {
    action: 'lift-pause',
    showId: 'show-1',
    network: '203.0.113.10',
    getUserId: async () => 'user-1',
    canManage: async () => ({ data: true, error: null }),
    serviceRpc: vi.fn(async (name: string) =>
      name === 'lift_passcode_pause'
        ? { data: 'lifted', error: null }
        : { data: [status], error: null }
    ),
    logError: vi.fn(),
    ...overrides,
  };
}

describe('handlePauseAction', () => {
  it('lifts for the show, from the caller network and as the caller', async () => {
    const input = args();

    const response = await handlePauseAction(input);

    expect(input.serviceRpc).toHaveBeenCalledWith('lift_passcode_pause', {
      p_show_id: 'show-1',
      p_network: '203.0.113.10',
      p_user_id: 'user-1',
    });
    expect(response).toEqual({
      status: 200,
      body: {
        paused: true,
        scope: 'network',
        retryAfterSeconds: 600,
        liftsLeft: 2,
        result: 'lifted',
      },
    });
  });

  it('only reads for a status request', async () => {
    const input = args({ action: 'pause-status' });

    await handlePauseAction(input);

    expect(input.serviceRpc).toHaveBeenCalledTimes(1);
    expect(input.serviceRpc).toHaveBeenCalledWith('passcode_pause_status', {
      p_show_id: 'show-1',
      p_network: '203.0.113.10',
    });
  });

  it.each([
    ['a signed-out or anonymous caller', { getUserId: async () => null }, 401],
    [
      'a caller who may not manage the show',
      { canManage: async () => ({ data: false, error: null }) },
      403,
    ],
    [
      'a failed permission check',
      { canManage: async () => ({ data: null, error: { message: 'down' } }) },
      500,
    ],
    ['a missing show', { showId: undefined }, 400],
  ])('refuses %s without touching attempts', async (_label, overrides, code) => {
    const input = args(overrides);

    expect((await handlePauseAction(input)).status).toBe(code);
    expect(input.serviceRpc).not.toHaveBeenCalled();
  });
});
