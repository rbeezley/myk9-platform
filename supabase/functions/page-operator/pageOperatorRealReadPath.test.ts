// @vitest-environment node
// MYK9-2624: the site admin's "send a test alert" through the real database read path
// (createDatabaseDeps over the worker's supabase-js client, network stubbed), so a saved
// allowlisted subscription provably reaches send() and a missing one reports no_device.
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { describe, expect, it, vi } from 'vitest';

import { handlePageOperator, type PageOperatorDeps } from './pageOperator.ts';
import { createDatabaseDeps, hashEndpoint } from './supabaseDeps.ts';

const FCM = 'https://fcm.googleapis.com/fcm/send/x';

function setup(subscriptions: unknown[]) {
  const calls: Array<{ url: string; method: string }> = [];
  const answer = (url: string): unknown => {
    // Two site admins, as on the live project: the test alert must read only the caller's rows.
    if (url.includes('/rest/v1/rpc/operator_page_recipients'))
      return [{ auth_user_id: 'admin-a' }, { auth_user_id: 'admin-b' }];
    if (url.includes('/auth/v1/user')) return { id: 'admin-a' };
    if (url.includes('/rest/v1/push_subscriptions')) return subscriptions;
    if (url.includes('/rest/v1/operator_page_tests')) return { id: 't1' };
    return null;
  };
  const client = createClient('https://project.supabase.co', 'service-role-key', {
    global: {
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        calls.push({ url, method: init?.method ?? 'GET' });
        return new Response(JSON.stringify(answer(url)), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    },
  });
  const send = vi.fn(async () => {});
  const log = vi.fn();
  const deps: PageOperatorDeps = {
    ...createDatabaseDeps(client),
    webhookSecret: 'secret',
    now: () => new Date('2026-11-29T12:00:00.000Z'),
    hashEndpoint,
    send,
    siteUrl: 'https://myk9show.com',
    sendEmail: async () => false,
    log,
  };
  const run = () =>
    handlePageOperator({ authorization: 'Bearer user-jwt', body: { mode: 'test' } }, deps);
  return { calls, send, log, run };
}

const inserts = (calls: Array<{ url: string; method: string }>) =>
  calls.filter(c => c.url.includes('/rest/v1/operator_page_tests') && c.method === 'POST');

describe('test alert through the real read path', () => {
  it('sends to a saved fcm subscription and records the test', async () => {
    const { calls, send, run } = setup([
      { user_id: 'admin-a', endpoint: FCM, p256dh: 'p', auth: 'a' },
    ]);

    await expect(run()).resolves.toMatchObject({ mode: 'test', outcome: 'sent', sent: 1 });

    const read = calls.find(c => c.url.includes('/rest/v1/push_subscriptions'));
    const readUrl = decodeURIComponent(read?.url ?? '');
    expect(readUrl).toContain('user_id=in.(admin-a)');
    expect(readUrl).not.toContain('admin-b');
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: FCM }),
      expect.any(String),
      expect.anything()
    );
    expect(inserts(calls)).toHaveLength(1);
  });

  it('reports no_device with no subscription row and logs zero found', async () => {
    const { calls, send, log, run } = setup([]);

    await expect(run()).resolves.toMatchObject({ mode: 'test', outcome: 'no_device' });

    expect(send).not.toHaveBeenCalled();
    expect(inserts(calls)).toHaveLength(0);
    expect(log).toHaveBeenCalledWith(
      'page-operator: test found no device (subscriptions=0, allowed=0)'
    );
  });

  it('reports no_device when the only endpoint is outside the push services', async () => {
    const { calls, send, log, run } = setup([
      { user_id: 'admin-a', endpoint: 'https://evil.example.com/push', p256dh: 'p', auth: 'a' },
    ]);

    await expect(run()).resolves.toMatchObject({ mode: 'test', outcome: 'no_device' });

    expect(send).not.toHaveBeenCalled();
    expect(inserts(calls)).toHaveLength(0);
    expect(log).toHaveBeenCalledWith(
      'page-operator: test found no device (subscriptions=1, allowed=0)'
    );
  });
});
