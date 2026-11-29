// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { HttpError } from '../_shared/http/responses.ts';
import { planPageSweep } from '../../../apps/myk9show/supabase/functions/_shared/operatorPageSweep.ts';
import { handlePageOperator, MAX_PAGE_ATTEMPTS, REMINDER_AFTER_MS } from './pageOperator.ts';
import type { PageDetail } from './pageOutcomes.ts';
import {
  NOW,
  SERVER_AUTH,
  fakeDeps,
  sub,
  urgentAlert,
  world,
  type FakeWorld,
} from './pageOperatorTestDeps.ts';

async function page(w: FakeWorld, mode: 'page' | 'reminder' = 'page') {
  const { deps, record } = fakeDeps(w);
  const result = await handlePageOperator(
    { authorization: SERVER_AUTH, body: { alert_id: 'alert-1', mode } },
    deps
  );
  return { result, record };
}

function storedDetail(w: FakeWorld): PageDetail {
  return w.alert!.page_detail as PageDetail;
}

describe('page-operator page mode', () => {
  it('pushes once to each device of one admin and records paged', async () => {
    const w = world({ subscriptions: [sub('admin-a', 'phone'), sub('admin-a', 'tablet')] });

    const { result, record } = await page(w);

    expect(record.sends.map(s => s.endpoint)).toEqual([
      'https://push.example/admin-a/phone',
      'https://push.example/admin-a/tablet',
    ]);
    expect(result).toEqual({
      mode: 'page',
      state: 'paged',
      attempts: 1,
      counts: { recipients: 1, devices: 2, accepted: 2, failed: 0, retryable: 0, gone: 0 },
    });
    expect(w.alert).toMatchObject({
      page_state: 'paged',
      paged_at: NOW.toISOString(),
      page_attempts: 1,
    });
  });

  it('two admins, one device accepts and one fails: paged, and the outcome per device is kept', async () => {
    const w = world({
      recipients: ['admin-a', 'admin-b'],
      subscriptions: [sub('admin-a', 'phone'), sub('admin-b', 'phone')],
      failures: { 'https://push.example/admin-b/phone': 503 },
    });

    const { result } = await page(w);

    expect(result).toMatchObject({ state: 'paged', counts: { accepted: 1, failed: 1 } });
    expect(storedDetail(w).endpoints).toEqual({
      'h:https://push.example/admin-a/phone': {
        user: 'admin-a',
        status: 'accepted',
        code: null,
        at: NOW.toISOString(),
      },
      'h:https://push.example/admin-b/phone': {
        user: 'admin-b',
        status: 'retryable',
        code: 503,
        at: NOW.toISOString(),
      },
    });
  });

  it('records no_device when no recipient has a subscription', async () => {
    const w = world({ subscriptions: [] });

    const { result, record } = await page(w);

    expect(record.sends).toEqual([]);
    expect(result).toMatchObject({ state: 'no_device', attempts: 1 });
    expect(w.alert?.page_state).toBe('no_device');
  });

  it('records no_device when there is no site admin with an account', async () => {
    const w = world({ recipients: [] });

    const { result } = await page(w);

    expect(result).toMatchObject({ state: 'no_device', counts: { recipients: 0 } });
  });

  it('a push error records failed with the attempt count', async () => {
    const w = world({ failures: { 'https://push.example/admin-a/phone': 'network' } });

    const { result } = await page(w);

    expect(result).toMatchObject({ state: 'failed', attempts: 1 });
    expect(w.alert).toMatchObject({ page_state: 'failed', page_attempts: 1, paged_at: null });
  });

  it('a retry sends only to endpoints that failed with a retryable error', async () => {
    const w = world({
      subscriptions: [
        sub('admin-a', 'accepted'),
        sub('admin-a', 'flaky'),
        sub('admin-a', 'refused'),
        sub('admin-a', 'new'),
      ],
      alert: urgentAlert({
        page_state: 'failed',
        page_attempts: 2,
        page_detail: {
          endpoints: {
            'h:https://push.example/admin-a/accepted': {
              user: 'admin-a',
              status: 'accepted',
              code: null,
              at: 'earlier',
            },
            'h:https://push.example/admin-a/flaky': {
              user: 'admin-a',
              status: 'retryable',
              code: 503,
              at: 'earlier',
            },
            'h:https://push.example/admin-a/refused': {
              user: 'admin-a',
              status: 'rejected',
              code: 400,
              at: 'earlier',
            },
          },
        },
      }),
    });

    const { result, record } = await page(w);

    expect(record.sends.map(s => s.endpoint)).toEqual([
      'https://push.example/admin-a/flaky',
      'https://push.example/admin-a/new',
    ]);
    expect(result).toMatchObject({ state: 'paged', attempts: 3 });
  });

  it('a second failed attempt counts up, and the fifth is the last', async () => {
    const failing = { 'https://push.example/admin-a/phone': 500 } as const;
    const w = world({ failures: { ...failing } });

    await page(w);
    const second = await page(w);
    expect(second.result).toMatchObject({ state: 'failed', attempts: 2 });

    w.alert!.page_attempts = MAX_PAGE_ATTEMPTS;
    const exhausted = await page(w);
    expect(exhausted.result).toEqual({ mode: 'page', skipped: 'attempts_used' });
    expect(exhausted.record.sends).toEqual([]);
  });

  it('skips a resolved row without claiming or sending', async () => {
    const w = world({ alert: urgentAlert({ resolved_at: '2026-11-29T11:00:00Z' }) });

    const { result, record } = await page(w);

    expect(result).toEqual({ mode: 'page', skipped: 'resolved' });
    expect(record.claims).toBe(0);
    expect(record.sends).toEqual([]);
  });

  it('skips a row another worker already claimed', async () => {
    const w = world({ claimFails: true });

    const { result, record } = await page(w);

    expect(result).toEqual({ mode: 'page', skipped: 'claimed_elsewhere' });
    expect(record.sends).toEqual([]);
  });

  it('does not page a row that is already paged', async () => {
    const w = world({ alert: urgentAlert({ page_state: 'paged', paged_at: 'earlier' }) });

    const { result, record } = await page(w);

    expect(result).toEqual({ mode: 'page', skipped: 'settled' });
    expect(record.sends).toEqual([]);
  });

  it('deletes an expired subscription and calls a row whose only device expired no_device', async () => {
    const w = world({ failures: { 'https://push.example/admin-a/phone': 410 } });

    const { result, record } = await page(w);

    expect(record.deleted).toEqual([['https://push.example/admin-a/phone']]);
    expect(result).toMatchObject({ state: 'no_device', counts: { gone: 1, devices: 0 } });
  });
});

