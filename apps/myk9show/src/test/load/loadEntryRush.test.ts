import { describe, expect, it } from 'vitest';
import {
  RUSH_CLEANUP_STATEMENTS,
  RUSH_COUNT_LABELS,
  RUSH_COUNT_SQL,
  RUSH_MAX_EXHIBITORS,
  RUSH_STEPS,
  RUSH_EMAIL_REGEX,
  RUSH_PAYMENT_HISTORY_SQL,
  assertRushTargetAgrees,
  rushPsqlEnv,
  isRushEmail,
  rushPaymentHistory,
  parseRushCounts,
  planRushExhibitor,
  planRushFixture,
  rushDogCount,
  rushDogId,
  rushDogTotal,
  rushEmail,
  rushLeftovers,
  rushRetries,
} from './loadEntryRush';

describe('entry rush fixture plan', () => {
  it('covers the largest step', () => {
    expect(Math.max(...RUSH_STEPS)).toBe(RUSH_MAX_EXHIBITORS);
  });

  it('keeps about 70 percent of exhibitors at one or two dogs and 30 percent at three, at every step', () => {
    for (const step of RUSH_STEPS) {
      const plan = planRushFixture(step);
      const large = plan.filter(entry => entry.dogs.length === 3).length;
      expect(large / step).toBeCloseTo(0.3, 5);
      expect(plan.every(entry => entry.dogs.length >= 1 && entry.dogs.length <= 3)).toBe(true);
    }
  });

  it('has about 10 percent of exhibitors retry mid-flow', () => {
    const retries = planRushFixture(400).filter(entry => entry.retries).length;
    expect(retries).toBe(40);
    expect(rushRetries(5)).toBe(true);
    expect(rushRetries(4)).toBe(false);
  });

  it('gives every exhibitor and dog a distinct deterministic identity', () => {
    const plan = planRushFixture(RUSH_MAX_EXHIBITORS);
    expect(new Set(plan.map(entry => entry.email)).size).toBe(RUSH_MAX_EXHIBITORS);
    const dogIds = plan.flatMap(entry => entry.dogs.map(dog => dog.id));
    expect(new Set(dogIds).size).toBe(dogIds.length);
    expect(rushDogTotal(RUSH_MAX_EXHIBITORS)).toBe(dogIds.length);
    expect(rushEmail(7)).toBe('rush-exhibitor-007@myk9t.com');
    expect(rushDogId(7, 2)).toBe('a1090000-0000-0000-0034-000000000072');
    expect(planRushExhibitor(400).dogs[0]?.id).toBe('a1090000-0000-0000-0034-000000004001');
    expect(rushDogCount(1)).toBe(1);
  });

  it('keeps every dog id inside the range cleanup deletes', () => {
    for (const entry of planRushFixture(RUSH_MAX_EXHIBITORS)) {
      for (const dog of entry.dogs) {
        expect(dog.id >= 'a1090000-0000-0000-0034-000000000000').toBe(true);
        expect(dog.id < 'a1090000-0000-0000-0035-000000000000').toBe(true);
      }
    }
  });

  it('rejects out-of-range requests', () => {
    expect(() => rushEmail(0)).toThrow(RangeError);
    expect(() => rushEmail(401)).toThrow(RangeError);
    expect(() => planRushFixture(0)).toThrow(RangeError);
    expect(() => planRushFixture(401)).toThrow(RangeError);
    expect(() => rushDogId(1, 4)).toThrow(RangeError);
  });
});

describe('entry rush account matching', () => {
  it('matches only fixture addresses', () => {
    expect(isRushEmail('rush-exhibitor-001@myk9t.com')).toBe(true);
    expect(isRushEmail('RUSH-EXHIBITOR-400@MYK9T.COM')).toBe(true);
    expect(isRushEmail('exhibitor@myk9t.com')).toBe(false);
    expect(isRushEmail('rush-exhibitor-1@myk9t.com')).toBe(false);
    expect(isRushEmail('rush-exhibitor-001@example.com')).toBe(false);
    expect(isRushEmail('rush-exhibitor-000@myk9t.com')).toBe(false);
    expect(isRushEmail('rush-exhibitor-401@myk9t.com')).toBe(false);
    expect(isRushEmail('rush-exhibitor-001a@myk9t.com')).toBe(false);
    expect(isRushEmail(undefined)).toBe(false);
  });
});

