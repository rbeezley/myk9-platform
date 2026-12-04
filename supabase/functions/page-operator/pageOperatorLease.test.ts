// @vitest-environment node
// page-operator under the delivery lease (MYK9-2402, Codex round 2): one worker per row,
// stale writes change nothing, the reminder is stamped only in its leased result write,
// and a send budget leaves unreached devices owed for the next sweep. isDue mirrors the
// SQL due rule (private.operator_page_is_due), which the SQL test checks directly.
import { describe, expect, it } from 'vitest';

import { handlePageOperator } from './pageOperator.ts';
import type { PageDetail } from './pageOutcomes.ts';
import {
  LEASE_MS,
  MAX_PAGE_ATTEMPTS,
  MAX_REMINDER_ATTEMPTS,
  NOW,
  REMINDER_AFTER_MS,
  REMINDER_RETRY_MS,
  SERVER_AUTH,
  endpoint,
  fakeDeps,
  isDue,
  sub,
  urgentAlert,
  world,
  type FakeWorld,
} from './pageOperatorTestDeps.ts';

const SWEEP_LATER_MS = 5 * 60_000;

/** Let every pending promise callback run. */
function settle(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0));
}

function call(deps: ReturnType<typeof fakeDeps>['deps'], mode: 'page' | 'reminder' = 'page') {
  return handlePageOperator(
    { authorization: SERVER_AUTH, body: { alert_id: 'alert-1', mode } },
    deps
  );
}

async function page(w: FakeWorld, mode: 'page' | 'reminder' = 'page') {
  const { deps, record } = fakeDeps(w);
  const result = await call(deps, mode);
  return { result, record };
}

function storedDetail(w: FakeWorld): PageDetail {
  return w.alert!.page_detail as PageDetail;
}

/** Due on the next sweep, five minutes on, as operator_pages_due would list it. */
function dueNextSweep(w: FakeWorld, mode: 'page' | 'reminder' = 'page'): boolean {
  return isDue(w.alert!, mode, w.clock + SWEEP_LATER_MS);
}

describe('one lease per row', () => {
  it('a second worker cannot claim while the first holds a live lease', async () => {
    const w = world();
    let release!: () => void;
    const first = fakeDeps(w);
    const blocked = new Promise<void>(resolve => (release = resolve));
    const slowDeps = {
      ...first.deps,
      send: async (...args: Parameters<typeof first.deps.send>) => {
        await blocked;
        await first.deps.send(...args);
      },
    };

    const firstRun = call(slowDeps);
    // Let the first worker claim and start sending.
    await settle();
    expect(w.alert?.lease_token).toBe('lease-1');
    const second = await page(w);

    expect(second.result).toEqual({ mode: 'page', skipped: 'not_due' });
    expect(second.record.sends).toEqual([]);

    release();
    await expect(firstRun).resolves.toMatchObject({ state: 'paged', attempts: 1, written: true });
    expect(first.record.sends).toHaveLength(1);
    expect(w.alert).toMatchObject({ page_attempts: 1, lease_token: null });
  });

  it('a late write with a stale token changes nothing', async () => {
    const w = world({
      recipients: ['admin-a', 'admin-b'],
      subscriptions: [sub('admin-a', 'phone'), sub('admin-b', 'phone')],
      failures: { [endpoint('admin-b', 'phone')]: 503 },
    });
    let release!: () => void;
    const blocked = new Promise<void>(resolve => (release = resolve));
    const slow = fakeDeps(w);
    const slowRun = call({
      ...slow.deps,
      listRecipients: async () => {
        await blocked;
        return slow.deps.listRecipients();
      },
    });
    await settle();
    expect(w.alert?.lease_token).toBe('lease-1');

    // The slow worker's lease runs out; the next worker claims and pages.
    w.clock += LEASE_MS + 1;
    const fresh = await page(w);
    expect(fresh.result).toMatchObject({ state: 'paged', attempts: 2, written: true });
    const afterFresh = structuredClone(w.alert);

    release();
    await expect(slowRun).resolves.toMatchObject({ written: false });
    expect(slow.record.lostWrites).toBe(1);
    expect(w.alert).toEqual(afterFresh);
  });

  it('a lookup outage records a failed attempt, releases the lease, and stays due', async () => {
    const w = world();
    const { deps } = fakeDeps(w);

    await expect(
      call({
        ...deps,
        listRecipients: async () => {
          throw new Error('recipient lookup failed: timeout');
        },
      })
    ).rejects.toThrow('recipient lookup failed');

    expect(w.alert).toMatchObject({ page_state: 'failed', page_attempts: 1, lease_token: null });
    expect(storedDetail(w)).toMatchObject({
      last_error: 'recipient lookup failed: timeout',
      last_attempt_at: NOW.toISOString(),
    });
    expect(dueNextSweep(w)).toBe(true);
  });
});

