import { createDatabaseError } from '@/services/database/databaseError';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  databaseManager,
  REPLICATION_INCREMENTAL_BUFFER_MS,
  REPLICATION_INCREMENTAL_BUFFER_MS_HIGH_CHURN,
  resetChangeProbeReads,
} from '@myk9/replication';
import {
  CHANGE_PROBE_TABLES as APP_CHANGE_PROBE_TABLES,
  probeTableChanges,
} from '@/services/replication/changeProbe';
import { CHANGE_PROBE_TABLES as HARNESS_CHANGE_PROBE_TABLES } from './loadVirtualUserChangeProbe';
import { supabase } from '@/services/database/supabaseClient';
import { resetPastShowsFilterCache } from '@/services/replication/pastShowsFilter';
import { invalidateClassEnrichment } from '@/services/replication/classEnrichmentCache';
import { CLASS_AUTHENTICATED_COLUMN_SELECT } from '@/services/database/classes/reads';
import { REPLICATED_TABLES } from '@/providers/ReplicationSyncProvider';
import { LOAD_CLASS_AUTHENTICATED_COLUMN_SELECT } from './loadClassColumns';
import { SLOW_POLL_MAX_MS, SLOW_POLL_MIN_MS } from '@/providers/syncCadence';
import {
  LoadVirtualUser,
  VIRTUAL_USER_ID_SCAN_INTERVAL_MS,
  VIRTUAL_USER_SLOW_POLL_MAX_MS,
  VIRTUAL_USER_SLOW_POLL_MIN_MS,
  VIRTUAL_USER_SYNC_INTERVAL_MS,
} from './loadVirtualUser';
import {
  INCREMENTAL_BUFFER_MS,
  INCREMENTAL_BUFFER_MS_HIGH_CHURN,
  READER_TABLE_PASSES,
} from './loadVirtualUserTables';
import {
  createFakePostgrest,
  FIXTURE_ANON_KEY,
  FIXTURE_URL,
  normalizeRequest,
  type FakePostgrest,
  type FakePostgrestOptions,
} from './loadVirtualUser.fixtures';

/**
 * The virtual reader restates the replication queries rather than sharing them,
 * because `ReplicatedTable` reaches a module-level `databaseManager` singleton and
 * 248 virtual users in one process would share one watermark.
 *
 * Restating them means they can drift, and a drifted reader measures a fiction. So
 * nothing here writes down what the application "should" send. The REAL replicated
 * tables run one pass of the app's poll against a recording server, the virtual
 * reader runs one pass against an identical one, and the two request sets must be
 * equal. Breaking either side turns this red.
 */

// The application's client is replaced by a real one whose transport is the
// recording server; everything above the transport (builders, engine, adapters,
// enrichment resolvers) is the production code.
const wire = vi.hoisted(() => ({ fetch: undefined as unknown as typeof fetch }));
vi.mock('@/services/database/supabaseClient', async () => {
  const { createClient } = await import('@supabase/supabase-js');
  const client = createClient('https://fixture.supabase.co', 'fixture-anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (...args: Parameters<typeof fetch>) => wire.fetch(...args) },
  });
  return {
    supabase: client,
    publicSupabase: client,
    default: client,
    signOut: vi.fn(),
    logQuery: vi.fn(),
    createDatabaseError,
    getConnectionInfo: vi.fn(() => ({ url: 'https://fixture.supabase.co', hasValidConfig: true })),
  };
});

/** The provider's own list, so a table added there is in the capture the moment it exists. */
const APP_POLL_TABLES = REPLICATED_TABLES.map(({ table }) => table);

/** The provider's untargeted pass: every table's `sync` with the app's empty scope, at once. */
async function captureAppPass(options: FakePostgrestOptions = {}): Promise<string[]> {
  const server = createFakePostgrest(options);
  wire.fetch = server.fetch;
  const results = await Promise.all(APP_POLL_TABLES.map(table => table.sync('')));
  if (!options.failTable) {
    // A pass that failed part-way would silently shorten the request set.
    expect(results.filter(result => !result.success).map(result => result.tableName)).toEqual([]);
  }
  return server.requests.map(normalizeRequest).sort();
}

