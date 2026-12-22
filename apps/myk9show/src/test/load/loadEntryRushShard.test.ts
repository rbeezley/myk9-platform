import { describe, expect, it, vi } from 'vitest';
import type { Browser } from '@playwright/test';
import { planRushShard } from './loadEntryRushScenario';
import { runRushTogether, type RushTogetherDeps } from './loadEntryRushShard';

const START = 10_000_000;
const OPTIONS = { baseURL: 'http://x', password: 'pw', delivery: 'runner' as const };
const PLANS = planRushShard(50, { index: 0, count: 16 });

/** A clock the fake sign-ins and sleeps advance. */
function clock(openMs: number, failFor: number[] = []) {
  let now = START - 30 * 60_000;
  const events: string[] = [];
  const deps: RushTogetherDeps = {
    now: () => now,
    delay: async ms => {
      now += ms;
    },
    open: vi.fn(async (_browser, plan) => {
      now += openMs;
      const number = plan.exhibitor.number;
      if (failFor.includes(number)) throw new Error('returned 401');
      events.push(`open ${number}`);
      return { context: {}, page: {} } as never;
    }),
    enter: vi.fn(async (_session, plan) => {
      events.push(`enter ${plan.exhibitor.number} at ${now - START}`);
      return {
        exhibitorNumber: plan.exhibitor.number,
        lines: [],
        outcome: { kind: 'waitlist_only' as const },
      };
    }),
  };
  return { deps, events };
}

const run = (deps: RushTogetherDeps, limit = 7) =>
  runRushTogether({} as Browser, PLANS, OPTIONS, START, limit, 0, deps);

describe('releasing a runner together (MYK9-3203)', () => {
  it('signs everyone in before anyone enters, and releases them all at the start', async () => {
    const { deps, events } = clock(30_000);
    const results = await run(deps);
    const numbers = PLANS.map(plan => plan.exhibitor.number);
    expect(events).toEqual([
      ...numbers.map(n => `open ${n}`),
      ...numbers.map(n => `enter ${n} at 0`),
    ]);
    for (const result of results) {
      expect(result).toMatchObject({ ready: true, plannedAtMs: START, startedAtMs: START });
    }
  });

  it('reports an exhibitor who never reached the show page as not ready and failed', async () => {
    const [first] = PLANS;
    const { deps } = clock(1_000, [first.exhibitor.number]);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const results = await run(deps);
    expect(results[0]).toMatchObject({ ready: false, ledger: { outcome: { kind: 'failed' } } });
    expect(results.slice(1).every(result => result.ready)).toBe(true);
    expect(deps.enter).toHaveBeenCalledTimes(PLANS.length - 1);
  });

  it('marks a sign-in that finished after the start as not ready', async () => {
    const { deps } = clock(11 * 60_000);
    const results = await run(deps);
    expect(results.at(-1)?.ready).toBe(false);
  });

  it('refuses a share larger than the runner can hold, before any sign-in', async () => {
    const { deps } = clock(1_000);
    await expect(run(deps, PLANS.length - 1)).rejects.toThrow(/cannot hold/);
    expect(deps.open).not.toHaveBeenCalled();
  });
});
