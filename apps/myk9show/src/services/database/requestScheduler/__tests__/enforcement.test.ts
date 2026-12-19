import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCoalescingFetch } from '../coalesceReads';
import { createScheduledFetch } from '../createScheduledFetch';
import { createPressureController, GROW_AFTER } from '../pressureController';
import { createRequestScheduler, RequestDroppedError } from '../requestScheduler';
import { createRequestStats } from '../requestStats';

const REST = 'https://x.supabase.co/rest/v1';
const deferred = <T = void>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>(r => (resolve = r));
  return { promise, resolve };
};

describe('pressure controller', () => {
  const make = () => {
    const stats = createRequestStats();
    const scheduler = createRequestScheduler({ limits: { screen: 4, background: 3 }, stats });
    const pressure = createPressureController({
      scheduler,
      ceiling: { screen: 4, background: 3 },
      floor: { screen: 2, background: 1 },
      random: () => 0.5, // jitter factor 1
    });
    return { scheduler, pressure };
  };

  it('halves on overload down to the floor, then grows one step per healthy run', () => {
    const { scheduler, pressure } = make();
    pressure.overload('background');
    expect(scheduler.limits().background).toBe(1);
    pressure.overload('background');
    expect(scheduler.limits().background).toBe(1);
    for (let i = 0; i < GROW_AFTER; i++) pressure.ok('background');
    expect(scheduler.limits().background).toBe(2);
    for (let i = 0; i < GROW_AFTER * 5; i++) pressure.ok('background');
    expect(scheduler.limits().background).toBe(3);
  });

  it('pauses only the background lane, never the screen lane', () => {
    const stats = createRequestStats();
    const scheduler = createRequestScheduler({ limits: { screen: 4, background: 3 }, stats });
    const pause = vi.spyOn(scheduler, 'pauseLane');
    const pressure = createPressureController({
      scheduler,
      ceiling: { screen: 4, background: 3 },
      floor: { screen: 2, background: 1 },
      random: () => 0.5,
    });
    pressure.overload('screen', 5_000);
    expect(pause).not.toHaveBeenCalled();
    pressure.overload('background', 5_000);
    expect(pause).toHaveBeenCalledWith('background', 5_000);
  });

  it('never takes the screen lane below 2', () => {
    const { scheduler, pressure } = make();
    for (let i = 0; i < 6; i++) pressure.overload('screen');
    expect(scheduler.limits().screen).toBe(2);
  });
});

describe('lane pause and telemetry drop', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('holds new starts while paused and resumes by itself', async () => {
    const stats = createRequestStats();
    const scheduler = createRequestScheduler({
      limits: { screen: 4, background: 3 },
      stats,
      now: () => Date.now(),
    });
    scheduler.pauseLane('background', 2_000);
    let ran = false;
    const job = scheduler.run('background', async () => (ran = true));
    await vi.advanceTimersByTimeAsync(1_900);
    expect(ran).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    await job;
    expect(ran).toBe(true);
  });

  it('does not pause the other lane', async () => {
    const stats = createRequestStats();
    const scheduler = createRequestScheduler({
      limits: { screen: 4, background: 3 },
      stats,
      now: () => Date.now(),
    });
    scheduler.pauseLane('background', 5_000);
    await expect(scheduler.run('screen', async () => 'ok')).resolves.toBe('ok');
  });

  it('drops a telemetry request that waited too long, never a background one', async () => {
    const stats = createRequestStats();
    const scheduler = createRequestScheduler({
      limits: { screen: 4, background: 1 },
      stats,
      now: () => Date.now(),
    });
    const hold = deferred();
    void scheduler.run('background', () => hold.promise);
    const telemetry = scheduler.run('telemetry', async () => 'late');
    const background = scheduler.run('background', async () => 'kept');
    const caught = telemetry.catch(e => e);
    await vi.advanceTimersByTimeAsync(16_000);
    expect(await caught).toBeInstanceOf(RequestDroppedError);
    hold.resolve();
    await expect(background).resolves.toBe('kept');
    expect(stats.snapshot().classes.telemetry.queuedNow).toBe(0);
  });
});

describe('scheduled fetch reports pressure', () => {
  it('treats 503 as overload and 200 as healthy, but not a caller abort', async () => {
    const stats = createRequestStats();
    const scheduler = createRequestScheduler({ limits: { screen: 4, background: 3 }, stats });
    const overload = vi.fn();
    const ok = vi.fn();
    const responses = [
      new Response('x', { status: 503, headers: { 'Retry-After': '3' } }),
      new Response('[]', { status: 200 }),
    ];
    const f = createScheduledFetch(
      (async () => responses.shift()!) as typeof fetch,
      scheduler,
      stats,
      { ok, overload }
    );
    await f(`${REST}/dogs`);
    await f(`${REST}/dogs`);
    expect(overload).toHaveBeenCalledWith('screen', 3000);
    expect(ok).toHaveBeenCalledWith('screen');

    const aborting = createScheduledFetch(
      (async () => {
        throw new DOMException('x', 'AbortError');
      }) as typeof fetch,
      scheduler,
      stats,
      { ok, overload }
    );
    overload.mockClear();
    await expect(aborting(`${REST}/dogs`)).rejects.toThrow();
    expect(overload).not.toHaveBeenCalled();
  });

  it('never pauses or counts writes as pressure', async () => {
    const stats = createRequestStats();
    const scheduler = createRequestScheduler({ limits: { screen: 1, background: 1 }, stats });
    const overload = vi.fn();
    const f = createScheduledFetch(
      (async () => new Response('x', { status: 500 })) as typeof fetch,
      scheduler,
      stats,
      { ok: vi.fn(), overload }
    );
    await f(`${REST}/entries`, { method: 'POST' });
    expect(overload).not.toHaveBeenCalled();
  });
});

