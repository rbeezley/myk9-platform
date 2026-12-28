/**
 * A recording stand-in for PostgREST, shared by the fidelity test's two sides: the
 * application's real replicated tables and the harness's virtual reader both talk
 * to one of these, so any difference in what they ask for is theirs alone.
 *
 * It answers just enough for every follow-up read to fire. The classes delta
 * returns one class, because a delta with rows is what triggers the enrichment
 * reads; the enrichment trial lookups return that class's trial; everything else
 * is an empty, successful answer.
 */

export const FIXTURE_URL = 'https://fixture.supabase.co';
export const FIXTURE_ANON_KEY = 'fixture-anon-key';
export const FIXTURE_SHOW_ID = 'dededede-0000-0000-0000-000000000010';
export const FIXTURE_TRIAL_ID = 'dededede-0000-0000-0000-000000000021';
export const FIXTURE_CLASS_ID = 'dededede-0000-0000-0000-000000000031';

export interface FakePostgrestOptions {
  /** Answer the first dogs id scan with a full page, so the scan must page. */
  readonly fullDogIdPage?: boolean;
  /** Fail every request to this table with a 500. */
  readonly failTable?: string;
  /**
   * Answer every counted table's delta with one row, so the reader's replica is
   * not empty (an empty replica forces a count on every pass, as the engine does).
   */
  readonly seedCountedTables?: boolean;
  /**
   * Answer the dogs, dog_registrations and clubs deltas with one row, so the
   * reader's replica is not empty (an empty replica scans ids on every pass).
   */
  readonly seedScannedTables?: boolean;
  /** Answer this table's first delta page with a full page (1000 rows), then an empty continuation. */
  readonly fullPageDeltaTable?: string;
  /**
   * Answer every classes read with the fixture class, as a warm device's overlap does on each
   * pass (MYK9-3028). Without it the fixture answers only a delta, which a cold app skips.
   */
  readonly classOnEveryRead?: boolean;
  /** Answer every judge_assignments read with one assignment, as the overlap re-returns the newest. */
  readonly assignmentOnEveryRead?: boolean;
  /** Change an assignment's `updated_at` between passes to edit it. */
  assignmentUpdatedAt?: string;
  /** The assignments embedded in the fixture class; remove one between passes to clear a judge. */
  classJudgeAssignments?: Array<{ id: string; person_id: string; status: string }>;
  /** The fixture class's element; change it between passes to edit the class. */
  classElement?: string;
  /** Fail this table's GETs (the delta) with a 500 while its HEAD count still answers. */
  readonly failDeltaTable?: string;
  /**
   * MYK9-3017: the change probe's answer. Every asked table answers `false` unless named in
   * `probeChanged`; `server_now` is `probeServerNow`, by default long after every fixture row.
   */
  probeChanged?: readonly string[];
  readonly probeServerNow?: string;
  /** Fail the change probe with a 500 (mutable: fail it from a later pass on). */
  failProbe?: boolean;
  /** Answer the armbands read with one assigned armband, so the reader's replica is warm. */
  readonly seedArmbands?: boolean;
}

const COUNTED_TABLES = ['shows', 'trials', 'classes', 'judge_assignments', 'waitlist_entries'];
const SCANNED_TABLES = ['dogs', 'dog_registrations', 'clubs'];

