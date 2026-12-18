import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  configureChangeProbeReadStore,
  getChangeProbeEpoch,
  planDeltaReadFrom,
  resetChangeProbeReads,
  type ChangeProbeAnswer,
  type ChangeProbeReadStore,
} from './changeProbeSkip';

const BUFFER = 60_000;
const W = 10_000_000;
const probe = (over: Partial<ChangeProbeAnswer> = {}): ChangeProbeAnswer => ({
  watermark: W,
  changed: false,
  serverNow: W + BUFFER,
  account: 'user-a',
  ...over,
});
const input = (over: Record<string, unknown> = {}) => ({
  readKey: 'dogs|scope',
  probe: probe(),
  watermark: W,
  forceFullSync: false,
  bufferMs: BUFFER,
  ...over,
});

/** A store that survives a simulated page load (`resetMemory`). */
function memoryStore(): ChangeProbeReadStore & { saved: Record<string, unknown> | null } {
  const store = {
    saved: null as Record<string, unknown> | null,
    read: () => store.saved,
    write: (entries: Parameters<ChangeProbeReadStore['write']>[0]) => {
      store.saved = JSON.parse(JSON.stringify(entries));
    },
  };
  return store;
}

describe('change probe read record across page loads (MYK9-3198)', () => {
  beforeEach(() => {
    resetChangeProbeReads();
  });
  afterEach(() => {
    configureChangeProbeReadStore(null);
    resetChangeProbeReads();
  });

  it('a settled read recorded before a reload lets the first pass after it skip', async () => {
    const store = memoryStore();
    configureChangeProbeReadStore(store);
    (await planDeltaReadFrom(input())).recordCompleted();
    expect(store.saved).toEqual({
      'dogs|scope|user-a': { watermark: W, serverReadAt: W + BUFFER },
    });

    // A reload: the engine's memory is gone, the store keeps its copy.
    const saved = store.saved;
    resetChangeProbeReads();
    store.saved = saved;
    configureChangeProbeReadStore(store);
    expect((await planDeltaReadFrom(input())).skip).toBe(true);
  });

  it('still reads when the saved read began before the buffer had passed', async () => {
    const store = memoryStore();
    store.saved = { 'dogs|scope|user-a': { watermark: W, serverReadAt: W + BUFFER - 1 } };
    configureChangeProbeReadStore(store);
    expect((await planDeltaReadFrom(input())).skip).toBe(false);
  });

  it('still reads for another watermark, another account, or when the probe says changed', async () => {
    const store = memoryStore();
    // Settled far past W + 1 + BUFFER too, so only the watermark comparison can force the read.
    store.saved = { 'dogs|scope|user-a': { watermark: W, serverReadAt: W + 3 * BUFFER } };
    configureChangeProbeReadStore(store);
    // A newer watermark than the saved read settled: the saved read says nothing about it.
    expect(
      (
        await planDeltaReadFrom(
          input({ watermark: W + 1, probe: probe({ watermark: W + 1, serverNow: W + 3 * BUFFER }) })
        )
      ).skip
    ).toBe(false);
    expect((await planDeltaReadFrom(input({ probe: probe({ account: 'user-b' }) }))).skip).toBe(
      false
    );
    expect((await planDeltaReadFrom(input({ probe: probe({ changed: true }) }))).skip).toBe(false);
    expect((await planDeltaReadFrom(input({ forceFullSync: true }))).skip).toBe(false);
  });

  it('drops a read whose probe was answered before an account boundary, whenever the table reads', async () => {
    const store = memoryStore();
    configureChangeProbeReadStore(store);
    const answered = probe({ epoch: getChangeProbeEpoch() });
    resetChangeProbeReads();
    // The table only reaches its read now, after the reset (it queued behind other downloads).
    const plan = await planDeltaReadFrom(input({ probe: answered }));
    plan.recordCompleted();
    expect(store.saved).toEqual({});
    expect((await planDeltaReadFrom(input())).skip).toBe(false);
  });

  it('without a stamped epoch, drops a read that was in flight when the boundary reset the record', async () => {
    const store = memoryStore();
    configureChangeProbeReadStore(store);
    const plan = await planDeltaReadFrom(input());
    resetChangeProbeReads();
    plan.recordCompleted();
    expect(store.saved).toEqual({});
    expect((await planDeltaReadFrom(input())).skip).toBe(false);
  });

  it('records a read whose probe was answered after the latest boundary', async () => {
    const store = memoryStore();
    configureChangeProbeReadStore(store);
    resetChangeProbeReads();
    (
      await planDeltaReadFrom(input({ probe: probe({ epoch: getChangeProbeEpoch() }) }))
    ).recordCompleted();
    expect(Object.keys(store.saved ?? {})).toEqual(['dogs|scope|user-a']);
  });

  it('reads on garbage in the store and never throws', async () => {
    const store = memoryStore();
    store.saved = {
      'dogs|scope|user-a': { watermark: 'x', serverReadAt: null },
      other: 7,
    } as unknown as Record<string, unknown>;
    configureChangeProbeReadStore(store);
    expect((await planDeltaReadFrom(input())).skip).toBe(false);
    configureChangeProbeReadStore({
      read: () => {
        throw new Error('storage blocked');
      },
      write: () => {
        throw new Error('storage blocked');
      },
    });
    const plan = await planDeltaReadFrom(input());
    expect(plan.skip).toBe(false);
    expect(() => plan.recordCompleted()).not.toThrow();
  });

  it('rewrites the store when a repeat read first settles the watermark', async () => {
    const store = memoryStore();
    configureChangeProbeReadStore(store);
    // First read began before W + BUFFER, so it is recorded but not yet settled.
    (await planDeltaReadFrom(input({ probe: probe({ serverNow: W + 1 }) }))).recordCompleted();
    expect(store.saved).toEqual({ 'dogs|scope|user-a': { watermark: W, serverReadAt: W + 1 } });
    (await planDeltaReadFrom(input())).recordCompleted();
    expect(store.saved).toEqual({
      'dogs|scope|user-a': { watermark: W, serverReadAt: W + BUFFER },
    });
  });

  it('rewrites the store when the watermark moves', async () => {
    const store = memoryStore();
    configureChangeProbeReadStore(store);
    // Settled at W + 2 * BUFFER, beyond W + 5 + BUFFER, so only the watermark change forces a write.
    (
      await planDeltaReadFrom(input({ probe: probe({ serverNow: W + 2 * BUFFER }) }))
    ).recordCompleted();
    (
      await planDeltaReadFrom(
        input({ watermark: W + 5, probe: probe({ watermark: W + 5, serverNow: W + 5 + BUFFER }) })
      )
    ).recordCompleted();
    expect(store.saved).toEqual({
      'dogs|scope|user-a': { watermark: W + 5, serverReadAt: W + 5 + BUFFER },
    });
  });

  it('does not rewrite the store for a repeat read of a settled watermark', async () => {
    const store = memoryStore();
    let writes = 0;
    const counting = {
      read: store.read,
      write: (e: Parameters<ChangeProbeReadStore['write']>[0]) => (writes++, store.write(e)),
    };
    configureChangeProbeReadStore(counting);
    (await planDeltaReadFrom(input())).recordCompleted();
    (
      await planDeltaReadFrom(input({ probe: probe({ changed: true, serverNow: W + 2 * BUFFER }) }))
    ).recordCompleted();
    expect(writes).toBe(1);
  });
});
