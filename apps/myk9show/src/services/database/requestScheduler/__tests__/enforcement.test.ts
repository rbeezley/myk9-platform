import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReadDeadlineError } from '../../readDeadlineFetch';
import { createScheduledFetch, LINK_DOWN_AFTER, LINK_DOWN_PROBES } from '../createScheduledFetch';
import { createPressureController, DEEP_AFTER, GROW_AFTER } from '../pressureController';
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

  it('never takes the screen lane below 2 without a deep floor', () => {
    const { scheduler, pressure } = make();
    for (let i = 0; i < 6; i++) pressure.overload('screen');
    expect(scheduler.limits().screen).toBe(2);
  });

  it('drops the screen lane to 1 after repeated overloads and restores 2 on a healthy answer', () => {
    const stats = createRequestStats();
    const scheduler = createRequestScheduler({ limits: { screen: 4, background: 3 }, stats });
    const pressure = createPressureController({
      scheduler,
      ceiling: { screen: 4, background: 3 },
      floor: { screen: 2, background: 1 },
      deepFloor: { screen: 1, background: 1 },
    });
    for (let i = 0; i < DEEP_AFTER - 1; i++) pressure.overload('screen');
    expect(scheduler.limits().screen).toBe(2);
    pressure.overload('screen');
    expect(scheduler.limits().screen).toBe(1);
    pressure.ok('screen');
    expect(scheduler.limits().screen).toBe(2);
    // A healthy answer resets the streak: the next overloads start counting again.
    pressure.overload('screen');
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

describe('review fixes (agy, PR B)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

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
});

describe('offline and sign-out (agy, PR C)', () => {
  const REST_URL = 'https://x.supabase.co/rest/v1/dogs';
  const setOnline = (value: boolean) =>
    Object.defineProperty(navigator, 'onLine', { value, configurable: true });
  afterEach(() => {
    setOnline(true);
  });

  const controlled = (background = 3) => {
    const stats = createRequestStats();
    const scheduler = createRequestScheduler({ limits: { screen: 4, background }, stats });
    const pressure = createPressureController({
      scheduler,
      ceiling: { screen: 4, background: 3 },
      floor: { screen: 2, background: 1 },
    });
    return { stats, scheduler, pressure };
  };
  const bg = { headers: { 'x-myk9-priority': 'background' } };

  it('an offline read fails at once, ahead of a full lane, and never throttles it', async () => {
    const { stats, scheduler, pressure } = controlled(3);
    const releases: Array<() => void> = [];
    const blockers = [1, 2, 3].map(() =>
      scheduler.run('background', () => new Promise<void>(resolve => releases.push(resolve)))
    ); // all three background slots are taken
    setOnline(false);
    const base = vi.fn<typeof fetch>(async () => {
      throw new TypeError('Failed to fetch');
    });
    const f = createScheduledFetch(base, scheduler, stats, pressure);
    await expect(f(REST_URL, bg)).rejects.toBeInstanceOf(TypeError);
    expect(base).toHaveBeenCalledTimes(1); // it did not wait for a slot
    expect(stats.snapshot().classes.background.queuedNow).toBe(0);
    expect(scheduler.limits().background).toBe(3); // not halved
    setOnline(true);
    releases.forEach(release => release());
    await Promise.all(blockers);
    let started = false;
    const next = scheduler.run('background', async () => {
      started = true;
    });
    expect(started).toBe(true); // started at once: the lane is not paused
    await next;
  });

  it('a read-deadline timeout while offline does not throttle either', async () => {
    const { stats, scheduler, pressure } = controlled(3);
    const base = vi.fn<typeof fetch>(async () => {
      setOnline(false);
      throw new ReadDeadlineError(30_000);
    });
    const f = createScheduledFetch(base, scheduler, stats, pressure);
    await expect(f(REST_URL, bg)).rejects.toBeDefined();
    expect(scheduler.limits().background).toBe(3);
  });

  it('a request that fails because the device went offline mid-flight does not throttle', async () => {
    const { stats, scheduler, pressure } = controlled(3);
    const base = vi.fn<typeof fetch>(async () => {
      setOnline(false); // the network drops while the request is on the wire
      throw new TypeError('Failed to fetch');
    });
    const f = createScheduledFetch(base, scheduler, stats, pressure);
    await expect(f(REST_URL, bg)).rejects.toBeInstanceOf(TypeError);
    expect(scheduler.limits().background).toBe(3); // not halved
    setOnline(true);
    let started = false;
    const next = scheduler.run('background', async () => {
      started = true;
    });
    expect(started).toBe(true); // started at once: the lane is not paused
    await next;
  });

  const noResponse = () =>
    vi.fn<typeof fetch>(async () => {
      throw new TypeError('Failed to fetch');
    });

  it('a network error after the server has answered still counts as overload', async () => {
    const { stats, scheduler, pressure } = controlled(3);
    let answer = true;
    const base = vi.fn<typeof fetch>(async () => {
      if (answer) return new Response('[]');
      throw new TypeError('Failed to fetch');
    });
    const f = createScheduledFetch(base, scheduler, stats, pressure);
    await f(REST_URL, bg);
    answer = false;
    await expect(f(REST_URL, bg)).rejects.toThrow();
    expect(scheduler.limits().background).toBeLessThan(3);
  });

  it('no-response failures before any answer do not throttle: the link is down, not the server loaded (MYK9-3272)', async () => {
    const { stats, scheduler, pressure } = controlled(3);
    const f = createScheduledFetch(noResponse(), scheduler, stats, pressure);
    for (let i = 0; i < 4; i++) await expect(f(REST_URL, bg)).rejects.toThrow();
    expect(scheduler.limits().background).toBe(3);
  });

  it('a device the server never answered, with two failed reads, stops queueing the rest', async () => {
    const { stats, scheduler, pressure } = controlled(1);
    const base = noResponse();
    const f = createScheduledFetch(base, scheduler, stats, pressure);
    await expect(f(REST_URL, bg)).rejects.toThrow();
    await expect(f(REST_URL, bg)).rejects.toThrow();
    // The single background slot is now taken by a read that never ends.
    const release = deferred();
    void scheduler.run('background', () => release.promise);
    await expect(f(REST_URL, bg)).rejects.toThrow(); // fails at once instead of waiting for the slot
    expect(base).toHaveBeenCalledTimes(3);
    expect(stats.snapshot().classes.background.queuedNow).toBe(0);
    release.resolve();
  });

  it('at most LINK_DOWN_PROBES reads bypass the queue while the link looks down', async () => {
    const { stats, scheduler, pressure } = controlled(1);
    const gates: Array<() => void> = [];
    let hang = false;
    const base = vi.fn<typeof fetch>(async () => {
      if (!hang) throw new TypeError('Failed to fetch');
      await new Promise<void>(resolve => gates.push(resolve));
      throw new TypeError('Failed to fetch');
    });
    const f = createScheduledFetch(base, scheduler, stats, pressure);
    for (let i = 0; i < LINK_DOWN_AFTER; i++) await expect(f(REST_URL, bg)).rejects.toThrow();
    hang = true;
    const pending = Array.from({ length: LINK_DOWN_PROBES + 3 }, () =>
      f(REST_URL, bg).catch(() => undefined)
    );
    await Promise.resolve();
    await Promise.resolve();
    // Six probes went out at once; the cap-1 background lane admitted one more; two still wait.
    expect(base).toHaveBeenCalledTimes(LINK_DOWN_AFTER + LINK_DOWN_PROBES + 1);
    expect(stats.snapshot().classes.background.queuedNow).toBe(2);
    while (gates.length < base.mock.calls.length - LINK_DOWN_AFTER) await Promise.resolve();
    gates.splice(0).forEach(open => open());
    await vi.waitFor(() => expect(base.mock.calls.length).toBeGreaterThan(LINK_DOWN_AFTER + 7));
    for (let i = 0; i < 50; i++) {
      gates.splice(0).forEach(open => open());
      await Promise.resolve();
    }
    await Promise.all(pending);
  });

  it('a busy answer to a bypassed read still reaches the pressure control', async () => {
    const { stats, scheduler, pressure } = controlled(3);
    let busy = false;
    const base = vi.fn<typeof fetch>(async () => {
      if (busy) return new Response('', { status: 503 });
      throw new TypeError('Failed to fetch');
    });
    const f = createScheduledFetch(base, scheduler, stats, pressure);
    for (let i = 0; i < LINK_DOWN_AFTER; i++) await expect(f(REST_URL, bg)).rejects.toThrow();
    busy = true;
    await f(REST_URL, bg); // link looked down: bypassed, answered 503
    expect(scheduler.limits().background).toBeLessThan(3);
  });

  it('the first answer ends the doubt: reads queue and count as load again', async () => {
    const { stats, scheduler, pressure } = controlled(1);
    let answer = false;
    const base = vi.fn<typeof fetch>(async () => {
      if (answer) return new Response('[]');
      throw new TypeError('Failed to fetch');
    });
    const f = createScheduledFetch(base, scheduler, stats, pressure);
    await expect(f(REST_URL, bg)).rejects.toThrow();
    await expect(f(REST_URL, bg)).rejects.toThrow();
    answer = true;
    await f(REST_URL, bg); // link looked down, so this one went straight out and was answered
    const release = deferred();
    void scheduler.run('background', () => release.promise);
    let started = false;
    const waiting = f(REST_URL, bg).then(() => (started = true));
    await Promise.resolve();
    expect(started).toBe(false); // queued behind the full slot again
    release.resolve();
    await waiting;
  });

  it('cancelQueued rejects reads still waiting and leaves running ones alone', async () => {
    const stats = createRequestStats();
    const scheduler = createRequestScheduler({ limits: { screen: 1, background: 1 }, stats });
    let finish: () => void = () => undefined;
    const running = scheduler.run(
      'background',
      () => new Promise<string>(resolve => (finish = () => resolve('done')))
    );
    const waiting = scheduler.run('background', async () => 'late');
    const outcome = waiting.catch((error: unknown) => error);
    scheduler.cancelQueued(new Error('Signed out'));
    expect(await outcome).toEqual(new Error('Signed out'));
    expect(stats.snapshot().classes.background.queuedNow).toBe(0);
    finish();
    expect(await running).toBe('done');
  });
});