describe('per-device retries', () => {
  it('a mixed result stays paged, and the next sweep retries only the device that failed', async () => {
    const w = world({
      recipients: ['admin-a', 'admin-b'],
      subscriptions: [sub('admin-a', 'phone'), sub('admin-b', 'phone')],
      failures: { [endpoint('admin-b', 'phone')]: 503 },
    });

    const first = await page(w);
    expect(first.result).toMatchObject({ state: 'paged', counts: { accepted: 1, retryable: 1 } });
    expect(dueNextSweep(w)).toBe(true);

    delete w.failures[endpoint('admin-b', 'phone')];
    const second = await page(w);
    expect(second.record.sends.map(s => s.endpoint)).toEqual([endpoint('admin-b', 'phone')]);
    expect(second.result).toMatchObject({
      state: 'paged',
      attempts: 2,
      counts: { accepted: 2, retryable: 0 },
    });
    // paged_at is the first acceptance, so the reminder clock does not restart.
    expect(w.alert?.paged_at).toBe(NOW.toISOString());
    expect(dueNextSweep(w)).toBe(false);
  });

  it('a paged row with a refused (not retryable) device is not retried', async () => {
    const w = world({
      subscriptions: [sub('admin-a', 'phone'), sub('admin-a', 'old')],
      failures: { [endpoint('admin-a', 'old')]: 400 },
    });

    await page(w);

    expect(dueNextSweep(w)).toBe(false);
  });

  it('stops retrying a mixed row after the fifth attempt', async () => {
    const w = world({
      recipients: ['admin-a', 'admin-b'],
      subscriptions: [sub('admin-a', 'phone'), sub('admin-b', 'phone')],
      failures: { [endpoint('admin-b', 'phone')]: 503 },
    });

    for (let i = 0; i < MAX_PAGE_ATTEMPTS; i += 1) await page(w);

    expect(w.alert?.page_attempts).toBe(MAX_PAGE_ATTEMPTS);
    expect(dueNextSweep(w)).toBe(false);
    expect((await page(w)).result).toEqual({ mode: 'page', skipped: 'not_due' });
  });
});

describe('the send budget', () => {
  it('records devices it did not reach as owed, and the next sweep sends to them', async () => {
    const w = world({
      subscriptions: [sub('admin-a', 'one'), sub('admin-a', 'two'), sub('admin-a', 'three')],
      // Each send takes 20 seconds of the 30-second budget.
      sendMs: 20_000,
    });

    const first = await page(w);

    expect(first.record.sends.map(s => s.endpoint)).toEqual([
      endpoint('admin-a', 'one'),
      endpoint('admin-a', 'two'),
    ]);
    expect(storedDetail(w).endpoints[`h:${endpoint('admin-a', 'three')}`]).toMatchObject({
      status: 'retryable',
      code: null,
    });
    expect(first.result).toMatchObject({ state: 'paged', counts: { accepted: 2, retryable: 1 } });
    expect(w.alert?.lease_token).toBeNull();
    expect(dueNextSweep(w)).toBe(true);

    w.sendMs = 0;
    const next = await page(w);
    expect(next.record.sends.map(s => s.endpoint)).toEqual([endpoint('admin-a', 'three')]);
    expect(dueNextSweep(w)).toBe(false);
  });
});