async function captureVirtualPass(
  role: 'exhibitor' | 'secretary',
  options: FakePostgrestOptions = {}
): Promise<{ requests: string[]; server: FakePostgrest }> {
  const server = createFakePostgrest(options);
  const user = new LoadVirtualUser(
    {
      supabaseUrl: FIXTURE_URL,
      anonKey: FIXTURE_ANON_KEY,
      accessToken: `fixture-${role}-token`,
      role,
      fetchImpl: server.fetch,
    },
    LOAD_CLASS_AUTHENTICATED_COLUMN_SELECT
  );
  await user.syncOnce();
  return { requests: server.requests.map(normalizeRequest).sort(), server };
}

beforeEach(async () => {
  // The app caches the completed-shows lookup for 30 s; each capture starts cold, as a new pass.
  resetPastShowsFilterCache();
  // A forced class pass reuses enrichment looked up in the last 15 s (MYK9-3234); start cold.
  invalidateClassEnrichment();
  await databaseManager.reset();
  // The clubs table reconciles only for a signed-in (non-anonymous) account.
  vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
    data: { session: { user: { id: 'user-test', is_anonymous: false } } },
    error: null,
  } as never);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await databaseManager.reset();
});

describe("virtual reader replays the application's real poll", () => {
  it.each(['exhibitor', 'secretary'] as const)(
    'puts the same requests on the wire as one app pass for a %s',
    async role => {
      const app = await captureAppPass();
      const virtual = await captureVirtualPass(role);

      expect(virtual.requests).toEqual(app);
    }
  );

  it('proves the capture reaches the follow-up reads, not just the first query per table', async () => {
    // Guards the comparison against passing vacuously: an app pass that stopped
    // after the deltas would match a reader that did the same.
    const app = (await captureAppPass()).join('\n');

    expect(app).toContain('HEAD /rest/v1/shows');
    expect(app).toContain('HEAD /rest/v1/clubs');
    expect(app).toMatch(/GET \/rest\/v1\/dogs .*select=id(\n|$)/);
    expect(app).toMatch(/GET \/rest\/v1\/dog_registrations .*select=id(\n|$)/);
    expect(app).toContain('POST /rest/v1/rpc/get_shows_judges');
    expect(app).toContain('POST /rest/v1/rpc/get_shows_class_hide_counts');
    expect(app).toContain('GET /rest/v1/sport_class_rules');
    expect(app).toContain('GET /rest/v1/armbands');
  });

  it('does not read the entries view on the poll', async () => {
    // The poll is unscoped, and the entries table returns without a show scope.
    // The per-show entries sync, which does read the view, belongs to the at-show
    // pages. A reader that polled it would measure a query the poll never makes.
    const virtual = (await captureVirtualPass('exhibitor')).requests.join('\n');
    expect(virtual).not.toContain('view_authenticated_entry_results');
    expect(virtual).not.toMatch(/\/rest\/v1\/entries/);
  });

  it('applies no trial, owner or show scope to any read, as the poll applies none', async () => {
    const virtual = (await captureVirtualPass('secretary')).requests;
    for (const request of virtual) {
      expect(request).not.toMatch(/(^|&)(trial_id|owner_id|show_id)=eq\./);
    }
  });

  it('pages the dogs id scan exactly as the application does', async () => {
    const options = { fullDogIdPage: true };
    const app = await captureAppPass(options);
    const virtual = await captureVirtualPass('exhibitor', options);

    expect(app.filter(line => /\/rest\/v1\/dogs .*select=id$/.test(line))).toHaveLength(2);
    expect(virtual.requests).toEqual(app);
  });

  it('stops after a failed dogs delta on both sides, with no id scan', async () => {
    const options = { failTable: 'dogs' };
    const app = await captureAppPass(options);
    const virtual = await captureVirtualPass('exhibitor', options);

    // Only the failed delta: the id scan that follows a good download never ran.
    expect(app.filter(line => line.includes('/rest/v1/dogs'))).toHaveLength(1);
    expect(virtual.requests).toEqual(app);
  });

  it('stops after a failed clubs delta on both sides, with no visibility reconcile', async () => {
    const options = { failTable: 'clubs' };
    const app = await captureAppPass(options);
    const virtual = await captureVirtualPass('secretary', options);

    expect(virtual.requests).toEqual(app);
    expect(app.filter(line => line.includes('/rest/v1/clubs'))).toHaveLength(1);
  });

  it('accounts for every table the provider syncs, so a new one cannot go unmirrored', () => {
    // These three issue nothing on the unscoped poll (see loadVirtualUserTables.ts).
    const silent = ['entries', 'people', 'paperwork_prints'];
    const mirrored = READER_TABLE_PASSES.map(pass => pass.table);

    expect([...mirrored, ...silent].sort()).toEqual(REPLICATED_TABLES.map(t => t.name).sort());
  });
});

