import { describe, expect, it } from 'vitest';
import {
  RUSH_CLEANUP_STATEMENTS,
  RUSH_COUNT_LABELS,
  RUSH_COUNT_SQL,
  RUSH_MAX_EXHIBITORS,
  RUSH_STEPS,
  RUSH_EMAIL_REGEX,
  RUSH_PAYMENT_HISTORY_SQL,
  RUSH_HOSTED_DB_HOST,
  RUSH_HOSTED_DB_PORTS,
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

describe('entry rush target', () => {
  const local = 'postgresql://postgres@127.0.0.1:54322/postgres';
  const auth = 'http://127.0.0.1:54321';
  const ref = 'abcdefghijklmnopqrst';
  const hostedUrl = (port = '5432') =>
    `postgresql://postgres.${ref}@${RUSH_HOSTED_DB_HOST}:${port}/postgres`;
  const hosted = {
    projectRef: ref,
    dbUrl: hostedUrl(),
    supabaseUrlOverride: undefined,
    cloudApproved: true,
    approvedRefs: [ref],
  };

  it('returns explicit connection parts for a loopback stack', () => {
    expect(
      assertRushTargetAgrees({ projectRef: 'local', dbUrl: local, supabaseUrlOverride: auth })
    ).toEqual({
      host: '127.0.0.1',
      port: '54322',
      user: 'postgres',
      database: 'postgres',
      supabaseUrl: auth,
      hosted: false,
    });
  });

  it('refuses a non-loopback database or auth URL for a local run', () => {
    expect(() =>
      assertRushTargetAgrees({
        projectRef: 'local',
        dbUrl: hostedUrl(),
        supabaseUrlOverride: auth,
      })
    ).toThrow(/loopback/);
    expect(() =>
      assertRushTargetAgrees({ projectRef: 'local', dbUrl: local, supabaseUrlOverride: undefined })
    ).toThrow(/LOAD_TEST_SUPABASE_URL/);
    expect(() =>
      assertRushTargetAgrees({
        projectRef: 'local',
        dbUrl: local,
        supabaseUrlOverride: 'https://abcdefghijklmnopqrst.supabase.co',
      })
    ).toThrow(/loopback/);
  });

  it('refuses a denied ref even when it is also approved', () => {
    expect(() => assertRushTargetAgrees({ ...hosted, deniedRefs: [ref] })).toThrow(
      /DENIED_PROJECT_REFS/
    );
    expect(assertRushTargetAgrees({ ...hosted, deniedRefs: ['zzzzzzzzzzzzzzzzzzzz'] }).hosted).toBe(
      true
    );
  });

  it('refuses a denied local target', () => {
    expect(() =>
      assertRushTargetAgrees({
        projectRef: 'local',
        dbUrl: local,
        supabaseUrlOverride: auth,
        deniedRefs: ['local'],
      })
    ).toThrow(/DENIED_PROJECT_REFS/);
  });

  it('refuses a multi-host database URL for a local run', () => {
    expect(() =>
      assertRushTargetAgrees({
        projectRef: 'local',
        dbUrl: 'postgresql://postgres@127.0.0.1:5432,evil.example.com:5432/postgres',
        supabaseUrlOverride: auth,
      })
    ).toThrow();
  });

  it('rejects routing overrides in the query string or fragment for a local run', () => {
    for (const suffix of ['?host=other.example.com', '?hostaddr=10.0.0.1', '?user=x', '#x']) {
      expect(() =>
        assertRushTargetAgrees({
          projectRef: 'local',
          dbUrl: local + suffix,
          supabaseUrlOverride: auth,
        })
      ).toThrow(/query parameters/);
    }
  });

  it('accepts exactly the pinned pooler for the approved ref and derives the auth URL', () => {
    for (const port of RUSH_HOSTED_DB_PORTS) {
      expect(assertRushTargetAgrees({ ...hosted, dbUrl: hostedUrl(port) })).toEqual({
        host: RUSH_HOSTED_DB_HOST,
        port,
        user: `postgres.${ref}`,
        database: 'postgres',
        supabaseUrl: `https://${ref}.supabase.co`,
        hosted: true,
      });
    }
  });

  it('needs cloud approval and the ref on the allowlist', () => {
    expect(() => assertRushTargetAgrees({ ...hosted, cloudApproved: false })).toThrow(
      /CLOUD_APPROVED/
    );
    expect(() =>
      assertRushTargetAgrees({ ...hosted, approvedRefs: ['zzzzzzzzzzzzzzzzzzzz'] })
    ).toThrow(/APPROVED_PROJECT_REFS/);
    expect(() => assertRushTargetAgrees({ ...hosted, projectRef: 'short' })).toThrow(
      /20 character/
    );
  });

  it('refuses every URL that is not exactly the pinned pooler', () => {
    const bad = [
      `postgresql://postgres.${ref}@${RUSH_HOSTED_DB_HOST},evil.example.com:5432/postgres`,
      `postgresql://postgres.${ref}@evil.${RUSH_HOSTED_DB_HOST}:5432/postgres`,
      `postgresql://postgres.${ref}@db.${ref}.supabase.co:5432/postgres`,
      `postgresql://postgres.otherrefotherrefothe@${RUSH_HOSTED_DB_HOST}:5432/postgres`,
      `postgresql://postgres.${ref}@${RUSH_HOSTED_DB_HOST}:5433/postgres`,
      `postgresql://postgres.${ref}:secret@${RUSH_HOSTED_DB_HOST}:5432/postgres`,
      `postgresql://postgres.${ref}@${RUSH_HOSTED_DB_HOST}:5432/other`,
      `postgresql://postgres@${RUSH_HOSTED_DB_HOST}:5432/postgres`,
      hostedUrl() + '?host=evil.example.com',
      hostedUrl() + '#x',
      local,
    ];
    for (const dbUrl of bad) {
      expect(() => assertRushTargetAgrees({ ...hosted, dbUrl }), dbUrl).toThrow();
    }
  });

  it('refuses an auth override on a hosted run', () => {
    expect(() => assertRushTargetAgrees({ ...hosted, supabaseUrlOverride: auth })).toThrow(
      /only allowed for a local/
    );
  });

  it('drives psql from explicit parts and strips inherited PG routing and TLS variables', () => {
    const connection = {
      host: 'h',
      port: '1',
      user: 'u',
      database: 'd',
      supabaseUrl: auth,
      hosted: false,
    };
    const inherited = {
      PATH: '/bin',
      PGHOSTADDR: '10.0.0.1',
      PGSERVICE: 's',
      PGOPTIONS: '-c x',
      PGHOST: 'stale',
      PGSSLMODE: 'disable',
      pgsslrootcert: '/evil',
    };
    expect(rushPsqlEnv(connection, 'pw', inherited)).toEqual({
      PATH: '/bin',
      PGHOST: 'h',
      PGPORT: '1',
      PGUSER: 'u',
      PGDATABASE: 'd',
      PGPASSWORD: 'pw',
    });
  });

  it('forces certificate verification against the pinned CA for hosted connections', () => {
    const connection = assertRushTargetAgrees(hosted);
    const env = rushPsqlEnv(connection, 'pw', { PGSSLMODE: 'disable' }, '/ca.crt');
    expect(env).toMatchObject({
      PGHOST: RUSH_HOSTED_DB_HOST,
      PGSSLMODE: 'verify-full',
      PGSSLROOTCERT: '/ca.crt',
    });
    expect(() => rushPsqlEnv(connection, 'pw', {})).toThrow(/pinned CA/);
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
