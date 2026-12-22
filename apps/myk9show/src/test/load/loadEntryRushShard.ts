/**
 * How one runner's exhibitors are released (MYK9-3024, MYK9-3203).
 *
 * `ramp`: each exhibitor arrives at its planned offset and does everything from sign-in on.
 * `together`: every exhibitor is signed in and waiting on the show page before the shared start,
 * then all of them open the entry form at once. Only what happens after the release is measured.
 */
import type { Browser } from '@playwright/test';
import {
  RushRecorder,
  enterRushShow,
  failedSetupResult,
  openRushSession,
  runRushExhibitor,
  type RushBrowserSession,
  type RushDriverOptions,
  type RushSessionResult,
} from './loadEntryRushExhibitor';
import type { RushSessionPlan } from './loadEntryRushScenario';
import { runSetupWithBoundedRetry, startupSlotDelayMs } from './loadStartupStagger';

/** Holds at most `limit` flows open at once; a flow past it waits, and the wait is its lag. */
export class RushContextGate {
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly limit: number) {
    if (!Number.isInteger(limit) || limit < 1) throw new RangeError('Context limit must be >= 1.');
  }

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.active < this.limit) this.active += 1;
    // A full gate: the releasing flow hands its slot straight to this one, so `active` never
    // dips below the limit while someone waits and no newcomer can slip in between.
    else await new Promise<void>(resolve => this.waiting.push(resolve));
    try {
      return await work();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.active -= 1;
    }
  }
}

/**
 * Drives one runner's share: each exhibitor waits for its planned arrival (from `startAtMs`),
 * then for a free context, then runs. Results come back in plan order.
 */
export async function runRushShard(
  browser: Browser,
  plans: readonly RushSessionPlan[],
  options: RushDriverOptions,
  startAtMs: number,
  contextLimit: number
): Promise<RushSessionResult[]> {
  const gate = new RushContextGate(contextLimit);
  return Promise.all(
    plans.map(async plan => {
      const plannedAt = startAtMs + plan.arrivalOffsetMs;
      const wait = plannedAt - Date.now();
      if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
      return gate.run(() => runRushExhibitor(browser, plan, options, plannedAt));
    })
  );
}

export interface RushTogetherDeps {
  readonly open: typeof openRushSession;
  readonly enter: typeof enterRushShow;
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/**
 * Signs every exhibitor in first, then releases them all at `startAtMs`. Sign-ins are paced (one at
 * a time per runner, runners staggered ahead of the start, as in the show-day rehearsal) because
 * signing everyone in at once is what killed runners there, and it is not what is being measured.
 * The release never waits for a slow sign-in: whoever is not on the show page by then does not
 * enter and is reported not ready, which fails the step.
 * Every exhibitor holds its own context at the start, so a shard larger than the limit is refused.
 */
export async function runRushTogether(
  browser: Browser,
  plans: readonly RushSessionPlan[],
  options: RushDriverOptions,
  startAtMs: number,
  contextLimit: number,
  shardIndex: number,
  deps: RushTogetherDeps = { open: openRushSession, enter: enterRushShow }
): Promise<RushSessionResult[]> {
  if (plans.length > contextLimit) {
    throw new Error(
      `A runner cannot hold ${plans.length} exhibitors at the shared start: its limit is ${contextLimit}.`
    );
  }
  const waiting = new Map<RushSessionPlan, RushBrowserSession>();
  // The clock alone says whether the window is open: a runner can reach this after the start.
  const started = () => Date.now() >= startAtMs;
  const signingIn = (async () => {
    await sleep(startupSlotDelayMs(shardIndex, startAtMs, Date.now()));
    for (const plan of plans) {
      // No sign-in starts inside the measured window.
      if (started()) return;
      try {
        // A new recorder for each attempt: nothing before the start is measured.
        const session = await runSetupWithBoundedRetry(
          `rush exhibitor ${plan.exhibitor.number}`,
          () => deps.open(browser, plan, options, new RushRecorder()),
          { startAtMs }
        );
        if (started()) await session.context.close().catch(() => undefined);
        else waiting.set(plan, session);
      } catch {
        // Logged by the retry helper; the exhibitor is reported not ready below.
      }
    }
  })();
  await sleep(Math.max(0, startAtMs - Date.now()));
  const results = await Promise.all(
    plans.map(async plan => {
      const startedAtMs = Date.now();
      const session = waiting.get(plan);
      if (!session) {
        // No operation is counted: error rates cover only what happens after the release.
        return {
          ...failedSetupResult(plan, new RushRecorder(), 'setup', startAtMs, startedAtMs),
          ready: false,
        };
      }
      const rec = new RushRecorder();
      const ledger = await deps.enter(session, plan, options, rec);
      return {
        exhibitorNumber: plan.exhibitor.number,
        timings: rec.timings,
        operations: rec.operations,
        ledger,
        plannedAtMs: startAtMs,
        startedAtMs,
        ready: true,
      };
    })
  );
  await signingIn;
  return results;
}