// MYK9-3028: the overlap re-returns the newest classes on every pass; the app answers a class it
// already enriched from its cache, so the reader must too, or it measures follow-ups the app
// never sends.
describe('virtual reader skips class follow-ups the application skips (MYK9-3028)', () => {
  type MutableOptions = { -readonly [K in keyof FakePostgrestOptions]: FakePostgrestOptions[K] };
  const isFollowUp = (line: string) =>
    /\/rpc\/get_shows_(judges|class_hide_counts)|\/sport_class_rules|\/(show|trial|class)_visibility_overrides|\/show_visibility_settings|GET \/rest\/v1\/trials .*select=id,/.test(
      line
    );

  /**
   * The reads of the measured pass on each side. `edit` changes the server between the passes;
   * `assignments` answers one judge assignment on every read, as the overlap re-returns the newest.
   */
  async function secondPass(
    edit: (options: MutableOptions) => void,
    { measured = 1, assignments = false } = {}
  ) {
    const base: MutableOptions = {
      classOnEveryRead: true,
      assignmentOnEveryRead: assignments,
      classJudgeAssignments: assignments
        ? [{ id: 'assignment-1', person_id: 'judge-1', status: 'confirmed' }]
        : [],
    };
    const options: MutableOptions = { ...base };
    const appServer = createFakePostgrest(options);
    wire.fetch = appServer.fetch;
    // The first pass's assignment delta invalidates while its classes are being enriched, so
    // nothing is kept; the second fills the cache. The pass measured is the third.
    await Promise.all(APP_POLL_TABLES.map(table => table.sync('')));
    resetPastShowsFilterCache();
    await Promise.all(APP_POLL_TABLES.map(table => table.sync('')));
    const before = appServer.requests.length;
    // Passes a minute apart: the app's 30 s completed-shows lookup has expired by the next one.
    resetPastShowsFilterCache();
    edit(options);
    for (let pass = 0; pass < measured; pass++) {
      if (pass > 0) resetPastShowsFilterCache();
      await Promise.all(APP_POLL_TABLES.map(table => table.sync('')));
    }
    const app = appServer.requests.slice(before).map(normalizeRequest).sort();

    const readerOptions: MutableOptions = { ...base };
    const readerServer = createFakePostgrest(readerOptions);
    const user = new LoadVirtualUser(
      {
        supabaseUrl: FIXTURE_URL,
        anonKey: FIXTURE_ANON_KEY,
        accessToken: 'fixture-secretary-token',
        role: 'secretary',
        fetchImpl: readerServer.fetch,
      },
      LOAD_CLASS_AUTHENTICATED_COLUMN_SELECT
    );
    await user.syncOnce();
    await user.syncOnce();
    const readerBefore = readerServer.requests.length;
    edit(readerOptions);
    for (let pass = 0; pass < measured; pass++) await user.syncOnce();
    const reader = readerServer.requests.slice(readerBefore).map(normalizeRequest).sort();
    return { app, reader };
  }

  it('makes no follow-up read for a class it already holds unchanged', async () => {
    const { app, reader } = await secondPass(() => undefined);

    expect(app.filter(isFollowUp)).toEqual([]);
    expect(reader.filter(isFollowUp)).toEqual([]);
    expect(reader).toEqual(app);
  });

  it('asks again for a class whose enrichment inputs changed, as the application does', async () => {
    const { app, reader } = await secondPass(options => {
      options.classElement = 'Interior';
    });

    expect(app.filter(isFollowUp).length).toBeGreaterThan(0);
    expect(reader.filter(isFollowUp)).toEqual(app.filter(isFollowUp));
  });

  // The overlap re-returns the newest assignment on every pass; the application invalidates only
  // for one new or changed (MYK9-3035), and the reader mirrors it.
  it('makes no follow-up read when the overlap repeats an unchanged judge assignment', async () => {
    const { app, reader } = await secondPass(() => undefined, { assignments: true });

    expect(app.filter(isFollowUp)).toEqual([]);
    expect(reader.filter(isFollowUp)).toEqual([]);
  });

  it('asks again for a show whose judge assignment changed, as the application does', async () => {
    const { app, reader } = await secondPass(
      options => {
        options.assignmentUpdatedAt = '2026-10-01T13:00:00.000Z';
      },
      // Classes and assignments sync at once, so the class lookup may still hit the cache the
      // assignment delta is dropping; the next pass asks.
      { assignments: true, measured: 2 }
    );

    expect(app.filter(isFollowUp).length).toBeGreaterThan(0);
    expect(reader.filter(isFollowUp)).toEqual(app.filter(isFollowUp));
  });

  it('asks again for a class whose judge was removed, which no assignments delta shows', async () => {
    const { app, reader } = await secondPass(
      options => {
        options.classJudgeAssignments = [];
      },
      { assignments: true }
    );

    expect(app.filter(isFollowUp).length).toBeGreaterThan(0);
    expect(reader.filter(isFollowUp)).toEqual(app.filter(isFollowUp));
  });

  it("trusts a class's enrichment for the application's time only", async () => {
    const { CLASS_ENRICHMENT_TTL_MS } = await import('@/services/replication/classEnrichmentCache');
    const { ENRICHMENT_TTL_MS } = await import('./loadVirtualUserEnrichmentCache');
    expect(ENRICHMENT_TTL_MS).toBe(CLASS_ENRICHMENT_TTL_MS);
  });
});