describe('entry rush target binding', () => {
  const hosted =
    'postgresql://postgres.abcdefghijklmnop@aws-0-us.pooler.supabase.com:5432/postgres';
  const local = 'postgresql://postgres@127.0.0.1:54322/postgres';

  it('accepts a hosted ref whose database names that project', () => {
    expect(() =>
      assertRushTargetAgrees({
        projectRef: 'abcdefghijklmnop',
        dbUrl: hosted,
        supabaseUrlOverride: undefined,
      })
    ).not.toThrow();
    expect(() =>
      assertRushTargetAgrees({
        projectRef: 'abcdefghijklmnop',
        dbUrl: 'postgresql://postgres@db.abcdefghijklmnop.supabase.co:5432/postgres',
        supabaseUrlOverride: undefined,
      })
    ).not.toThrow();
  });

  it('rejects a stale local database for a hosted ref, and the reverse', () => {
    expect(() =>
      assertRushTargetAgrees({
        projectRef: 'abcdefghijklmnop',
        dbUrl: local,
        supabaseUrlOverride: undefined,
      })
    ).toThrow(/loopback/);
    expect(() =>
      assertRushTargetAgrees({
        projectRef: 'local',
        dbUrl: hosted,
        supabaseUrlOverride: 'http://127.0.0.1:54321',
      })
    ).toThrow(/loopback/);
  });

  it('rejects a hosted database for a different project', () => {
    expect(() =>
      assertRushTargetAgrees({
        projectRef: 'zzzzzzzzzzzzzzzz',
        dbUrl: hosted,
        supabaseUrlOverride: undefined,
      })
    ).toThrow(/does not name/);
  });

  it('allows the auth override only for local runs and only on loopback', () => {
    expect(() =>
      assertRushTargetAgrees({
        projectRef: 'local',
        dbUrl: local,
        supabaseUrlOverride: 'http://127.0.0.1:54321',
      })
    ).not.toThrow();
    expect(() =>
      assertRushTargetAgrees({ projectRef: 'local', dbUrl: local, supabaseUrlOverride: undefined })
    ).toThrow(/LOAD_TEST_SUPABASE_URL/);
    expect(() =>
      assertRushTargetAgrees({
        projectRef: 'local',
        dbUrl: local,
        supabaseUrlOverride: 'https://x.supabase.co',
      })
    ).toThrow(/loopback/);
    expect(() =>
      assertRushTargetAgrees({
        projectRef: 'abcdefghijklmnop',
        dbUrl: hosted,
        supabaseUrlOverride: 'http://127.0.0.1:54321',
      })
    ).toThrow(/only allowed for a local/);
  });
});