describe('coalescing identical reads', () => {
  it('makes one request for two identical reads and gives each its own body', async () => {
    const gate = deferred();
    const base = vi.fn<typeof fetch>(async () => {
      await gate.promise;
      return new Response('{"a":1}', { headers: { 'Content-Type': 'application/json' } });
    });
    const f = createCoalescingFetch(base);
    const one = f(`${REST}/dogs?select=*`, { headers: { Authorization: 'Bearer a' } });
    const two = f(`${REST}/dogs?select=*`, { headers: { Authorization: 'Bearer a' } });
    gate.resolve();
    const [a, b] = await Promise.all([one, two]);
    expect(base).toHaveBeenCalledTimes(1);
    expect(await a.json()).toEqual({ a: 1 });
    expect(await b.json()).toEqual({ a: 1 });
  });

  it('never shares across users, priorities, or writes', async () => {
    const base = vi.fn<typeof fetch>(async () => new Response('[]'));
    const f = createCoalescingFetch(base);
    await Promise.all([
      f(`${REST}/dogs`, { headers: { Authorization: 'Bearer a' } }),
      f(`${REST}/dogs`, { headers: { Authorization: 'Bearer b' } }),
      f(`${REST}/dogs`, {
        headers: { Authorization: 'Bearer a', 'x-myk9-priority': 'background' },
      }),
      f(`${REST}/dogs`, { method: 'POST', body: '{}' }),
      f(`${REST}/dogs`, { method: 'POST', body: '{}' }),
    ]);
    expect(base).toHaveBeenCalledTimes(5);
  });

  it('one caller aborting leaves the others; the last one leaving cancels the request', async () => {
    let seenSignal: AbortSignal | undefined;
    const gate = deferred();
    const base = vi.fn<typeof fetch>(async (_i, init) => {
      seenSignal = init?.signal ?? undefined;
      await gate.promise;
      return new Response('[]');
    });
    const f = createCoalescingFetch(base);
    const c1 = new AbortController();
    const c2 = new AbortController();
    const one = f(`${REST}/dogs`, { signal: c1.signal });
    const two = f(`${REST}/dogs`, { signal: c2.signal });
    c1.abort(new DOMException('gone', 'AbortError'));
    await expect(one).rejects.toMatchObject({ name: 'AbortError' });
    expect(seenSignal?.aborted).toBe(false);
    c2.abort(new DOMException('gone', 'AbortError'));
    await expect(two).rejects.toMatchObject({ name: 'AbortError' });
    expect(seenSignal?.aborted).toBe(true);
    gate.resolve();
  });

  it('does not cancel a finished request whose bodies are still being read', async () => {
    let seenSignal: AbortSignal | undefined;
    const base = vi.fn<typeof fetch>(async (_i, init) => {
      seenSignal = init?.signal ?? undefined;
      return new Response('{"a":1}');
    });
    const f = createCoalescingFetch(base);
    const res = await f(`${REST}/dogs`);
    expect(seenSignal?.aborted).toBe(false);
    expect(await res.json()).toEqual({ a: 1 });
  });
});