describe('constants the reader copies from the application', () => {
  it("keeps the harness class column list identical to the application's", () => {
    // The harness holds a copy because importing the real constant pulls in
    // supabaseClient, which reads import.meta.env and breaks Playwright
    // discovery. This is what stops the copy drifting into a query the
    // application never issues.
    expect(LOAD_CLASS_AUTHENTICATED_COLUMN_SELECT).toBe(CLASS_AUTHENTICATED_COLUMN_SELECT);
  });

  it('polls at the replication layer cadence', async () => {
    const { SYNC_INTERVAL_MS } = await import('@myk9/replication');
    expect(VIRTUAL_USER_SYNC_INTERVAL_MS).toBe(SYNC_INTERVAL_MS);
  });

  it("re-scans ids at the application's interval", async () => {
    const { ID_SCAN_INTERVAL_MS } = await import('@/services/replication/idScanCadence');
    expect(VIRTUAL_USER_ID_SCAN_INTERVAL_MS).toBe(ID_SCAN_INTERVAL_MS);
  });

  it('polls the subscribed cadence over the same bounds as the app (MYK9-1305)', () => {
    expect(VIRTUAL_USER_SLOW_POLL_MIN_MS).toBe(SLOW_POLL_MIN_MS);
    expect(VIRTUAL_USER_SLOW_POLL_MAX_MS).toBe(SLOW_POLL_MAX_MS);
  });

  it('overlaps each delta with the same buffer the engine uses', () => {
    expect(INCREMENTAL_BUFFER_MS).toBe(REPLICATION_INCREMENTAL_BUFFER_MS);
    expect(INCREMENTAL_BUFFER_MS_HIGH_CHURN).toBe(REPLICATION_INCREMENTAL_BUFFER_MS_HIGH_CHURN);
  });
});