export interface FakePostgrest {
  readonly fetch: typeof fetch;
  /** `METHOD url` (plus the body of a write) per request, in arrival order. */
  readonly requests: string[];
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

function pad(index: number): string {
  return `aaaaaaaa-0000-0000-0000-${String(index).padStart(12, '0')}`;
}

export function createFakePostgrest(options: FakePostgrestOptions = {}): FakePostgrest {
  const requests: string[] = [];
  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const url = new URL(typeof input === 'string' ? input : input.toString());
    requests.push(
      method === 'GET' || method === 'HEAD'
        ? `${method} ${url.pathname}${url.search}`
        : `${method} ${url.pathname}${url.search} ${String(init?.body ?? '')}`
    );
    const table = url.pathname.replace('/rest/v1/', '').split('/')[0];
    if (url.pathname === '/rest/v1/rpc/replication_changes_since') {
      if (options.failProbe) return json({ message: 'fixture probe failure' }, 500);
      const asked = (JSON.parse(String(init?.body ?? '{}')) as { p_watermarks?: object })
        .p_watermarks;
      return json({
        server_now: options.probeServerNow ?? '2030-01-01T00:00:00.000Z',
        changed: Object.fromEntries(
          Object.keys(asked ?? {}).map(name => [
            name,
            options.probeChanged?.includes(name) ?? false,
          ])
        ),
      });
    }
    if (table === options.failTable) return json({ message: 'fixture failure' }, 500);
    if (table === options.failDeltaTable && method === 'GET') {
      return json({ message: 'fixture delta failure' }, 500);
    }
    if (table === options.fullPageDeltaTable && method === 'GET') {
      // MYK9-2252: the readers page, so the continuation (the keyset `or` filter)
      // finds the table drained; a full page on every request would never end.
      if (url.searchParams.has('or')) return json([]);
      return json(
        Array.from({ length: 1000 }, (_, i) => ({
          id: `${table}-full-${i}`,
          updated_at: '2026-01-01T00:00:00.000Z',
        }))
      );
    }
    // MYK9-2252: a pager ends on an empty page, so a continuation (the keyset `or`
    // filter, or the id scan's `id > last`) finds the seeded table drained.
    const continuation = url.searchParams.has('or') || url.searchParams.has('id');
    // The completed-shows lookup (MYK9-2933) finds none: staff load tests hold no completed show.
    const completedLookup = url.searchParams.get('status') === 'eq.completed';
    if (
      options.seedCountedTables &&
      method === 'GET' &&
      COUNTED_TABLES.includes(table) &&
      !completedLookup
    ) {
      return continuation
        ? json([])
        : json([
            {
              id: `${table}-seed`,
              updated_at: '2026-01-01T00:00:00.000Z',
              // MYK9-3675: the server answers a show with its club embedded.
              ...(table === 'shows' ? { club: { is_demo: false } } : {}),
            },
          ]);
    }
    if (options.seedArmbands && method === 'GET' && table === 'armbands') {
      return continuation
        ? json([])
        : json([
            { id: 'armbands-seed', is_available: false, updated_at: '2026-01-01T00:00:00.000Z' },
          ]);
    }
    if (options.seedScannedTables && method === 'GET' && SCANNED_TABLES.includes(table)) {
      return continuation
        ? json([])
        : json([{ id: `${table}-seed`, updated_at: '2026-01-01T00:00:00.000Z' }]);
    }
    // Head count: the engine only needs the header.
    if (method === 'HEAD')
      return new Response(null, { status: 200, headers: { 'Content-Range': '*/0' } });
    const select = url.searchParams.get('select') ?? '';
    const isDelta = url.search.includes('updated_at=gt.') || url.search.includes('updated_at.gt.');
    if (table === 'trials' && select !== '*') {
      return json([{ id: FIXTURE_TRIAL_ID, show_id: FIXTURE_SHOW_ID, registry_id: 'AKC' }]);
    }
    if (
      table === 'classes' &&
      method === 'GET' &&
      (isDelta || (options.classOnEveryRead && !url.searchParams.has('or')))
    ) {
      return json([
        {
          id: FIXTURE_CLASS_ID,
          trial_id: FIXTURE_TRIAL_ID,
          name: 'Fixture class',
          element: options.classElement ?? 'Container',
          level: 'Novice',
          status: 'open',
          allow_waitlist: false,
          updated_at: '2026-10-01T12:00:00.000Z',
          judge_assignments: options.classJudgeAssignments ?? [],
        },
      ]);
    }
    if (
      table === 'judge_assignments' &&
      method === 'GET' &&
      options.assignmentOnEveryRead &&
      !url.searchParams.has('or')
    ) {
      return json([
        {
          id: 'dededede-0000-0000-0000-000000000041',
          show_id: FIXTURE_SHOW_ID,
          class_id: FIXTURE_CLASS_ID,
          status: 'confirmed',
          updated_at: options.assignmentUpdatedAt ?? '2026-10-01T11:00:00.000Z',
        },
      ]);
    }
    if (table === 'dogs' && select === 'id' && options.fullDogIdPage) {
      return json(
        url.searchParams.has('id')
          ? []
          : Array.from({ length: 1000 }, (_, index) => ({ id: pad(index) }))
      );
    }
    return json([]);
  }) as typeof fetch;
  return { fetch: fakeFetch, requests };
}

/**
 * The parts of a request that are the same on every run and every side: host and
 * credentials gone, query parameters sorted (their order carries no meaning) and
 * every timestamp watermark replaced.
 */
export function normalizeRequest(line: string): string {
  const [method, target, ...body] = line.split(' ');
  const url = new URL(target, FIXTURE_URL);
  const params = [...url.searchParams.entries()]
    .map(
      ([key, value]) =>
        `${key}=${value.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<ts>').replace(/\s+/g, '')}`
    )
    .sort();
  return [method, url.pathname, params.join('&'), ...body].join(' ');
}
