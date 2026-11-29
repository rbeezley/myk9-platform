// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { describe, expect, it } from 'vitest';

import { OPERATOR_PAGE_KINDS } from '../../../apps/myk9show/supabase/functions/_shared/alertAdminCore.ts';
import { PAGE_KINDS } from './pageMessage.ts';
import { createDatabaseDeps, hashEndpoint } from './supabaseDeps.ts';

interface Captured {
  url: string;
  method: string;
  headers: Headers;
}

/** The worker's real supabase-js client, with the network replaced by `answer`. */
function clientAnswering(answer: (url: string) => unknown) {
  const calls: Captured[] = [];
  const client = createClient('https://project.supabase.co', 'service-role-key', {
    global: {
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        calls.push({ url, method: init?.method ?? 'GET', headers: new Headers(init?.headers) });
        return new Response(JSON.stringify(answer(url)), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    },
  });
  return { client, calls };
}

describe('the recipient lookup through the worker client', () => {
  it('calls the public.operator_page_recipients RPC as service_role and dedupes ids', async () => {
    const { client, calls } = clientAnswering(() => [
      { auth_user_id: 'admin-a' },
      { auth_user_id: 'admin-b' },
      { auth_user_id: 'admin-a' },
      { auth_user_id: null },
    ]);

    const recipients = await createDatabaseDeps(client).listRecipients();

    expect(recipients).toEqual(['admin-a', 'admin-b']);
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://project.supabase.co/rest/v1/rpc/operator_page_recipients');
    expect(calls[0].headers.get('Authorization')).toBe('Bearer service-role-key');
  });

  it('claims an attempt only while the count is unchanged and the row is open', async () => {
    const { client, calls } = clientAnswering(() => [{ id: 'alert-1' }]);

    await expect(createDatabaseDeps(client).claimAttempt('alert-1', 2)).resolves.toBe(true);

    const url = new URL(calls[0].url);
    expect(calls[0].method).toBe('PATCH');
    expect(url.pathname).toBe('/rest/v1/operator_alerts');
    expect(url.searchParams.get('id')).toBe('eq.alert-1');
    expect(url.searchParams.get('page_attempts')).toBe('eq.2');
    expect(url.searchParams.get('resolved_at')).toBe('is.null');
  });

  it('reports a lost claim when no row comes back', async () => {
    const { client } = clientAnswering(() => []);

    await expect(createDatabaseDeps(client).claimReminder('alert-1', 'now')).resolves.toBe(false);
  });
});

describe('hashEndpoint', () => {
  it('is stable and never the endpoint itself', async () => {
    const endpoint = 'https://fcm.googleapis.com/fcm/send/abc123';
    const key = await hashEndpoint(endpoint);

    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(await hashEndpoint(endpoint)).toBe(key);
    expect(key).not.toContain('fcm');
  });
});

describe('the page_kind allowlist is one list', () => {
  it('matches between page-operator, alertAdmin and the migration CHECK', () => {
    const migrations = fileURLToPath(new URL('../../migrations/', import.meta.url));
    const file = readdirSync(migrations).find(name =>
      name.endsWith('_myk9_2402_operator_page_channel.sql')
    );
    expect(file).toBeDefined();
    const sql = readFileSync(`${migrations}${file}`, 'utf8');
    const check =
      /operator_alerts_page_kind_allowed CHECK \(\s*page_kind IS NULL OR page_kind IN \(([^)]*)\)/.exec(
        sql
      );
    expect(check).not.toBeNull();
    const fromSql = [...check![1].matchAll(/'([a-z_]+)'/g)].map(match => match[1]);

    expect([...PAGE_KINDS]).toEqual([...OPERATOR_PAGE_KINDS]);
    expect(fromSql).toEqual([...PAGE_KINDS]);
  });
});