// MYK9-1301: the engine counts on a cadence, so the reader must, or the
// before/after rehearsal measures a count the app no longer sends.
describe("virtual reader follows the engine's count cadence", () => {
  const COUNTED_TABLES = ['shows', 'trials', 'classes', 'judge_assignments', 'waitlist_entries'];

  async function countHeads(
    passMinutes: number[],
    countEveryPass: boolean,
    { seed = true, table }: { seed?: boolean; table?: string } = {}
  ): Promise<number> {
    const server = createFakePostgrest({ seedCountedTables: seed });
    const user = new LoadVirtualUser(
      {
        supabaseUrl: FIXTURE_URL,
        anonKey: FIXTURE_ANON_KEY,
        accessToken: 'fixture-secretary-token',
        role: 'secretary',
        fetchImpl: server.fetch,
        countEveryPass,
      },
      LOAD_CLASS_AUTHENTICATED_COLUMN_SELECT
    );
    const realNow = Date.now();
    const clock = vi.spyOn(Date, 'now');
    for (const minute of passMinutes) {
      clock.mockReturnValue(realNow + minute * 60_000);
      await user.syncOnce();
    }
    return server.requests
      .map(normalizeRequest)
      .filter(request =>
        (table ? [table] : COUNTED_TABLES).some(t => request.startsWith(`HEAD /rest/v1/${t}`))
      ).length;
  }

  const minutes = Array.from({ length: 12 }, (_, i) => i);

  it('counts twice across 11 simulated minutes: the first pass and after the interval', async () => {
    expect(await countHeads(minutes, false)).toBe(2 * COUNTED_TABLES.length);
  });

  it('counts an empty table once, then on the cadence: the server reported it empty (MYK9-3037)', async () => {
    expect(await countHeads(minutes, false, { seed: false, table: 'waitlist_entries' })).toBe(2);
    expect(await countHeads(minutes, false, { seed: true, table: 'waitlist_entries' })).toBe(2);
  });

  it('counts on every pass when the flag is off', async () => {
    expect(await countHeads(minutes, true)).toBe(minutes.length * COUNTED_TABLES.length);
  });

  type MutableOptions = { -readonly [K in keyof FakePostgrestOptions]: FakePostgrestOptions[K] };

  /** One reader over `server`, passes at the given simulated minutes; `before` runs ahead of each. */
  async function runPasses(
    options: MutableOptions,
    passMinutes: number[],
    before: (minute: number) => void
  ): Promise<string[]> {
    const server = createFakePostgrest(options);
    const user = new LoadVirtualUser(
      {
        supabaseUrl: FIXTURE_URL,
        anonKey: FIXTURE_ANON_KEY,
        accessToken: 'fixture-secretary-token',
        role: 'secretary',
        fetchImpl: server.fetch,
      },
      LOAD_CLASS_AUTHENTICATED_COLUMN_SELECT
    );
    const realNow = Date.now();
    const clock = vi.spyOn(Date, 'now');
    for (const minute of passMinutes) {
      clock.mockReturnValue(realNow + minute * 60_000);
      before(minute);
      await user.syncOnce();
    }
    return server.requests.map(normalizeRequest);
  }

  const headsOf = (requests: string[], table: string) =>
    requests.filter(request => request.startsWith(`HEAD /rest/v1/${table}`)).length;

  it('counts again after a delta that filled a page, until a count succeeds', async () => {
    const options: MutableOptions = { seedCountedTables: true, fullPageDeltaTable: 'trials' };
    const requests = await runPasses(options, [0, 1, 2, 3], minute => {
      if (minute >= 1) options.fullPageDeltaTable = undefined;
    });
    // Pass 0 counts (first) and sees a full page; pass 1 counts (debt) and sees a
    // short one; passes 2 and 3 are inside the interval.
    expect(headsOf(requests, 'trials')).toBe(2);
  });

  it('does not stamp the count when its table pass then fails, so the next pass counts again', async () => {
    const options: MutableOptions = { seedCountedTables: true };
    const requests = await runPasses(options, [0, 11, 12], minute => {
      options.failDeltaTable = minute === 11 ? 'waitlist_entries' : undefined;
    });
    // 0: first count. 11: due, HEAD ok but the delta fails: not recorded.
    // 12: still due, so it counts again.
    expect(headsOf(requests, 'waitlist_entries')).toBe(3);
  });
});

