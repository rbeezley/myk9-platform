// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { describe, expect, it } from 'vitest';

import { OPERATOR_PAGE_KINDS } from '../../../apps/myk9show/supabase/functions/_shared/alertAdminCore.ts';
import { PAGE_KINDS } from './pageMessage.ts';
import { isAllowedPushEndpoint } from './pushEndpointAllowlist.ts';
import { createDatabaseDeps, hashEndpoint } from './supabaseDeps.ts';

interface Captured {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
}

/** The worker's real supabase-js client, with the network replaced by `answer`. */
function clientAnswering(answer: (url: string) => unknown) {
  const calls: Captured[] = [];
  const client = createClient('https://project.supabase.co', 'service-role-key', {
    global: {
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        calls.push({
          url,
          method: init?.method ?? 'GET',
          headers: new Headers(init?.headers),
          body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
        });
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
});

describe('the delivery lease through the worker client', () => {
  it('claims through claim_operator_page with the alert and the mode', async () => {
    const row = {
      lease_token: 'lease-1',
      id: 'alert-1',
      page_kind: 'dispute',
      page_show_id: null,
      page_state: 'pending',
      page_attempts: 1,
      page_detail: null,
      paged_at: null,
      reminded_at: null,
    };
    const { client, calls } = clientAnswering(() => [row]);

    await expect(createDatabaseDeps(client).claimPage('alert-1', 'reminder')).resolves.toEqual(row);

    expect(calls[0].method).toBe('POST');
    expect(calls[0].url).toBe('https://project.supabase.co/rest/v1/rpc/claim_operator_page');
    expect(calls[0].body).toEqual({ p_alert_id: 'alert-1', p_mode: 'reminder' });
  });

  it('reports no claim when the RPC returns no row', async () => {
    const { client } = clientAnswering(() => []);

    await expect(createDatabaseDeps(client).claimPage('alert-1', 'page')).resolves.toBeNull();
  });

  it('writes the result through finish_operator_page with the lease token', async () => {
    const { client, calls } = clientAnswering(() => true);

    await expect(
      createDatabaseDeps(client).finishPage('alert-1', 'lease-1', { reminded_at: 'at' })
    ).resolves.toBe(true);

    expect(calls[0].url).toBe('https://project.supabase.co/rest/v1/rpc/finish_operator_page');
    expect(calls[0].body).toEqual({
      p_alert_id: 'alert-1',
      p_lease_token: 'lease-1',
      p_page_state: null,
      p_paged_at: null,
      p_reminded_at: 'at',
      p_page_detail: null,
    });
  });

  it('reports a lost lease when the write matched no row', async () => {
    const { client } = clientAnswering(() => false);

    await expect(
      createDatabaseDeps(client).finishPage('alert-1', 'stale', { page_state: 'paged' })
    ).resolves.toBe(false);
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

function migrationSql(): string {
  const migrations = fileURLToPath(new URL('../../migrations/', import.meta.url));
  const file = readdirSync(migrations).find(name =>
    name.endsWith('_myk9_2402_operator_page_channel.sql')
  );
  expect(file).toBeDefined();
  return readFileSync(`${migrations}${file}`, 'utf8');
}

describe('the push endpoint allowlist is one list', () => {
  it('names the same hosts in page-operator and private.is_allowed_push_endpoint', () => {
    const sql = migrationSql();
    const body = sql.slice(sql.indexOf('FUNCTION private.is_allowed_push_endpoint'));
    const exact = [...body.matchAll(/host = '([a-z0-9.-]+)'/g)].map(match => match[1]);
    const suffixes = [...body.matchAll(/host LIKE '%_(\.[a-z0-9.-]+)'/g)].map(match => match[1]);

    expect(exact.sort()).toEqual(['fcm.googleapis.com', 'web.push.apple.com']);
    expect(suffixes.sort()).toEqual([
      '.notify.windows.com',
      '.push.apple.com',
      '.push.services.mozilla.com',
    ]);
    for (const host of exact) expect(isAllowedPushEndpoint(`https://${host}/x`)).toBe(true);
    for (const suffix of suffixes) {
      expect(isAllowedPushEndpoint(`https://a${suffix}/x`)).toBe(true);
      expect(isAllowedPushEndpoint(`https://${suffix.slice(1)}.evil.test/x`)).toBe(false);
    }
  });
});

describe('the page_kind allowlist is one list', () => {
  it('matches between page-operator, alertAdmin and the migration CHECK', () => {
    const sql = migrationSql();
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
