import { describe, expect, it, vi } from 'vitest';

import { handlePauseAction, type PauseActionArgs } from './pauseActions';

const status = { paused: true, retry_after_seconds: 600, lifts_left: 2 };
const brake = { brake_on: true, retry_after_seconds: 7200, can_open: true };

function args(overrides: Partial<PauseActionArgs> = {}): PauseActionArgs {
  return {
    action: 'lift-pause',
    showId: 'show-1',
    network: '203.0.113.10',
    getUserId: async () => 'user-1',
    canManage: async () => ({ data: true, error: null }),
    serviceRpc: vi.fn(async (name: string) => {
      if (name === 'lift_passcode_pause') return { data: 'lifted', error: null };
      if (name === 'open_passcode_connection') return { data: 'opened', error: null };
      if (name === 'passcode_brake_status') return { data: [brake], error: null };
      return { data: [status], error: null };
    }),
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
        retryAfterSeconds: 600,
        liftsLeft: 2,
        brakeOn: true,
        brakeCanOpen: true,
        result: 'lifted',
      },
    });
  });

  it('only reads for a status request', async () => {
    const input = args({ action: 'pause-status' });

    await handlePauseAction(input);

    expect(input.serviceRpc).toHaveBeenCalledTimes(2);
    expect(input.serviceRpc).toHaveBeenCalledWith('passcode_pause_status', {
      p_show_id: 'show-1',
      p_network: '203.0.113.10',
    });
    expect(input.serviceRpc).toHaveBeenCalledWith('passcode_brake_status', {
      p_show_id: 'show-1',
      p_network: '203.0.113.10',
    });
  });

  it('opens only the caller connection and never lifts for it', async () => {
    const input = args({ action: 'open-connection' });

    const response = await handlePauseAction(input);

    expect(input.serviceRpc).toHaveBeenCalledWith('open_passcode_connection', {
      p_show_id: 'show-1',
      p_network: '203.0.113.10',
      p_user_id: 'user-1',
    });
    expect(input.serviceRpc).not.toHaveBeenCalledWith('lift_passcode_pause', expect.anything());
    expect(response.body).toMatchObject({ result: 'opened' });
  });

  it('fails closed when the brake status cannot be read', async () => {
    const input = args({
      action: 'pause-status',
      serviceRpc: vi.fn(async (name: string) =>
        name === 'passcode_brake_status'
          ? { data: null, error: { message: 'down' } }
          : { data: [status], error: null }
      ),
    });

    expect((await handlePauseAction(input)).status).toBe(500);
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