describe("virtual reader follows the application's id-scan cadence (MYK9-1302)", () => {
  async function idScans(
    passMinutes: number[],
    idScanEveryPass: boolean,
    { seed = true }: { seed?: boolean } = {}
  ): Promise<Record<string, number>> {
    const server = createFakePostgrest({ seedCountedTables: true, seedScannedTables: seed });
    const user = new LoadVirtualUser(
      {
        supabaseUrl: FIXTURE_URL,
        anonKey: FIXTURE_ANON_KEY,
        accessToken: 'fixture-secretary-token',
        role: 'secretary',
        fetchImpl: server.fetch,
        ...(idScanEveryPass ? { idScanEveryPass: true } : {}),
      },
      LOAD_CLASS_AUTHENTICATED_COLUMN_SELECT
    );
    const realNow = Date.now();
    const clock = vi.spyOn(Date, 'now');
    for (const minute of passMinutes) {
      clock.mockReturnValue(realNow + minute * 60_000);
      await user.syncOnce();
    }
    const requests = server.requests.map(normalizeRequest);
    // One scan is one first page; the continuation (`id=gt.<last>`) that ends it is not another.
    const scans = (table: string) =>
      requests.filter(
        line =>
          new RegExp(`GET /rest/v1/${table} .*select=id$`).test(line) && !/[ &]id=gt\./.test(line)
      ).length;
    return {
      dogs: scans('dogs'),
      dog_registrations: scans('dog_registrations'),
      clubs: scans('clubs'),
    };
  }

  it('scans on the first pass only within the hour, and again once the hour is up', async () => {
    expect(await idScans([0, 1, 2], false)).toEqual({ dogs: 1, dog_registrations: 1, clubs: 1 });
    expect(await idScans([0, 1, 61], false)).toEqual({ dogs: 2, dog_registrations: 2, clubs: 2 });
  });

  it('scans on every pass when the flag is off', async () => {
    expect(await idScans([0, 1, 2], true)).toEqual({ dogs: 3, dog_registrations: 3, clubs: 3 });
  });

  it('scans on every pass while an uncounted replica is empty; a counted-empty table scans once (MYK9-3037)', async () => {
    // dogs and clubs have no engine count, so an empty replica cannot be proven empty and still
    // forces a full sync each pass; dog_registrations is counted, and the server said 0.
    expect(await idScans([0, 1, 2], false, { seed: false })).toEqual({
      dogs: 3,
      dog_registrations: 1,
      clubs: 3,
    });
  });
});

