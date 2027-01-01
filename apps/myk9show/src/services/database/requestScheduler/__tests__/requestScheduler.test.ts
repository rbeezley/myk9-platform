import { describe, expect, it } from 'vitest';
import { classifyRequest, PRIORITY_HEADER } from '../requestClass';
import { createRequestScheduler } from '../requestScheduler';
import { createRequestStats } from '../requestStats';
import { createScheduledFetch } from '../createScheduledFetch';

const REST = 'https://x.supabase.co/rest/v1';

function deferred<T = void>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>(r => (resolve = r));
  return { promise, resolve };
}
const tick = () => new Promise(r => setTimeout(r, 0));

describe('classifyRequest', () => {
  it('classes reads, defaults to screen and strips the tag', () => {
    const tagged = { headers: { [PRIORITY_HEADER]: 'background' } };
    const out = classifyRequest(`${REST}/dogs?select=*`, tagged);
    expect(out.cls).toBe('background');
    expect(new Headers(out.init?.headers).has(PRIORITY_HEADER)).toBe(false);
    expect(classifyRequest(`${REST}/dogs`).cls).toBe('screen');
  });

  it('never downgrades a write or a non-read RPC, whatever the tag says', () => {
    const tag = { headers: { [PRIORITY_HEADER]: 'telemetry' } };
    expect(classifyRequest(`${REST}/entries`, { ...tag, method: 'POST' }).cls).toBe('critical');
    expect(classifyRequest(`${REST}/entries?id=eq.1`, { ...tag, method: 'PATCH' }).cls).toBe(
      'critical'
    );
    expect(
      classifyRequest(`${REST}/rpc/ringside_update_entry`, { ...tag, method: 'POST' }).cls
    ).toBe('critical');
    expect(
      classifyRequest(`${REST}/rpc/get_account_today_entries`, { ...tag, method: 'POST' }).cls
    ).toBe('telemetry');
  });

  it('never queues the three access-gate reads, so offline fallback is not held up (MYK9-3272)', () => {
    for (const name of ['get_user_permissions', 'get_user_roles', 'get_effective_permissions']) {
      expect(classifyRequest(`${REST}/rpc/${name}`, { method: 'POST' }).cls).toBe('critical');
    }
    // Only those three: another read RPC still waits its turn.
    expect(classifyRequest(`${REST}/rpc/get_my_owned_dog_ids`, { method: 'POST' }).cls).toBe(
      'screen'
    );
  });

  it('keeps auth critical and other services unclassed', () => {
    expect(classifyRequest('https://x.supabase.co/auth/v1/token').cls).toBe('critical');
    expect(classifyRequest('https://x.supabase.co/functions/v1/foo', { method: 'POST' }).cls).toBe(
      'other'
    );
  });
});