/** The row as cron-health-check's sweep reads it, from the worker's own last write. */
function sweepPlanFor(w: FakeWorld, minutesLater = 5) {
  const a = w.alert!;
  return planPageSweep(
    [
      {
        id: a.id,
        created_at: NOW.toISOString(),
        page_state: a.page_state,
        page_attempts: a.page_attempts,
        paged_at: a.paged_at,
        reminded_at: a.reminded_at,
        resolved_at: a.resolved_at,
        page_detail: a.page_detail,
      },
    ],
    NOW.getTime() + minutesLater * 60_000
  );
}

describe('page-operator per-device retries through the sweep (Codex round 1)', () => {
  it('a mixed result stays paged, and the next sweep retries only the device that failed', async () => {
    const w = world({
      recipients: ['admin-a', 'admin-b'],
      subscriptions: [sub('admin-a', 'phone'), sub('admin-b', 'phone')],
      failures: { 'https://push.example/admin-b/phone': 503 },
    });

    const first = await page(w);
    expect(first.result).toMatchObject({ state: 'paged', counts: { accepted: 1, retryable: 1 } });

    // The sweep reads the row exactly as the worker left it.
    expect(sweepPlanFor(w).retry).toEqual(['alert-1']);

    delete w.failures['https://push.example/admin-b/phone'];
    const second = await page(w);
    expect(second.record.sends.map(s => s.endpoint)).toEqual([
      'https://push.example/admin-b/phone',
    ]);
    expect(second.result).toMatchObject({
      state: 'paged',
      attempts: 2,
      counts: { accepted: 2, retryable: 0 },
    });
    // paged_at is the first acceptance, so the reminder clock does not restart.
    expect(w.alert?.paged_at).toBe(NOW.toISOString());

    // Nothing left owed: the sweep stops retrying.
    expect(sweepPlanFor(w).retry).toEqual([]);
  });

  it('a paged row with a refused (not retryable) device is not retried', async () => {
    const w = world({
      subscriptions: [sub('admin-a', 'phone'), sub('admin-a', 'old')],
      failures: { 'https://push.example/admin-a/old': 400 },
    });

    await page(w);

    expect(sweepPlanFor(w).retry).toEqual([]);
  });

  it('stops retrying a mixed row after the fifth attempt', async () => {
    const w = world({
      recipients: ['admin-a', 'admin-b'],
      subscriptions: [sub('admin-a', 'phone'), sub('admin-b', 'phone')],
      failures: { 'https://push.example/admin-b/phone': 503 },
    });

    for (let i = 0; i < MAX_PAGE_ATTEMPTS; i += 1) await page(w);

    expect(w.alert?.page_attempts).toBe(MAX_PAGE_ATTEMPTS);
    expect(sweepPlanFor(w).retry).toEqual([]);
    const after = await page(w);
    expect(after.result).toEqual({ mode: 'page', skipped: 'attempts_used' });
  });
});

