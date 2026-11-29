// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  MAX_PAGE_ATTEMPTS,
  PENDING_GRACE_MS,
  REMINDER_AFTER_MS,
  planPageSweep,
  runOperatorPageSweep,
  type OpenUrgentAlert,
} from './operatorPageSweep';

const NOW = Date.parse('2026-11-29T12:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();

function row(overrides: Partial<OpenUrgentAlert> & { id: string }): OpenUrgentAlert {
  return {
    created_at: ago(10 * 60_000),
    page_state: 'pending',
    page_attempts: 1,
    paged_at: null,
    reminded_at: null,
    resolved_at: null,
    ...overrides,
  };
}

describe('planPageSweep: retries', () => {
  it('retries a failed row and a pending row past the trigger grace', () => {
    const plan = planPageSweep(
      [row({ id: 'failed', page_state: 'failed' }), row({ id: 'pending', page_state: 'pending' })],
      NOW
    );

    expect(plan.retry).toEqual(['failed', 'pending']);
    expect(plan.remind).toEqual([]);
  });

  it('leaves a just-inserted pending row to the insert trigger', () => {
    const plan = planPageSweep(
      [row({ id: 'fresh', created_at: ago(PENDING_GRACE_MS - 1_000), page_attempts: 0 })],
      NOW
    );

    expect(plan.retry).toEqual([]);
  });

  it('stops after five attempts', () => {
    const plan = planPageSweep(
      [
        row({ id: 'four', page_state: 'failed', page_attempts: MAX_PAGE_ATTEMPTS - 1 }),
        row({ id: 'five', page_state: 'failed', page_attempts: MAX_PAGE_ATTEMPTS }),
        row({ id: 'five-pending', page_state: 'pending', page_attempts: MAX_PAGE_ATTEMPTS }),
      ],
      NOW
    );

    expect(plan.retry).toEqual(['four']);
  });

  it('never retries a paged or no_device row', () => {
    const plan = planPageSweep(
      [
        row({ id: 'paged', page_state: 'paged', paged_at: ago(60_000) }),
        row({ id: 'none', page_state: 'no_device' }),
      ],
      NOW
    );

    expect(plan.retry).toEqual([]);
  });

  it('retries a paged row while a device is still owed a retry, within the cap', () => {
    const owed = { endpoints: { a: { status: 'accepted' }, b: { status: 'retryable' } } };
    const plan = planPageSweep(
      [
        row({ id: 'owed', page_state: 'paged', paged_at: ago(60_000), page_detail: owed }),
        row({
          id: 'owed-capped',
          page_state: 'paged',
          paged_at: ago(60_000),
          page_attempts: MAX_PAGE_ATTEMPTS,
          page_detail: owed,
        }),
        row({
          id: 'refused-only',
          page_state: 'paged',
          paged_at: ago(60_000),
          page_detail: { endpoints: { a: { status: 'accepted' }, b: { status: 'rejected' } } },
        }),
      ],
      NOW
    );

    expect(plan.retry).toEqual(['owed']);
  });

  it('skips a resolved row', () => {
    const plan = planPageSweep(
      [row({ id: 'resolved', page_state: 'failed', resolved_at: ago(1_000) })],
      NOW
    );

    expect(plan).toEqual({ retry: [], remind: [] });
  });
});

describe('planPageSweep: the one reminder', () => {
  it('fires 30 minutes after paged_at', () => {
    const plan = planPageSweep(
      [row({ id: 'due', page_state: 'paged', paged_at: ago(REMINDER_AFTER_MS) })],
      NOW
    );

    expect(plan.remind).toEqual(['due']);
  });

  it('does not fire before 30 minutes', () => {
    const plan = planPageSweep(
      [row({ id: 'early', page_state: 'paged', paged_at: ago(REMINDER_AFTER_MS - 1_000) })],
      NOW
    );

    expect(plan.remind).toEqual([]);
  });

  it('does not fire again once reminded_at is set', () => {
    const plan = planPageSweep(
      [
        row({
          id: 'reminded',
          page_state: 'paged',
          paged_at: ago(2 * REMINDER_AFTER_MS),
          reminded_at: ago(REMINDER_AFTER_MS),
        }),
      ],
      NOW
    );

    expect(plan.remind).toEqual([]);
  });

  it('does not fire on a resolved row', () => {
    const plan = planPageSweep(
      [
        row({
          id: 'resolved',
          page_state: 'paged',
          paged_at: ago(2 * REMINDER_AFTER_MS),
          resolved_at: ago(1_000),
        }),
      ],
      NOW
    );

    expect(plan.remind).toEqual([]);
  });
});

describe('runOperatorPageSweep', () => {
  it('calls page-operator once per retry in page mode and once per reminder', async () => {
    const callPageOperator = vi.fn().mockResolvedValue({ ok: true });

    const outcome = await runOperatorPageSweep({
      listOpenUrgent: async () => [
        row({ id: 'a1', page_state: 'failed' }),
        row({ id: 'a2', page_state: 'paged', paged_at: ago(REMINDER_AFTER_MS + 1) }),
      ],
      callPageOperator,
      now: () => NOW,
      logError: vi.fn(),
    });

    expect(callPageOperator).toHaveBeenCalledTimes(2);
    expect(callPageOperator).toHaveBeenNthCalledWith(1, 'a1', 'page');
    expect(callPageOperator).toHaveBeenNthCalledWith(2, 'a2', 'reminder');
    expect(outcome).toEqual({ retried: 1, reminded: 1, failedCalls: 0 });
  });

  it('counts a refused call and keeps going', async () => {
    const callPageOperator = vi
      .fn()
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error('network'));
    const logError = vi.fn();

    const outcome = await runOperatorPageSweep({
      listOpenUrgent: async () => [
        row({ id: 'b1', page_state: 'failed' }),
        row({ id: 'b2', page_state: 'failed' }),
      ],
      callPageOperator,
      now: () => NOW,
      logError,
    });

    expect(callPageOperator).toHaveBeenCalledTimes(2);
    expect(outcome.failedCalls).toBe(2);
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('b2'));
  });

  it('never throws when the read fails, and calls nothing', async () => {
    const callPageOperator = vi.fn();
    const logError = vi.fn();

    const outcome = await runOperatorPageSweep({
      listOpenUrgent: async () => ({ error: 'permission denied' }),
      callPageOperator,
      now: () => NOW,
      logError,
    });

    expect(callPageOperator).not.toHaveBeenCalled();
    expect(outcome.error).toBe('permission denied');
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('permission denied'));
  });
});
