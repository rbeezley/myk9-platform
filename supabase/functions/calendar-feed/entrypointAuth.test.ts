import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * MYK9-2954: the calendar feed's URL is the credential. Runs the REAL handler
 * against a recording fake client: bad / unknown / revoked tokens read nothing
 * and look identical, and a good token reads schedule columns only.
 */
let handler: ((req: Request) => Promise<Response>) | undefined;
const createClient = vi.fn();

vi.mock('https://deno.land/std@0.168.0/http/server.ts', () => ({
  serve: (fn: (req: Request) => Promise<Response>) => {
    handler = fn;
  },
}));
vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: (...args: unknown[]) => createClient(...args),
}));

const TOKEN = 'a'.repeat(64);
const SHOW_ID = 'show-1';

type Recorded = {
  table: string;
  selects: string[];
  filters: Array<[string, unknown]>;
  inFilters: Array<[string, unknown]>;
  orFilters: string[];
};
let recorded: Recorded[] = [];
let tokenRow: Record<string, unknown> | null = null;
let entryRows: unknown[] = [];
let dogRows: Array<{ id: string; owner_id: string | null; co_owner_id: string | null }> = [];
let failingTable: string | null = null;

/** PostgREST's `max_rows` (supabase/config.toml): one response never holds more. */
const MAX_ROWS = 1000;

const entryRow = (
  id: string,
  dogId: string,
  classId: string,
  className: string,
  handlerId: string | null = null,
  callName = dogId
) => ({
  id,
  dog_id: dogId,
  handler_id: handlerId,
  armband: 101,
  dog: { call_name: callName },
  class: classRow(classId, className),
});
const dogRow = (id: string, ownerId: string, coOwnerId: string | null = null) => ({
  id,
  owner_id: ownerId,
  co_owner_id: coOwnerId,
});

const classRow = (id: string, name: string) => ({
  id,
  name,
  start_time: '09:00:00',
  estimated_duration: 30,
  actual_start_time: null,
  actual_end_time: null,
  trial_id: 't1',
});

function fakeClient() {
  return {
    from: (table: string) => {
      const rec: Recorded = { table, selects: [], filters: [], inFilters: [], orFilters: [] };
      recorded.push(rec);
      let range: [number, number] = [0, MAX_ROWS - 1];
      const rowsOf = () => {
        let rows = (table === 'entries' ? entryRows : dogRows) as Array<Record<string, unknown>>;
        if (table === 'entries') {
          for (const [column, values] of rec.inFilters) {
            if (column === 'class.trial_id') continue;
            rows = rows.filter(row => (values as unknown[]).includes(row[column]));
          }
        }
        if (table === 'dogs') {
          rows = rows.filter(row =>
            rec.orFilters.some(filter =>
              filter.split(',').some(term => {
                const [column, , value] = term.split('.');
                return row[column!] === value;
              })
            )
          );
        }
        return rows.slice(range[0], Math.min(range[1] + 1, range[0] + MAX_ROWS));
      };
      const result = () => {
        if (table === failingTable) return { data: null, error: { message: 'boom' } };
        if (table === 'calendar_feed_tokens') return { data: tokenRow, error: null };
        if (table === 'shows') {
          return {
            data: {
              id: SHOW_ID,
              name: 'Spring Show',
              trials: [
                { id: 't1', name: 'Day 1', date: '2030-05-01', timezone: 'America/Chicago' },
              ],
            },
            error: null,
          };
        }
        if (table === 'people') return { data: { id: 'p1' }, error: null };
        return { data: rowsOf(), error: null };
      };
      const chain: Record<string, unknown> = {
        select: (columns: string) => {
          rec.selects.push(columns);
          return chain;
        },
        update: () => chain,
        eq: (column: string, value: unknown) => {
          rec.filters.push([column, value]);
          return chain;
        },
        is: () => chain,
        in: (column: string, values: unknown) => {
          rec.inFilters.push([column, values]);
          return chain;
        },
        or: (filter: string) => {
          rec.orFilters.push(filter);
          return chain;
        },
        not: () => chain,
        order: () => chain,
        range: (from: number, to: number) => {
          range = [from, to];
          return chain;
        },
        maybeSingle: async () => result(),
        then: (resolve?: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve),
      };
      return chain;
    },
  };
}