describe('page-operator records an attempt that broke after its claim', () => {
  it('a recipient lookup outage leaves a failed attempt with its error, and the sweep retries it', async () => {
    const w = world();
    const { deps } = fakeDeps(w);

    await expect(
      handlePageOperator(
        { authorization: SERVER_AUTH, body: { alert_id: 'alert-1', mode: 'page' } },
        {
          ...deps,
          listRecipients: async () => {
            throw new Error('recipient lookup failed: timeout');
          },
        }
      )
    ).rejects.toThrow('recipient lookup failed');

    expect(w.alert).toMatchObject({ page_state: 'failed', page_attempts: 1 });
    expect(storedDetail(w)).toMatchObject({
      last_error: 'recipient lookup failed: timeout',
      last_attempt_at: NOW.toISOString(),
    });
    expect(sweepPlanFor(w).retry).toEqual(['alert-1']);
  });

  it('a subscription read outage on a mixed paged row keeps it paged and its devices owed', async () => {
    const w = world({
      recipients: ['admin-a', 'admin-b'],
      subscriptions: [sub('admin-a', 'phone'), sub('admin-b', 'phone')],
      failures: { 'https://push.example/admin-b/phone': 503 },
    });
    await page(w);
    const { deps } = fakeDeps(w);

    await expect(
      handlePageOperator(
        { authorization: SERVER_AUTH, body: { alert_id: 'alert-1', mode: 'page' } },
        {
          ...deps,
          listSubscriptions: async () => {
            throw new Error('subscription read failed');
          },
        }
      )
    ).rejects.toThrow('subscription read failed');

    expect(w.alert).toMatchObject({ page_state: 'paged', page_attempts: 2 });
    expect(storedDetail(w)).toMatchObject({ accepted: 1, retryable: 1 });
    expect(sweepPlanFor(w).retry).toEqual(['alert-1']);
  });
});

describe('page-operator lock-screen text', () => {
  it('carries only the kind, never the title or detail, and no show when the row has none', async () => {
    const w = world();

    const { record } = await page(w);

    expect(record.sends[0].payload).toEqual({
      title: 'myK9Show alert',
      body: 'A club payout failed. Open myK9Show.',
      data: {
        type: 'operator_page',
        messageId: 'operator-page-alert-1',
        actionUrl: '/admin/health',
      },
    });
  });

  it('adds the show name only when the row carries a verified show', async () => {
    const w = world({
      alert: urgentAlert({ page_kind: 'score_stuck', page_show_id: 'show-1' }),
      shows: { 'show-1': 'Spring Scent Trial' },
    });

    const { record } = await page(w);

    expect(record.sends[0].payload.body).toBe(
      'A score is not saving at Spring Scent Trial. Open myK9Show.'
    );
  });

  it('drops the show when it no longer exists', async () => {
    const w = world({ alert: urgentAlert({ page_kind: 'score_stuck', page_show_id: 'gone' }) });

    const { record } = await page(w);

    expect(record.sends[0].payload.body).toBe('A score is not saving. Open myK9Show.');
  });
});