describe('entry rush psql destination', () => {
  const base = { projectRef: 'abcdefghijklmnop', supabaseUrlOverride: undefined };

  it('returns explicit connection parts for an exact direct host', () => {
    expect(
      assertRushTargetAgrees({
        ...base,
        dbUrl: 'postgresql://postgres@db.abcdefghijklmnop.supabase.co:5432/postgres',
      })
    ).toEqual({
      host: 'db.abcdefghijklmnop.supabase.co',
      port: '5432',
      user: 'postgres',
      database: 'postgres',
    });
  });

  it('requires the pooler user to be exactly postgres.<ref>', () => {
    const pooler = (user: string) =>
      `postgresql://${user}@aws-0-us.pooler.supabase.com:6543/postgres`;
    expect(() =>
      assertRushTargetAgrees({ ...base, dbUrl: pooler('postgres.abcdefghijklmnop') })
    ).not.toThrow();
    expect(() => assertRushTargetAgrees({ ...base, dbUrl: pooler('postgres.other') })).toThrow(
      /does not name/
    );
  });

  it('rejects hosts that merely contain the ref', () => {
    expect(() =>
      assertRushTargetAgrees({
        ...base,
        dbUrl: 'postgresql://postgres@abcdefghijklmnop.evil.example.com/postgres',
      })
    ).toThrow(/does not name/);
  });

  it('rejects routing overrides in the query string or fragment', () => {
    for (const suffix of ['?host=other.example.com', '?hostaddr=10.0.0.1', '?user=x', '#x']) {
      expect(() =>
        assertRushTargetAgrees({
          ...base,
          dbUrl: `postgresql://postgres@db.abcdefghijklmnop.supabase.co:5432/postgres${suffix}`,
        })
      ).toThrow(/query parameters/);
    }
  });

  it('drives psql from explicit parts and strips inherited PG routing variables', () => {
    const env = rushPsqlEnv({ host: 'h', port: '1', user: 'u', database: 'd' }, 'pw', {
      PATH: '/bin',
      PGHOSTADDR: '10.0.0.1',
      PGSERVICE: 's',
      PGOPTIONS: '-c x',
      PGHOST: 'stale',
    });
    expect(env).toEqual({
      PATH: '/bin',
      PGHOST: 'h',
      PGPORT: '1',
      PGUSER: 'u',
      PGDATABASE: 'd',
      PGPASSWORD: 'pw',
    });
  });
});

describe('entry rush cleanup', () => {
  it('scopes every delete to the rush show, club, dog range or email pattern', () => {
    for (const statement of RUSH_CLEANUP_STATEMENTS) {
      expect(statement).toMatch(/a1090000-0000-0000-003[0-4]|rush-exhibitor-/);
      expect(statement).toMatch(/^DELETE FROM /);
    }
  });

  it('never deletes payment history, which is immutable and never refunded automatically', () => {
    const joined = RUSH_CLEANUP_STATEMENTS.join('\n');
    for (const table of [
      'show_payments',
      'cart_fulfillment',
      'stripe_orders',
      'refund_requests',
      'stripe_order_refunds',
    ]) {
      expect(joined).not.toContain(table);
    }
  });

  it('uses the exact generated email set for every account statement and count', () => {
    expect(RUSH_CLEANUP_STATEMENTS.filter(s => s.includes('rush-exhibitor-')).length).toBe(2);
    expect(RUSH_CLEANUP_STATEMENTS.join('\n')).not.toMatch(/LIKE/);
    expect(RUSH_COUNT_SQL).not.toMatch(/LIKE/);
    expect(RUSH_COUNT_SQL.split(RUSH_EMAIL_REGEX).length - 1).toBe(2);
  });

  it('reports payment history that blocks cleanup', () => {
    expect(RUSH_PAYMENT_HISTORY_SQL).toContain('refund_requests');
    expect(rushPaymentHistory('0|0|0|0')).toEqual([]);
    expect(rushPaymentHistory('3|0|0|1')).toEqual(['show_payments: 3', 'refund_requests: 1']);
    expect(() => rushPaymentHistory('0|0')).toThrow(/expected 4/);
  });

  it('counts every label the parser expects, in order', () => {
    expect((RUSH_COUNT_SQL.match(/\(SELECT count\(\*\)/g) ?? []).length).toBe(
      RUSH_COUNT_LABELS.length
    );
  });

  it('parses a clean count row and reports no leftovers', () => {
    const counts = parseRushCounts('0|0|0|0|0|0|0|0|0|0|0|0');
    expect(rushLeftovers(counts)).toEqual([]);
  });

  it('names what is left behind', () => {
    const counts = parseRushCounts('0|2|0|0|0|0|0|0|0|5|0|1');
    expect(rushLeftovers(counts)).toEqual([
      'show_payments: 2 left',
      'dogs: 5 left',
      'auth_users: 1 left',
    ]);
  });

  it('refuses unreadable count output', () => {
    expect(() => parseRushCounts('')).toThrow(/expected 12/);
    expect(() => parseRushCounts('0|0|0|0|0|0|0|0|0|0|0|x')).toThrow(/unreadable/);
  });
});
