import { describe, expect, it, vi } from 'vitest';
import {
  MAX_SETUP_ATTEMPTS,
  MIN_BARRIER_SLACK_AFTER_RETRY_MS,
  STARTUP_STAGGER_STEP_MS,
  isTransientSetupFailure,
  runSetupWithBoundedRetry,
  startupSlotDelayMs,
  STARTUP_SLOT_ORIGIN_BEFORE_BARRIER_MS,
} from './loadStartupStagger';
import { DISTRIBUTED_G9_SHARD_COUNT } from './loadShard';

describe('startupSlotDelayMs', () => {
  const startAt = 60 * 60_000;

  it('anchors each shard to a slot before the barrier', () => {
    const origin = startAt - STARTUP_SLOT_ORIGIN_BEFORE_BARRIER_MS;
    expect(startupSlotDelayMs(0, startAt, origin - 1_000)).toBe(1_000);
    expect(startupSlotDelayMs(3, startAt, origin)).toBe(3 * STARTUP_STAGGER_STEP_MS);
  });

  it('charges a late runner nothing once its slot has passed', () => {
    expect(startupSlotDelayMs(15, startAt, startAt - 60_000)).toBe(0);
  });

  it('keeps the last slot well before the barrier', () => {
    const lastSlot =
      STARTUP_SLOT_ORIGIN_BEFORE_BARRIER_MS -
      (DISTRIBUTED_G9_SHARD_COUNT - 1) * STARTUP_STAGGER_STEP_MS;
    expect(lastSlot).toBeGreaterThanOrEqual(10 * 60_000);
  });

  it('rejects an invalid shard index', () => {
    expect(() => startupSlotDelayMs(-1, startAt, 0)).toThrow('non-negative integer');
  });
});

describe('isTransientSetupFailure', () => {
  it.each([
    'Could not resolve manageable shows for a@b.c: Timed out acquiring connection from connection pool.',
    'Sign-in for a@b.c was REFUSED by the auth service [auth-rejected]: /auth/v1/token returned 504 within the 45000ms budget.',
    'Sign-in for a@b.c was REFUSED by the auth service [auth-rejected]: /auth/v1/token returned 500 within the 45000ms budget.',
    'Sign-in did not complete for a@b.c [auth-never-returned]: waited 45052ms of budget 45000ms',
    'Could not sign in a@b.c: Bad Gateway (HTTP 502)',
    'Could not resolve manageable shows for a@b.c: upstream request timeout (HTTP 504)',
  ])('retries the run 48369516674 startup signature: %s', message => {
    expect(isTransientSetupFailure(new Error(message))).toBe(true);
  });

  it.each([
    'Sign-in for a@b.c was REFUSED by the auth service [auth-rejected]: /auth/v1/token returned 429 within the budget.',
    'Could not sign in a@b.c: Invalid login credentials',
    'Could not sign in a@b.c: Request rate limit reached (HTTP 429)',
    'Could not sign in a@b.c: Invalid login credentials (HTTP 400)',
    'Staff credentials are not scoped to one show: x',
    'Sign-in did not complete [rejected]: banner shown',
  ])('never retries a service verdict about the credential: %s', message => {
    expect(isTransientSetupFailure(new Error(message))).toBe(false);
  });
});

describe('runSetupWithBoundedRetry', () => {
  const transient = () => new Error('x returned 504 within the 45000ms budget');
  const startAtMs = 100 * 60_000;

  function harness(nowMs: number) {
    const delay = vi.fn().mockResolvedValue(undefined);
    return {
      delay,
      log: vi.fn(),
      options: { startAtMs, now: () => nowMs, delay, random: () => 0, log: vi.fn() },
    };
  }

  it('returns the first success without delaying', async () => {
    const { options, delay } = harness(0);
    await expect(runSetupWithBoundedRetry('s', async () => 'ok', options)).resolves.toBe('ok');
    expect(delay).not.toHaveBeenCalled();
  });

  it('retries a transient failure after a jittered backoff, then succeeds', async () => {
    const { options, delay } = harness(0);
    const setup = vi.fn().mockRejectedValueOnce(transient()).mockResolvedValueOnce('ok');
    await expect(runSetupWithBoundedRetry('s', setup, options)).resolves.toBe('ok');
    expect(setup).toHaveBeenCalledTimes(2);
    expect(delay).toHaveBeenCalledWith(20_000);
    expect(options.log).toHaveBeenCalledWith(expect.stringContaining('attempt 1 failed'));
  });

  it('stops after the attempt cap and rethrows the last error', async () => {
    const { options } = harness(0);
    const setup = vi.fn().mockRejectedValue(transient());
    await expect(runSetupWithBoundedRetry('s', setup, options)).rejects.toThrow('504');
    expect(setup).toHaveBeenCalledTimes(MAX_SETUP_ATTEMPTS);
  });

  it('never retries a non-transient failure', async () => {
    const { options } = harness(0);
    const setup = vi.fn().mockRejectedValue(new Error('Invalid login credentials'));
    await expect(runSetupWithBoundedRetry('s', setup, options)).rejects.toThrow('Invalid');
    expect(setup).toHaveBeenCalledTimes(1);
  });

  it('does not retry when the barrier would be left without slack', async () => {
    const { options } = harness(startAtMs - MIN_BARRIER_SLACK_AFTER_RETRY_MS);
    const setup = vi.fn().mockRejectedValue(transient());
    await expect(runSetupWithBoundedRetry('s', setup, options)).rejects.toThrow('504');
    expect(setup).toHaveBeenCalledTimes(1);
    expect(options.delay).not.toHaveBeenCalled();
  });
});