describe('page-operator reminder mode', () => {
  const pagedLongAgo = () =>
    urgentAlert({
      page_state: 'paged',
      page_attempts: 1,
      paged_at: new Date(NOW.getTime() - REMINDER_AFTER_MS).toISOString(),
      page_detail: { endpoints: {}, recipients: 1, devices: 1, accepted: 1, failed: 0, gone: 0 },
    });

  it('sends one reminder to every device and stamps reminded_at', async () => {
    const w = world({
      alert: pagedLongAgo(),
      subscriptions: [sub('admin-a', 'phone'), sub('admin-a', 'tablet')],
    });

    const { result, record } = await page(w, 'reminder');

    expect(record.sends).toHaveLength(2);
    expect(record.sends[0].payload).toMatchObject({
      title: 'myK9Show alert, still open',
      data: { messageId: 'operator-page-alert-1-reminder', actionUrl: '/admin/health' },
    });
    expect(result).toMatchObject({ mode: 'reminder', counts: { accepted: 2 } });
    expect(w.alert?.reminded_at).toBe(NOW.toISOString());
    expect(storedDetail(w).reminder).toMatchObject({ accepted: 2, at: NOW.toISOString() });
  });

  it('never sends a second reminder', async () => {
    const w = world({ alert: { ...pagedLongAgo(), reminded_at: '2026-11-29T11:59:00Z' } });

    const { result, record } = await page(w, 'reminder');

    expect(result).toEqual({ mode: 'reminder', skipped: 'already_reminded' });
    expect(record.sends).toEqual([]);
  });

  it('does not remind on a resolved row', async () => {
    const w = world({ alert: { ...pagedLongAgo(), resolved_at: '2026-11-29T11:59:00Z' } });

    const { result, record } = await page(w, 'reminder');

    expect(result).toEqual({ mode: 'reminder', skipped: 'closed' });
    expect(record.sends).toEqual([]);
  });

  it('does not remind before 30 minutes', async () => {
    const w = world({
      alert: { ...pagedLongAgo(), paged_at: new Date(NOW.getTime() - 60_000).toISOString() },
    });

    const { result } = await page(w, 'reminder');

    expect(result).toEqual({ mode: 'reminder', skipped: 'too_soon' });
  });
});

describe('page-operator test mode', () => {
  async function test(w: FakeWorld, authorization: string | null = 'Bearer session-a') {
    const { deps, record } = fakeDeps(w);
    const run = handlePageOperator({ authorization, body: { mode: 'test' } }, deps);
    return { run, record };
  }

  it('sends to the caller only, with a confirmTest link', async () => {
    const w = world({
      sessions: { 'session-a': 'admin-a' },
      recipients: ['admin-a', 'admin-b'],
      subscriptions: [sub('admin-a', 'phone'), sub('admin-a', 'laptop'), sub('admin-b', 'phone')],
    });

    const { run, record } = await test(w);

    await expect(run).resolves.toEqual({ mode: 'test', outcome: 'sent', sent: 2, devices: 2 });
    expect(record.sends.map(s => s.endpoint)).toEqual([
      'https://push.example/admin-a/phone',
      'https://push.example/admin-a/laptop',
    ]);
    expect(record.sends[0].payload).toMatchObject({
      data: { actionUrl: '/admin/health?confirmTest=test-1' },
    });
    expect(record.tests).toEqual([{ id: 'test-1', userId: 'admin-a', accepted: 2, failed: 0 }]);
  });

  it('reports no device when the caller has no subscription, and records no test', async () => {
    const w = world({ sessions: { 'session-a': 'admin-a' }, subscriptions: [] });

    const { run, record } = await test(w);

    await expect(run).resolves.toEqual({
      mode: 'test',
      outcome: 'no_device',
      sent: 0,
      devices: 0,
    });
    expect(record.tests).toEqual([]);
  });

  it('reports sending failed when every device refused', async () => {
    const w = world({
      sessions: { 'session-a': 'admin-a' },
      failures: { 'https://push.example/admin-a/phone': 502 },
    });

    const { run } = await test(w);

    await expect(run).resolves.toEqual({ mode: 'test', outcome: 'failed', sent: 0, devices: 1 });
  });

  it('refuses a signed-in user who is not a site admin', async () => {
    const w = world({ sessions: { 'session-x': 'exhibitor' } });

    const { run, record } = await test(w, 'Bearer session-x');

    await expect(run).rejects.toMatchObject({ status: 403 });
    expect(record.sends).toEqual([]);
  });

  it('refuses an invalid session and a missing one', async () => {
    await expect((await test(world(), 'Bearer nope')).run).rejects.toMatchObject({ status: 401 });
    await expect((await test(world(), null)).run).rejects.toBeInstanceOf(HttpError);
  });
});

describe('page-operator server authentication', () => {
  it('refuses page mode without the webhook secret, even from a site admin session', async () => {
    const w = world({ sessions: { 'session-a': 'admin-a' } });
    const { deps, record } = fakeDeps(w);

    await expect(
      handlePageOperator(
        { authorization: 'Bearer session-a', body: { alert_id: 'alert-1', mode: 'page' } },
        deps
      )
    ).rejects.toMatchObject({ status: 401 });
    expect(record.sends).toEqual([]);
  });

  it('refuses everything server-side when the secret is not configured', async () => {
    const { deps } = fakeDeps(world());

    await expect(
      handlePageOperator(
        { authorization: 'Bearer ', body: { alert_id: 'alert-1' } },
        { ...deps, webhookSecret: undefined }
      )
    ).rejects.toMatchObject({ status: 401 });
  });
});