beforeAll(async () => {
  vi.stubGlobal('Deno', {
    env: {
      get: (name: string) =>
        ({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srv' })[name],
    },
  });
  await import('./index.ts');
});

beforeEach(() => {
  recorded = [];
  tokenRow = null;
  entryRows = [];
  dogRows = [];
  failingTable = null;
  createClient.mockReset();
  createClient.mockImplementation(() => fakeClient());
});

const get = (query: string, method = 'GET') =>
  handler!(new Request(`https://example.com/calendar-feed${query}`, { method }));

describe('calendar-feed token gate', () => {
  it('registered a handler', () => {
    expect(handler).toBeTypeOf('function');
  });

  it.each(['', '?token=', '?token=abc', `?token=${'A'.repeat(64)}`, `?token=${'a'.repeat(63)}`])(
    'answers 404 and opens no database client for a malformed token (%s)',
    async query => {
      const response = await get(query);
      expect(response.status).toBe(404);
      expect(createClient).not.toHaveBeenCalled();
      expect(recorded).toHaveLength(0);
    }
  );

  it('answers the same 404 for an unknown and a revoked token, and never reads the show', async () => {
    const unknown = await get(`?token=${TOKEN}`);
    const unknownBody = await unknown.text();

    tokenRow = { id: 'tk1', user_id: 'u1', show_id: SHOW_ID, revoked_at: '2020-01-01T00:00:00Z' };
    const revoked = await get(`?token=${TOKEN}`);
    const revokedBody = await revoked.text();

    expect(unknown.status).toBe(404);
    expect(revoked.status).toBe(404);
    expect(revokedBody).toBe(unknownBody);
    expect(recorded.map(r => r.table).every(t => t === 'calendar_feed_tokens')).toBe(true);
  });

  it('refuses methods other than GET and HEAD before touching the database', async () => {
    for (const method of ['POST', 'PUT', 'DELETE']) {
      const response = await handler!(
        new Request(`https://example.com/calendar-feed?token=${TOKEN}`, { method })
      );
      expect(response.status).toBe(405);
    }
    expect(createClient).not.toHaveBeenCalled();
  });

  it('serves a valid token from schedule columns only', async () => {
    tokenRow = { id: 'tk1', user_id: 'u1', show_id: SHOW_ID, revoked_at: null };
    const response = await get(`?token=${TOKEN}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain('text/calendar');

    const selects = recorded
      .filter(r => r.table !== 'calendar_feed_tokens')
      .flatMap(r => r.selects);
    expect(selects.length).toBeGreaterThan(0);
    for (const columns of selects) {
      expect(columns).not.toMatch(/\*/);
      expect(columns).not.toMatch(
        /fee|price|amount|paid|payment|refund|score|result|placement|qualif|email|phone|entry_status|note/i
      );
    }
  });

  it('scopes every read to the token holder: their token, their show, their account', async () => {
    tokenRow = { id: 'tk1', user_id: 'u1', show_id: SHOW_ID, revoked_at: null };
    await get(`?token=${TOKEN}`);
    const filtersOf = (table: string) =>
      recorded.filter(r => r.table === table).flatMap(r => r.filters);
    expect(filtersOf('calendar_feed_tokens')).toContainEqual(['token', TOKEN]);
    expect(filtersOf('shows')).toContainEqual(['id', SHOW_ID]);
    expect(filtersOf('people')).toContainEqual(['auth_user_id', 'u1']);
    const entryReads = recorded.filter(r => r.table === 'entries');
    expect(entryReads).not.toHaveLength(0);
    for (const entries of entryReads) {
      expect(entries.inFilters).toContainEqual(['class.trial_id', ['t1']]);
      expect(entries.inFilters).toContainEqual(['handler_id', ['p1']]);
    }
  });

  it("puts only the token holder's own classes in the calendar, never another exhibitor's", async () => {
    tokenRow = { id: 'tk1', user_id: 'u1', show_id: SHOW_ID, revoked_at: null };
    dogRows = [dogRow('mine', 'p1'), dogRow('stranger', 'p2')];
    entryRows = [
      entryRow('e1', 'mine', 'c1', 'Mine Interior'),
      entryRow('e2', 'stranger', 'c2', 'Stranger Exterior', 'p2'),
    ];
    const response = await get(`?token=${TOKEN}`);
    const ics = await response.text();
    expect(response.status).toBe(200);
    expect(ics).toContain('Mine Interior');
    expect(ics).not.toContain('Stranger');
    expect(ics).not.toContain('c2');
  });

  const feed = async () => {
    tokenRow = { id: 'tk1', user_id: 'u1', show_id: SHOW_ID, revoked_at: null };
    const response = await get(`?token=${TOKEN}`);
    return { response, ics: await response.text() };
  };
  const eventCount = (ics: string) => ics.split('BEGIN:VEVENT').length - 1;

  it('includes owned, co-owned and handled-only runs, once each', async () => {
    dogRows = [dogRow('owned', 'p1'), dogRow('shared', 'p2', 'p1'), dogRow('other', 'p2')];
    entryRows = [
      // Owner who also handles: matched by both reads, still one dog in the class.
      entryRow('e1', 'owned', 'c1', 'Owned Interior', 'p1', 'Biscuit'),
      entryRow('e2', 'shared', 'c2', 'Shared Exterior'),
      entryRow('e3', 'other', 'c3', 'Handled Container', 'p1'),
    ];
    const { ics } = await feed();
    expect(eventCount(ics)).toBe(3);
    expect(ics).toContain('Owned Interior');
    expect(ics).toContain('Shared Exterior');
    expect(ics).toContain('Handled Container');
    expect(ics).toContain('Biscuit');
  });

  it('never reads the whole show: every entry read names the subscriber or their dogs', async () => {
    dogRows = [dogRow('mine', 'p1'), dogRow('stranger', 'p2')];
    await feed();
    const narrowedBy = recorded
      .filter(r => r.table === 'entries')
      .map(r => r.inFilters.filter(([column]) => column !== 'class.trial_id'));
    expect(narrowedBy).toEqual([[['handler_id', ['p1']]], [['dog_id', ['mine']]]]);
  });

  // Each path alone: rows both reads match would let one read hide the other stopping early.
  it.each([
    ['owned', 'p1', null],
    ['handled', 'p2', 'p1'],
  ])(
    'returns every class of a subscriber with more than 1,000 %s entries',
    async (_, ownerId, handlerId) => {
      dogRows = Array.from({ length: 1205 }, (_unused, i) => dogRow(`d${i}`, ownerId!));
      // Owned runs all sit on one dog, so a single `.in()` chunk has to page.
      const dogFor = (i: number) => (handlerId ? `d${i}` : 'd0');
      entryRows = dogRows.map((_dog, i) =>
        entryRow(`e${String(i).padStart(4, '0')}`, dogFor(i), `c${i}`, `Class ${i}`, handlerId)
      );
      const { ics } = await feed();
      expect(eventCount(ics)).toBe(1205);
    }
  );

  it.each(['people', 'dogs', 'entries'])(
    'answers 503, never a partial or empty calendar, when the %s read fails',
    async table => {
      dogRows = [dogRow('mine', 'p1')];
      failingTable = table;
      const { response } = await feed();
      expect(response.status).toBe(503);
    }
  );

  it('counts a GET as a fetch but not a HEAD', async () => {
    tokenRow = { id: 'tk1', user_id: 'u1', show_id: SHOW_ID, revoked_at: null };
    await get(`?token=${TOKEN}`, 'HEAD');
    const tokenTouches = (calls: Recorded[]) =>
      calls.filter(r => r.table === 'calendar_feed_tokens');
    expect(tokenTouches(recorded)).toHaveLength(1); // lookup only

    recorded = [];
    await get(`?token=${TOKEN}`, 'GET');
    expect(tokenTouches(recorded)).toHaveLength(2); // lookup + last_fetched_at update
  });
});