describe('the reminder under the lease', () => {
  const pagedLongAgo = () =>
    urgentAlert({
      page_state: 'paged',
      page_attempts: 1,
      paged_at: new Date(NOW.getTime() - REMINDER_AFTER_MS).toISOString(),
      page_detail: { endpoints: {}, recipients: 1, devices: 1, accepted: 1, failed: 0, gone: 0 },
    });

  it('a lookup failure leaves the reminder unsent and due; the next sweep sends exactly one', async () => {
    const w = world({ alert: pagedLongAgo() });
    const { deps } = fakeDeps(w);

    await expect(
      call(
        {
          ...deps,
          listSubscriptions: async () => {
            throw new Error('subscription read failed');
          },
        },
        'reminder'
      )
    ).rejects.toThrow('subscription read failed');

    expect(w.alert).toMatchObject({ reminded_at: null, lease_token: null, reminder_attempts: 1 });
    expect(storedDetail(w).reminder).toMatchObject({ accepted: 0, attempts: 1 });
    w.clock += REMINDER_RETRY_MS + 1;
    expect(dueNextSweep(w, 'reminder')).toBe(true);

    const next = await page(w, 'reminder');
    expect(next.record.sends).toHaveLength(1);
    expect(next.result).toMatchObject({ mode: 'reminder', reminded: true });
    expect(w.alert?.reminded_at).toBe(new Date(w.clock).toISOString());

    const again = await page(w, 'reminder');
    expect(again.result).toEqual({ mode: 'reminder', skipped: 'not_due' });
    expect(again.record.sends).toEqual([]);
  });

  it('a reminder that reached no device is not stamped and stays due', async () => {
    // No device attempted (none set up), then every device failing: both leave it due.
    const none = world({ alert: pagedLongAgo(), subscriptions: [] });
    const first = await page(none, 'reminder');
    expect(first.result).toMatchObject({ mode: 'reminder', reminded: false });
    expect(first.record.sends).toEqual([]);
    expect(none.alert).toMatchObject({ reminded_at: null, lease_token: null });
    expect(storedDetail(none).reminder).toMatchObject({ accepted: 0, attempts: 1 });
    // Spaced out: not due on the next 5 minute sweep, due again after 10 minutes.
    expect(dueNextSweep(none, 'reminder')).toBe(false);
    none.clock += REMINDER_RETRY_MS + 1;
    expect(dueNextSweep(none, 'reminder')).toBe(true);

    const failing = world({
      alert: pagedLongAgo(),
      failures: { [endpoint('admin-a', 'phone')]: 503 },
    });
    const second = await page(failing, 'reminder');
    expect(second.result).toMatchObject({ reminded: false, counts: { accepted: 0, failed: 1 } });
    expect(failing.alert?.reminded_at).toBeNull();
    expect(storedDetail(failing).reminder).toMatchObject({ accepted: 0, failed: 1, attempts: 1 });
    expect(dueNextSweep(failing, 'reminder')).toBe(false);
    failing.clock += REMINDER_RETRY_MS + 1;
    expect(dueNextSweep(failing, 'reminder')).toBe(true);
  });

  it('stops retrying a reminder after the attempt cap', async () => {
    const w = world({ alert: pagedLongAgo(), subscriptions: [] });
    for (let i = 0; i < MAX_REMINDER_ATTEMPTS; i += 1) {
      w.clock += REMINDER_RETRY_MS + 1;
      const { result } = await page(w, 'reminder');
      expect(result).toMatchObject({ mode: 'reminder', reminded: false });
    }
    w.clock += REMINDER_RETRY_MS + 1;
    expect(w.alert?.reminder_attempts).toBe(MAX_REMINDER_ATTEMPTS);
    expect(storedDetail(w).reminder).toMatchObject({ attempts: MAX_REMINDER_ATTEMPTS });
    expect(isDue(w.alert!, 'reminder', w.clock)).toBe(false);
    expect((await page(w, 'reminder')).result).toEqual({ mode: 'reminder', skipped: 'not_due' });
  });

  it('one accepted device is enough: a partial fan-out stamps the reminder', async () => {
    const w = world({
      alert: pagedLongAgo(),
      subscriptions: [sub('admin-a', 'phone'), sub('admin-a', 'tablet')],
      failures: { [endpoint('admin-a', 'tablet')]: 503 },
    });

    const { result } = await page(w, 'reminder');

    expect(result).toMatchObject({ reminded: true, counts: { accepted: 1, retryable: 1 } });
    expect(w.alert?.reminded_at).toBe(NOW.toISOString());
    expect(dueNextSweep(w, 'reminder')).toBe(false);
  });

  it('never sends the reminder to an endpoint outside the push services', async () => {
    const w = world({
      alert: pagedLongAgo(),
      subscriptions: [sub('admin-a', 'phone'), sub('admin-a', 'x', 'http://10.0.0.1/hook')],
    });

    const { record } = await page(w, 'reminder');

    expect(record.sends.map(s => s.endpoint)).toEqual([endpoint('admin-a', 'phone')]);
  });
});