describe('createRequestScheduler', () => {
  const make = (limits = { screen: 1, background: 1 }, now = () => 0) => {
    const stats = createRequestStats();
    return { stats, s: createRequestScheduler({ limits, stats, now }) };
  };

  it('keeps the lanes apart: a full background lane never blocks a screen read', async () => {
    const { s } = make();
    const hold = deferred();
    void s.run('background', () => hold.promise);
    let ran = false;
    await s.run('screen', async () => (ran = true));
    expect(ran).toBe(true);
    hold.resolve();
  });

  it('starts the higher class first inside a lane, fifo within a class', async () => {
    const { s } = make();
    const hold = deferred();
    const order: string[] = [];
    void s.run('background', () => hold.promise);
    const jobs = [
      s.run('telemetry', async () => order.push('t')),
      s.run('background', async () => order.push('b1')),
      s.run('background', async () => order.push('b2')),
    ];
    hold.resolve();
    await Promise.all(jobs);
    expect(order).toEqual(['b1', 'b2', 't']);
  });

  it('promotes a waiter that has aged so telemetry cannot starve', async () => {
    let t = 0;
    const { s } = make({ screen: 1, background: 1 }, () => t);
    const hold = deferred();
    const order: string[] = [];
    void s.run('background', () => hold.promise);
    const old = s.run('telemetry', async () => order.push('old-telemetry'));
    t = 10_000; // two promotions: telemetry -> background rank
    const fresh = s.run('background', async () => order.push('fresh-background'));
    hold.resolve();
    await Promise.all([old, fresh]);
    expect(order).toEqual(['old-telemetry', 'fresh-background']);
  });

  it('removes an aborted waiter without running it', async () => {
    const { s, stats } = make();
    const hold = deferred();
    void s.run('background', () => hold.promise);
    const controller = new AbortController();
    let ran = false;
    const queued = s.run('background', async () => (ran = true), controller.signal);
    controller.abort(new DOMException('x', 'AbortError'));
    await expect(queued).rejects.toMatchObject({ name: 'AbortError' });
    hold.resolve();
    await tick();
    expect(ran).toBe(false);
    expect(stats.snapshot().classes.background.queuedNow).toBe(0);
  });

  it('releases the slot when a task rejects, and observe-only starts everything at once', async () => {
    const { s } = make();
    await expect(s.run('screen', () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    await expect(s.run('screen', async () => 1)).resolves.toBe(1);

    const open = make({ screen: Infinity, background: Infinity });
    const hold = deferred();
    const jobs = Array.from({ length: 20 }, () => open.s.run('background', () => hold.promise));
    await tick();
    expect(open.stats.snapshot().classes.background.peakInFlight).toBe(20);
    hold.resolve();
    await Promise.all(jobs);
  });

  it('applies new limits at once to queued work', async () => {
    const { s } = make();
    const hold = deferred();
    void s.run('background', () => hold.promise);
    const queued = s.run('background', async () => 'ran');
    s.setLimits({ background: 2 });
    await expect(queued).resolves.toBe('ran');
    hold.resolve();
  });
});

describe('lead reads (MYK9-3883)', () => {
  it('start before screen reads that queued earlier, inside the screen lane', async () => {
    const s = createRequestScheduler({
      limits: { screen: 1, background: 1 },
      stats: createRequestStats(),
    });
    const hold = deferred();
    const order: string[] = [];
    const running = s.run('screen', () => hold.promise);
    const jobs = [
      s.run('live', async () => order.push('live')),
      s.run('screen', async () => order.push('screen')),
      s.run('first', async () => order.push('first')),
    ];
    hold.resolve();
    await Promise.all([running, ...jobs]);
    expect(order).toEqual(['first', 'screen', 'live']);
  });
});

describe('createScheduledFetch', () => {
  it('counts writes without queueing and strips the tag before the network', async () => {
    const stats = createRequestStats();
    const scheduler = createRequestScheduler({ limits: { screen: 0, background: 0 }, stats });
    const seen: Headers[] = [];
    const base = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      seen.push(new Headers(init?.headers));
      return new Response('{}');
    }) as typeof fetch;
    const f = createScheduledFetch(base, scheduler, stats);
    // Zero-cap lanes would hang a read, so only the bypassed write is awaited.
    await f(`${REST}/entries`, { method: 'POST', headers: { [PRIORITY_HEADER]: 'telemetry' } });
    expect(seen[0].has(PRIORITY_HEADER)).toBe(false);
    expect(stats.snapshot().classes.critical.started).toBe(1);
    expect(stats.snapshot().classes.critical.inFlight).toBe(0);
  });

  it('counts a read as in flight and releases it when the base fetch rejects', async () => {
    const stats = createRequestStats();
    const scheduler = createRequestScheduler({
      limits: { screen: Infinity, background: Infinity },
      stats,
    });
    const f = createScheduledFetch(
      (() => Promise.reject(new TypeError('network'))) as typeof fetch,
      scheduler,
      stats
    );
    await expect(f(`${REST}/dogs`)).rejects.toThrow('network');
    expect(stats.snapshot().classes.screen).toMatchObject({ started: 1, inFlight: 0 });
  });
});

describe('hardening', () => {
  it('ignores a limit that would stall a lane', async () => {
    const stats = createRequestStats();
    const s = createRequestScheduler({ limits: { screen: 2, background: 2 }, stats });
    s.setLimits({ screen: undefined, background: 0 });
    s.setLimits({ screen: Number.NaN });
    expect(s.limits()).toEqual({ screen: 2, background: 2 });
    await expect(s.run('screen', async () => 'ok')).resolves.toBe('ok');
  });

  it('keeps ordering when the clock steps backwards', async () => {
    let t = 10_000;
    const stats = createRequestStats();
    const s = createRequestScheduler({ limits: { screen: 1, background: 1 }, stats, now: () => t });
    const hold = deferred();
    const order: string[] = [];
    void s.run('background', () => hold.promise);
    const first = s.run('background', async () => order.push('first'));
    t = 0; // clock stepped back
    const second = s.run('background', async () => order.push('second'));
    hold.resolve();
    await Promise.all([first, second]);
    expect(order).toEqual(['first', 'second']);
  });

  it('keeps in-flight requests in the gauges across a reset', () => {
    const stats = createRequestStats();
    stats.started('screen', 0, false);
    stats.reset();
    expect(stats.snapshot().classes.screen.inFlight).toBe(1);
    stats.finished('screen');
    expect(stats.snapshot().classes.screen.inFlight).toBe(0);
    expect(stats.snapshot().inFlightAll).toBe(0);
  });
});

describe('slot release ordering', () => {
  it('frees the slot before run() settles, so the next sequential run starts at once', async () => {
    const stats = createRequestStats();
    const s = createRequestScheduler({ limits: { screen: 1, background: 1 }, stats });
    await s.run('screen', async () => 1);
    expect(stats.snapshot().classes.screen.inFlight).toBe(0);
    let queued = true;
    const next = s.run('screen', async () => {
      queued = false;
      return 2;
    });
    expect(stats.snapshot().classes.screen.queuedNow).toBe(0);
    await next;
    expect(queued).toBe(false);
  });
});
