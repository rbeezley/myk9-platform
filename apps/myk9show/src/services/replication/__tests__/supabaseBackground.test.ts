import { createClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { PRIORITY_HEADER } from '@/services/database/requestScheduler/requestClass';
import { createScheduledFetch } from '@/services/database/requestScheduler/createScheduledFetch';
import { createRequestScheduler } from '@/services/database/requestScheduler/requestScheduler';
import { createRequestStats } from '@/services/database/requestScheduler/requestStats';
import { asTelemetryRead } from '@/services/database/requestScheduler/backgroundRead';
import { withBackgroundTag } from '../supabaseBackground';

/** A real supabase-js client over a recording fetch, behind the real scheduling layer. */
function setup() {
  const seen: Array<{ url: string; method: string; headers: Headers }> = [];
  const base = vi.fn<typeof fetch>(async (input, init) => {
    seen.push({
      url: String(input),
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
    });
    return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
  });
  const stats = createRequestStats();
  const scheduler = createRequestScheduler({
    limits: { screen: 4, background: 3 },
    stats,
  });
  const client = createClient('https://x.supabase.co', 'anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: createScheduledFetch(base, scheduler, stats) },
  });
  const started = () => stats.snapshot().classes;
  return { client, bg: withBackgroundTag(client), seen, started };
}

describe('replication reads through a real supabase-js client', () => {
  it('a chained table read is a background read and the tag never leaves the browser', async () => {
    const { bg, seen, started } = setup();
    await bg.from('dogs').select('*').gt('updated_at', 'x').order('id').range(0, 9);
    expect(started().background.started).toBe(1);
    expect(started().screen.started).toBe(0);
    expect(seen[0]?.headers.has(PRIORITY_HEADER)).toBe(false);
  });

  it('a count head request and an rpc are background reads', async () => {
    const { bg, started } = setup();
    await bg.from('classes').select('id', { count: 'exact', head: true });
    await bg.rpc('get_shows_judges', { p_show_ids: ['a'] });
    expect(started().background.started).toBe(2);
  });

  it('the same read on the plain client stays a screen read', async () => {
    const { client, started } = setup();
    await client.from('dogs').select('*').range(0, 9);
    expect(started().screen.started).toBe(1);
    expect(started().background.started).toBe(0);
  });

  it('a write through the background client is never queued as a read', async () => {
    const { bg, started, seen } = setup();
    await bg.from('dogs').insert({ id: 'x' } as never);
    expect(started().background.started).toBe(0);
    expect(started().screen.started).toBe(0);
    expect(seen[0]?.method).toBe('POST');
    expect(seen[0]?.headers.has(PRIORITY_HEADER)).toBe(false);
  });

  it('a heartbeat rpc tagged telemetry reaches the telemetry class', async () => {
    const { client, started } = setup();
    await asTelemetryRead(client.rpc('record_app_heartbeat', {}));
    expect(started().telemetry.started).toBe(1);
  });
});
