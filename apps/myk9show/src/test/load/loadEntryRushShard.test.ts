import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Browser } from '@playwright/test';
import { planRushShard } from './loadEntryRushScenario';
import { runRushTogether, type RushTogetherDeps } from './loadEntryRushShard';

const START = 10_000_000;
const OPTIONS = { baseURL: 'http://x', password: 'pw', delivery: 'runner' as const };
const PLANS = planRushShard(50, { index: 0, count: 16 });
const NUMBERS = PLANS.map(plan => plan.exhibitor.number);

function fakes(openMs: number, failFor: number[] = []) {
  const events: string[] = [];
  const close = vi.fn(async () => undefined);
  const deps: RushTogetherDeps = {
    open: vi.fn(async (_browser, plan) => {
      await new Promise(resolve => setTimeout(resolve, openMs));
      const number = plan.exhibitor.number;
      if (failFor.includes(number)) throw new Error('returned 401');
      events.push(`open ${number}`);
      return { context: { close }, page: {} } as never;
    }),
    enter: vi.fn(async (_session, plan) => {
      events.push(`enter ${plan.exhibitor.number} at ${Date.now() - START}`);
      return {
        exhibitorNumber: plan.exhibitor.number,
        lines: [],
        outcome: { kind: 'waitlist_only' as const },
      };
    }),
  };
  return { deps, events, close };
}

async function run(deps: RushTogetherDeps, limit = 7) {
  const running = runRushTogether({} as Browser, PLANS, OPTIONS, START, limit, 0, deps);
  await vi.runAllTimersAsync();
  return running;
}

describe('releasing a runner together (MYK9-3203)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: START - 30 * 60_000 });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('signs everyone in before anyone enters, and releases them all at the start', async () => {
    const { deps, events } = fakes(30_000);
    const results = await run(deps);
    expect(events).toEqual([
      ...NUMBERS.map(n => `open ${n}`),
      ...NUMBERS.map(n => `enter ${n} at 0`),
    ]);
    for (const result of results) {
      expect(result).toMatchObject({ ready: true, plannedAtMs: START, startedAtMs: START });
    }
  });

  it('reports a failed sign-in as not ready, without counting a measured operation', async () => {
    const { deps } = fakes(1_000, [NUMBERS[0]]);
    const results = await run(deps);
    expect(results[0]).toMatchObject({
      ready: false,
      operations: [],
      ledger: { outcome: { kind: 'failed', stage: 'setup' } },
    });
    expect(results.slice(1).every(result => result.ready)).toBe(true);
    expect(deps.enter).toHaveBeenCalledTimes(PLANS.length - 1);
  });

  it('releases the waiting exhibitors on time while a sign-in is still running', async () => {
    // Slot 0 opens 20 minutes early: two 11-minute sign-ins cannot both finish.
    const { deps, events, close } = fakes(11 * 60_000);
    const results = await run(deps);
    expect(events).toContain(`enter ${NUMBERS[0]} at 0`);
    expect(results.map(result => result.ready)).toEqual(NUMBERS.map((_, i) => i === 0));
    expect(results.every(result => result.startedAtMs === START)).toBe(true);
    // The late one is closed, and no further sign-in starts inside the window.
    expect(deps.open).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('starts no sign-in on a runner that gets there after the start', async () => {
    vi.setSystemTime(START + 1_000);
    const { deps } = fakes(1_000);
    const results = await run(deps);
    expect(deps.open).not.toHaveBeenCalled();
    expect(results.map(result => result.ready)).toEqual(NUMBERS.map(() => false));
  });

  it('refuses a share larger than the runner can hold, before any sign-in', async () => {
    const { deps } = fakes(1_000);
    await expect(
      runRushTogether({} as Browser, PLANS, OPTIONS, START, PLANS.length - 1, 0, deps)
    ).rejects.toThrow(/cannot hold/);
    expect(deps.open).not.toHaveBeenCalled();
  });
});
