import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildSessionAssignments } from './loadAssignments';
import {
  generationOptionsFor,
  MAX_BROWSER_CONTEXTS_PER_RUNNER,
  planGeneration,
} from './loadGenerationPlan';
import { G9_NORMAL_SCENARIO, WRITER_WORKLOAD_KINDS } from './loadScenario';
import { DISTRIBUTED_G9_SHARD_COUNT, selectShardAssignments } from './loadShard';
import { G9_SESSION_SIZES, scaleScenarioToSessions } from './loadSessionSizing';
import { LoadVirtualUser } from './loadVirtualUser';
import { READER_TABLE_CONCURRENCY } from './loadVirtualUserTables';
import { LOAD_WORKLOAD_VERSION } from './loadWorkloadVersion';

/**
 * MYK9-3208: the simulated readers have to put the same load on the database as real phones, or
 * the capacity answer is wrong in one direction or the other. These pin the three places they
 * differed: how many table downloads run together, which armbands an exhibitor asks for, and which
 * reader routes a real browser covers.
 */

const SHOW_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_SHOW_ID = '22222222-2222-4222-8222-222222222222';

function shardPlans(size: number) {
  const all = buildSessionAssignments(scaleScenarioToSessions(G9_NORMAL_SCENARIO, size));
  return Array.from({ length: DISTRIBUTED_G9_SHARD_COUNT }, (_, index) => {
    const mine = selectShardAssignments(all, { index, count: DISTRIBUTED_G9_SHARD_COUNT });
    return { mine, plan: planGeneration(mine, generationOptionsFor({ index })) };
  });
}

/** The app's cap, read from its source: the provider module itself reaches the Supabase client. */
function appTableCap(): number {
  const source = readFileSync(
    resolve(__dirname, '../../providers/ReplicationSyncProvider.tsx'),
    'utf8'
  );
  const found = /MAX_PARALLEL_TABLE_DOWNLOADS = (\d+)/.exec(source);
  if (!found) throw new Error('MAX_PARALLEL_TABLE_DOWNLOADS not found in the provider.');
  return Number(found[1]);
}

describe('reader table concurrency matches the app', () => {
  it('uses the same cap as the replication provider', () => {
    expect(READER_TABLE_CONCURRENCY).toBe(appTableCap());
  });

  it('never has more than the cap of table downloads in flight', async () => {
    let inFlight = 0;
    let peak = 0;
    const fetchImpl = (async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise(done => setTimeout(done, 5));
      inFlight -= 1;
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as unknown as typeof fetch;
    const user = new LoadVirtualUser(
      {
        supabaseUrl: 'https://fixture.supabase.co',
        anonKey: 'anon',
        accessToken: 'token',
        role: 'exhibitor',
        fetchImpl,
      },
      'id,updated_at'
    );
    await user.syncOnce();
    // The completed-shows lookup is the pass's own request, issued with the tables.
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(appTableCap() + 1);
  });
});

describe('exhibitor armband reads are limited to the attended show', () => {
  async function armbandUrls(role: 'exhibitor' | 'secretary', attendedShowIds?: string[]) {
    const urls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      urls.push(input.toString());
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as unknown as typeof fetch;
    const user = new LoadVirtualUser(
      {
        supabaseUrl: 'https://fixture.supabase.co',
        anonKey: 'anon',
        accessToken: 'token',
        role,
        ...(attendedShowIds ? { attendedShowIds } : {}),
        fetchImpl,
      },
      'id,updated_at'
    );
    await user.syncOnce();
    return urls.filter(url => url.includes('/rest/v1/armbands'));
  }

  it('asks for the attended show on the count and the cold read', async () => {
    const urls = await armbandUrls('exhibitor', [SHOW_ID]);
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(decodeURIComponent(url)).toContain(`show_id=in.(${SHOW_ID})`);
    }
  });

  it('asks for no armbands when the attended list is empty, as the app does', async () => {
    const urls = await armbandUrls('exhibitor', []);
    for (const url of urls) {
      expect(decodeURIComponent(url)).toContain(
        'show_id=in.(00000000-0000-0000-0000-000000000000)'
      );
    }
  });

  it('never filters staff', async () => {
    const urls = await armbandUrls('secretary', [OTHER_SHOW_ID]);
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) expect(url).not.toContain('show_id=in.');
  });
});

describe('browser coverage of both reader routes', () => {
  it.each(G9_SESSION_SIZES)(
    '%i sessions: both reader kinds have browsers, writers all real',
    size => {
      const shards = shardPlans(size);
      const browserKinds = new Set(shards.flatMap(({ plan }) => plan.browser.map(a => a.kind)));
      expect(browserKinds).toContain('exhibitor-read');
      expect(browserKinds).toContain('run-order-read');
      for (const { mine, plan } of shards) {
        expect(plan.browser.length + plan.virtualUser.length).toBe(mine.length);
        for (const assignment of mine.filter(a => WRITER_WORKLOAD_KINDS.includes(a.kind))) {
          expect(plan.browser).toContain(assignment);
        }
        expect(plan.browser.length).toBeLessThanOrEqual(MAX_BROWSER_CONTEXTS_PER_RUNNER);
      }
    }
  );

  it('every shard with readers of a kind drives one of them in a browser', () => {
    for (const { mine, plan } of shardPlans(50)) {
      for (const kind of ['exhibitor-read', 'run-order-read'] as const) {
        if (!mine.some(a => a.kind === kind)) continue;
        expect(plan.browser.filter(a => a.kind === kind).length).toBeGreaterThanOrEqual(1);
      }
    }
  });
});

describe('workload version', () => {
  it('names this reader definition', () => {
    expect(LOAD_WORKLOAD_VERSION).toBe('g9-readers-2');
  });
});