describe('virtual reader skips the delta reads the application skips (MYK9-3017)', () => {
  type MutableOptions = { -readonly [K in keyof FakePostgrestOptions]: FakePostgrestOptions[K] };
  const SEEDED: FakePostgrestOptions = {
    seedCountedTables: true,
    seedScannedTables: true,
    seedArmbands: true,
  };

  beforeEach(() => {
    resetChangeProbeReads();
  });

  /** The provider's untargeted pass: one probe, then every table with its own answer. */
  async function appPass(): Promise<void> {
    const answers = await probeTableChanges(REPLICATED_TABLES, '');
    const results = await Promise.all(
      REPLICATED_TABLES.map(({ name, table }) => {
        const probe = answers.get(name);
        return table.sync('', probe ? { changeProbe: probe } : undefined);
      })
    );
    expect(results.filter(result => !result.success).map(result => result.tableName)).toEqual([]);
  }

  /** Each side's requests, pass by pass, against identical servers; `edit` changes a server before a pass. */
  async function passes(
    count: number,
    options: FakePostgrestOptions,
    edit: (pass: number, server: MutableOptions) => void = () => undefined
  ) {
    const appOptions = { ...options } as MutableOptions;
    const appServer = createFakePostgrest(appOptions);
    wire.fetch = appServer.fetch;
    const app: string[][] = [];
    for (let pass = 0; pass < count; pass++) {
      edit(pass, appOptions);
      resetPastShowsFilterCache();
      const before = appServer.requests.length;
      await appPass();
      app.push(appServer.requests.slice(before).map(normalizeRequest).sort());
    }

    const readerOptions = { ...options } as MutableOptions;
    const readerServer = createFakePostgrest(readerOptions);
    const user = new LoadVirtualUser(
      {
        supabaseUrl: FIXTURE_URL,
        anonKey: FIXTURE_ANON_KEY,
        accessToken: 'fixture-secretary-token',
        role: 'secretary',
        fetchImpl: readerServer.fetch,
      },
      LOAD_CLASS_AUTHENTICATED_COLUMN_SELECT
    );
    const reader: string[][] = [];
    for (let pass = 0; pass < count; pass++) {
      edit(pass, readerOptions);
      const before = readerServer.requests.length;
      await user.syncOnce();
      reader.push(readerServer.requests.slice(before).map(normalizeRequest).sort());
    }
    return { app, reader };
  }

  /** Every probed table; armbands is seeded too, so it is warm and probed from pass 1. */
  const PROBED = Object.keys(APP_CHANGE_PROBE_TABLES);

  it("probes the application's tables, in the provider's order", () => {
    expect(HARNESS_CHANGE_PROBE_TABLES).toEqual(
      REPLICATED_TABLES.map(({ name }) => name).filter(name => name in APP_CHANGE_PROBE_TABLES)
    );
  });

  const probes = (requests: string[]) =>
    requests.filter(line => line.startsWith('POST /rest/v1/rpc/replication_changes_since'));
  const deltaReads = (requests: string[], table: string) =>
    requests.filter(
      line => line.startsWith(`GET /rest/v1/${table} `) && line.includes('updated_at=gt.')
    );

  it('sends no probe cold, probes and reads on the next pass, and skips once the read has settled', async () => {
    const { app, reader } = await passes(3, SEEDED);

    expect(reader).toEqual(app);
    expect(probes(app[0])).toEqual([]);
    expect(probes(app[1])).toHaveLength(1);
    expect(deltaReads(app[1], 'dogs')).toHaveLength(1);
    expect(probes(app[2])).toHaveLength(1);
    for (const table of PROBED) expect(deltaReads(app[2], table)).toEqual([]);
    // Tables whose rows carry values from other tables are never probed, so they still read.
    expect(deltaReads(app[2], 'classes')).toHaveLength(1);
    expect(deltaReads(app[2], 'judge_assignments')).toHaveLength(1);
  });

  it('reads a table the probe says changed', async () => {
    const { app, reader } = await passes(3, { ...SEEDED, probeChanged: ['dogs'] });

    expect(reader).toEqual(app);
    expect(deltaReads(app[2], 'dogs')).toHaveLength(1);
    expect(deltaReads(app[2], 'shows')).toEqual([]);
  });

  it('reads every table when the probe fails after earlier passes had settled', async () => {
    // Passes 0-2 settle every probed table; the probe then fails on pass 3, and nothing skips.
    const { app, reader } = await passes(4, SEEDED, (pass, server) => {
      server.failProbe = pass === 3;
    });

    expect(reader).toEqual(app);
    expect(deltaReads(app[2], 'shows')).toEqual([]);
    expect(probes(app[3])).toHaveLength(1);
    for (const table of PROBED) expect(deltaReads(app[3], table)).toHaveLength(1);
  });

  it('keeps reading while the last read started inside the overlap window, by server time', async () => {
    // The seeded rows are at 2026-01-01T00:00:00Z; a read at +30 s has not passed W + 60 s.
    const { app, reader } = await passes(3, {
      ...SEEDED,
      probeServerNow: '2026-01-01T00:00:30.000Z',
    });

    expect(reader).toEqual(app);
    expect(deltaReads(app[2], 'shows')).toHaveLength(1);
  });
});
