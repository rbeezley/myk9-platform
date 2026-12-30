// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  DUE_LIMIT,
  SWEEP_CONCURRENCY,
  runOperatorPageSweep,
  type DuePage,
  type PageSweepDeps,
} from './operatorPageSweep';

const due = (count: number, mode: DuePage['mode'] = 'page'): DuePage[] =>
  Array.from({ length: count }, (_, i) => ({ alert_id: `a${i}`, mode }));

function deps(overrides: Partial<PageSweepDeps> = {}): PageSweepDeps {
  return {
    listDue: async () => [],
    callPageOperator: async () => ({ ok: true }),
    now: () => 0,
    logError: vi.fn(),
    ...overrides,
  };
}

describe('runOperatorPageSweep', () => {
  it('asks the database for at most DUE_LIMIT due rows and calls page-operator for each', async () => {
    const listDue = vi.fn(async () => [
      { alert_id: 'retry-me', mode: 'page' as const },
      { alert_id: 'remind-me', mode: 'reminder' as const },
    ]);
    const callPageOperator = vi.fn(async (_id: string, mode: string) => ({
      ok: true,
      reminded: mode === 'reminder',
    }));

    const outcome = await runOperatorPageSweep(deps({ listDue, callPageOperator }));

    expect(DUE_LIMIT).toBe(50);
    expect(listDue).toHaveBeenCalledWith(50, expect.any(AbortSignal));
    expect(callPageOperator).toHaveBeenCalledWith('retry-me', 'page', expect.any(AbortSignal));
    expect(callPageOperator).toHaveBeenCalledWith('remind-me', 'reminder', expect.any(AbortSignal));
    expect(outcome).toEqual({ retried: 1, reminded: 1, failedCalls: 0, deferred: 0 });
  });

  it('counts a reminder only when the worker confirms a device accepted it', async () => {
    const callPageOperator = vi
      .fn<PageSweepDeps['callPageOperator']>()
      .mockResolvedValueOnce({ ok: true, reminded: false })
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: true, reminded: true });

    const outcome = await runOperatorPageSweep(
      deps({ listDue: async () => due(3, 'reminder'), callPageOperator })
    );

    expect(outcome).toEqual({ retried: 0, reminded: 1, failedCalls: 0, deferred: 0 });
  });

  it('passes an email row to page-operator and counts it as neither (MYK9-3816)', async () => {
    const callPageOperator = vi.fn(async () => ({ ok: true }));

    const outcome = await runOperatorPageSweep(
      deps({ listDue: async () => due(1, 'email'), callPageOperator })
    );

    expect(callPageOperator).toHaveBeenCalledWith('a0', 'email', expect.any(AbortSignal));
    expect(outcome).toEqual({ retried: 0, reminded: 0, failedCalls: 0, deferred: 0 });
  });

  it('keeps at most SWEEP_CONCURRENCY calls in flight', async () => {
    let inFlight = 0;
    let peak = 0;
    const callPageOperator = vi.fn(async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise(resolve => setTimeout(resolve, 1));
      inFlight -= 1;
      return { ok: true };
    });

    const outcome = await runOperatorPageSweep(
      deps({ listDue: async () => due(12), callPageOperator })
    );

    expect(SWEEP_CONCURRENCY).toBe(5);
    expect(peak).toBe(5);
    expect(callPageOperator).toHaveBeenCalledTimes(12);
    expect(outcome.retried).toBe(12);
  });

  it('starts no call after the budget and leaves the rest for the next sweep', async () => {
    let clock = 0;
    const callPageOperator = vi.fn(async () => {
      clock += 41_000;
      return { ok: true };
    });

    const outcome = await runOperatorPageSweep(
      deps({ listDue: async () => due(8), callPageOperator, now: () => clock })
    );

    expect(callPageOperator).toHaveBeenCalledTimes(1);
    expect(outcome).toEqual({ retried: 1, reminded: 0, failedCalls: 0, deferred: 7 });
  });

  it('counts the due-list read against the budget, with the same signal as the calls', async () => {
    let clock = 0;
    let listSignal: AbortSignal | undefined;
    const callPageOperator = vi.fn(async () => ({ ok: true }));

    const outcome = await runOperatorPageSweep(
      deps({
        listDue: async (...args) => {
          listSignal = args[1];
          clock += 41_000;
          return due(3);
        },
        callPageOperator,
        now: () => clock,
      })
    );

    expect(listSignal).toBeInstanceOf(AbortSignal);
    expect(callPageOperator).not.toHaveBeenCalled();
    expect(outcome).toEqual({ retried: 0, reminded: 0, failedCalls: 0, deferred: 3 });
  });

  it('aborts a due-list read still running when the budget runs out', async () => {
    const logError = vi.fn();

    const outcome = await runOperatorPageSweep(
      deps({
        listDue: async (...args) => {
          await new Promise(resolve => args[1].addEventListener('abort', resolve));
          throw new Error('aborted');
        },
        logError,
        budgetMs: 5,
      })
    );

    expect(outcome.error).toBe('aborted');
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('aborted'));
  });

  it('aborts a call still running when the budget runs out, and counts it deferred', async () => {
    const callPageOperator: PageSweepDeps['callPageOperator'] = async (...args) => {
      await new Promise(resolve => args[2].addEventListener('abort', resolve));
      throw new Error('aborted');
    };

    const outcome = await runOperatorPageSweep(
      deps({ listDue: async () => due(1), callPageOperator, budgetMs: 5 })
    );

    expect(outcome).toEqual({ retried: 0, reminded: 0, failedCalls: 0, deferred: 1 });
  });

  it('counts a failed call and keeps going', async () => {
    const logError = vi.fn();
    const callPageOperator = vi
      .fn<PageSweepDeps['callPageOperator']>()
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValue({ ok: true });

    const outcome = await runOperatorPageSweep(
      deps({ listDue: async () => due(3), callPageOperator, logError })
    );

    expect(outcome).toEqual({ retried: 2, reminded: 0, failedCalls: 2, deferred: 0 });
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('network down'));
  });

  it('never throws when the due list cannot be read', async () => {
    const logError = vi.fn();
    const callPageOperator = vi.fn(async () => ({ ok: true }));

    const outcome = await runOperatorPageSweep(
      deps({
        listDue: async () => {
          throw new Error('rpc down');
        },
        callPageOperator,
        logError,
      })
    );

    expect(outcome).toEqual({
      retried: 0,
      reminded: 0,
      failedCalls: 0,
      deferred: 0,
      error: 'rpc down',
    });
    expect(callPageOperator).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('rpc down'));
  });
});
