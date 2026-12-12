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
};
let recorded: Recorded[] = [];
let tokenRow: Record<string, unknown> | null = null;

function fakeClient() {
  return {
    from: (table: string) => {
      const rec: Recorded = { table, selects: [], filters: [], inFilters: [] };
      recorded.push(rec);
      const result = () => {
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
        return { data: [], error: null };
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
        not: () => chain,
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
    const entries = recorded.find(r => r.table === 'entries');
    expect(entries?.inFilters).toContainEqual(['class.trial_id', ['t1']]);
  });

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