describe('review fixes (agy, PR B)', () => {
  it('re-arms the resume timer when it fires before the pause has really ended', async () => {
    let t = 0; // the scheduler's clock, held back from the fake timers on purpose
    const stats = createRequestStats();
    const scheduler = createRequestScheduler({
      limits: { screen: 4, background: 1 },
      stats,
      now: () => t,
    });
    scheduler.pauseLane('background', 100);
    let ran = false;
    const job = scheduler.run('background', async () => (ran = true));
    await vi.advanceTimersByTimeAsync(101); // timer fires; t says 100 ms remain
    expect(ran).toBe(false);
    t = 120;
    await vi.advanceTimersByTimeAsync(200); // the re-armed timer fires
    await job;
    expect(ran).toBe(true);
  });

  it('a request queued after the last timer ran still resumes when the pause ends', async () => {
    let t = 0;
    const stats = createRequestStats();
    const scheduler = createRequestScheduler({
      limits: { screen: 4, background: 1 },
      stats,
      now: () => t,
    });
    scheduler.pauseLane('background', 100);
    await vi.advanceTimersByTimeAsync(101); // the timer fires with an empty queue
    let ran = false;
    const late = scheduler.run('background', async () => (ran = true));
    expect(ran).toBe(false);
    t = 150;
    await vi.advanceTimersByTimeAsync(200);
    await late;
    expect(ran).toBe(true);
  });

  it('removes its abort listener from a signal once the read has finished', async () => {
    const controller = new AbortController();
    const added = vi.spyOn(controller.signal, 'addEventListener');
    const removed = vi.spyOn(controller.signal, 'removeEventListener');
    const f = createCoalescingFetch(vi.fn<typeof fetch>(async () => new Response('[]')));
    const res = await f(`${REST}/dogs`, { signal: controller.signal });
    await res.text();
    const listener = added.mock.calls.find(call => call[0] === 'abort')?.[1];
    expect(listener).toBeDefined();
    expect(removed).toHaveBeenCalledWith('abort', listener);
  });

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a fractional pause resumes and does not strand the queue', async () => {
    const stats = createRequestStats();
    const scheduler = createRequestScheduler({
      limits: { screen: 4, background: 1 },
      stats,
      now: () => Date.now(),
    });
    scheduler.pauseLane('background', 1_500.5);
    let ran = false;
    const job = scheduler.run('background', async () => (ran = true));
    await vi.advanceTimersByTimeAsync(1_502);
    await job;
    expect(ran).toBe(true);
  });

  it('a new request never jumps the queue in the gap after a pause ends', async () => {
    let t = 0;
    const stats = createRequestStats();
    const scheduler = createRequestScheduler({
      limits: { screen: 4, background: 1 },
      stats,
      now: () => t,
    });
    scheduler.pauseLane('background', 100);
    const order: string[] = [];
    const first = scheduler.run('background', async () => order.push('queued first'));
    t = 150; // the pause has elapsed, the resume timer has not fired yet
    const late = scheduler.run('telemetry', async () => order.push('arrived late'));
    await vi.advanceTimersByTimeAsync(200);
    await Promise.all([first, late]);
    expect(order).toEqual(['queued first', 'arrived late']);
  });

  it('a refetch in the same turn as an abort never joins the cancelled read', async () => {
    const signals: AbortSignal[] = [];
    const gate = deferred();
    const base = vi.fn<typeof fetch>(async (_i, init) => {
      signals.push(init!.signal!);
      await new Promise<void>((resolve, reject) => {
        gate.promise.then(resolve);
        init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason), { once: true });
      });
      return new Response('[]');
    });
    const f = createCoalescingFetch(base);
    const c = new AbortController();
    const stale = f(`${REST}/dogs`, { signal: c.signal });
    const staleResult = stale.catch(e => e);
    c.abort(new DOMException('gone', 'AbortError'));
    const fresh = f(`${REST}/dogs`);
    expect(base).toHaveBeenCalledTimes(2);
    expect(signals[0].aborted).toBe(true);
    gate.resolve();
    await fresh;
    expect(await staleResult).toMatchObject({ name: 'AbortError' });
  });

  it('shares only PostgREST reads, and does not clone for a sole caller', async () => {
    const response = new Response('[]');
    const base = vi.fn<typeof fetch>(async () => response);
    const f = createCoalescingFetch(base);
    const result = await f(`${REST}/dogs`);
    expect(await result.text()).toBe('[]');
    expect(response.bodyUsed).toBe(true); // read directly, not through a clone
    await Promise.all([
      f('https://x.supabase.co/auth/v1/user'),
      f('https://x.supabase.co/auth/v1/user'),
    ]);
    expect(base).toHaveBeenCalledTimes(3);
  });

  it('a caller abort after the headers still cancels the upstream read (sole caller)', async () => {
    let upstream: AbortSignal | undefined;
    const base = vi.fn<typeof fetch>(async (_input, init) => {
      upstream = init?.signal ?? undefined;
      // Headers arrive at once; the body then stalls until the upstream signal aborts.
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          upstream?.addEventListener('abort', () => c.error(upstream?.reason), { once: true });
        },
      });
      return new Response(body);
    });
    const f = createCoalescingFetch(base);
    const caller = new AbortController();
    const res = await f(`${REST}/dogs`, { signal: caller.signal });
    expect(upstream?.aborted).toBe(false);
    const reading = res.text().catch((error: unknown) => error);
    caller.abort(new DOMException('gone', 'AbortError'));
    expect(upstream?.aborted).toBe(true);
    expect(await reading).toBeDefined();
  });

  it('a shared read stays alive until the last caller leaves after the headers', async () => {
    let upstream: AbortSignal | undefined;
    const base = vi.fn<typeof fetch>(async (_input, init) => {
      upstream = init?.signal ?? undefined;
      return new Response(new ReadableStream<Uint8Array>({ start() {} }));
    });
    const f = createCoalescingFetch(base);
    const a = new AbortController();
    const b = new AbortController();
    const first = f(`${REST}/dogs`, { signal: a.signal });
    const second = f(`${REST}/dogs`, { signal: b.signal });
    await Promise.all([first, second]);
    expect(base).toHaveBeenCalledTimes(1);
    a.abort();
    expect(upstream?.aborted).toBe(false);
    b.abort();
    expect(upstream?.aborted).toBe(true);
  });
});
