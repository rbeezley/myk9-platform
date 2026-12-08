/**
 * MYK9-229 — anon must be able to read the platform fee, and ONLY the fee.
 *
 * The public /fees page states the live service fee to a signed-out visitor.
 * Before this migration anon was blocked at BOTH layers — no column privilege
 * and no RLS policy — and the page silently fell back to the compiled-in
 * defaults. Those defaults equal the live values today, which is precisely what
 * made the gap invisible: the page was right by coincidence and would have gone
 * quietly wrong the first time a site admin changed the rate.
 *
 * Grants and RLS are orthogonal here. A migration with only the GRANT still
 * 403s (no policy admits the row); one with only the policy still 403s (no
 * privilege on the columns). Both halves are asserted separately below, so
 * deleting either one fails this file rather than shipping a fix that does
 * nothing.
 *
 * This reads the migration TEXT, which is the half a fast test can see. The
 * other half — what the applied database actually holds — is the /admin/health
 * `anon_grants` check (ANON_COLUMN_ALLOWLIST in _shared/anonGrantChecks.ts) and
 * supabase/tests/pre_rule_table_grants_test.sql. All three must agree.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATIONS_DIR = resolve(__dirname, '../../../../../supabase/migrations');

const FEE_COLUMNS = [
  'platform_fee_percent',
  'platform_fee_flat_cents',
  'platform_fee_min_cents',
] as const;

/** Columns on this table anon must never reach. */
const WITHHELD_COLUMNS = ['updated_by', 'updated_at'] as const;

function migrations(): { filename: string; sql: string }[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter(name => name.endsWith('.sql'))
    .sort()
    .map(filename => ({
      filename,
      sql: readFileSync(resolve(MIGRATIONS_DIR, filename), 'utf8'),
    }));
}

/** Statements with SQL comments stripped, so prose can never satisfy a match. */
function statements(sql: string): string[] {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .split(';')
    .map(statement => statement.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

const ALL_STATEMENTS = migrations().flatMap(m =>
  statements(m.sql).map(statement => ({ filename: m.filename, statement }))
);

const PLATFORM_SETTINGS = /(?:public\.)?platform_settings\b/i;

/** Every anon column-SELECT grant on platform_settings, as a flat column list. */
function anonColumnGrants(): string[] {
  const columns: string[] = [];
  for (const { statement } of ALL_STATEMENTS) {
    const match = statement.match(
      /^GRANT\s+SELECT\s*\(([^)]*)\)\s+ON\s+(?:TABLE\s+)?(?:public\.)?platform_settings\s+TO\s+(.+)$/i
    );
    if (!match || !/\banon\b/i.test(match[2])) continue;
    columns.push(...match[1].split(',').map(column => column.trim().toLowerCase()));
  }
  return columns;
}

describe('platform_settings — the evaluator itself', () => {
  it('sees the migration corpus at all', () => {
    expect(ALL_STATEMENTS.length).toBeGreaterThan(1000);
    expect(
      ALL_STATEMENTS.some(({ statement }) => PLATFORM_SETTINGS.test(statement)),
      'no statement mentions platform_settings — the parser is broken, not the ACL'
    ).toBe(true);
  });
});

describe('barrier 1 — anon column privileges on platform_settings', () => {
  it('grants SELECT on exactly the three fee columns and the Premium switch', () => {
    // MYK9-2598: premium_included is one site-wide true-or-false the signed-out
    // pricing address follows. It names no person, club or amount.
    expect(anonColumnGrants().sort()).toEqual([...FEE_COLUMNS, 'premium_included'].sort());
  });

  it('never grants anon a column it has no business reading', () => {
    for (const column of WITHHELD_COLUMNS) {
      expect(anonColumnGrants(), `anon must not reach platform_settings.${column}`).not.toContain(
        column
      );
    }
  });

  it('never grants anon TABLE-level access, which would hand over every column', () => {
    const tableGrants = ALL_STATEMENTS.filter(({ statement }) => {
      const match = statement.match(
        /^GRANT\s+(?!SELECT\s*\()([^;]+?)\s+ON\s+(?:TABLE\s+)?(?:public\.)?platform_settings\s+TO\s+(.+)$/i
      );
      return match ? /\banon\b/i.test(match[2]) : false;
    });
    expect(tableGrants.map(g => `${g.filename}: ${g.statement}`)).toEqual([]);
  });

  it('never grants anon a write privilege by any route', () => {
    const writes = ALL_STATEMENTS.filter(({ statement }) => {
      if (!/^GRANT\b/i.test(statement) || !PLATFORM_SETTINGS.test(statement)) return false;
      if (!/\bTO\s+[^;]*\banon\b/i.test(statement)) return false;
      return /\b(INSERT|UPDATE|DELETE|TRUNCATE|ALL)\b/i.test(statement.split(/\bON\b/i)[0]);
    });
    expect(writes.map(w => `${w.filename}: ${w.statement}`)).toEqual([]);
  });
});

/**
 * A Supabase anonymous session is a DIFFERENT principal from the anon role and
 * is blocked by a DIFFERENT thing: signInAnonymously() issues a JWT whose role
 * claim is `authenticated`, so it never reaches the anon policy at all. It is
 * judged by `platform_settings_select`, which 20260712160000 gated on
 * `is_anonymous IS NOT TRUE`. A passcode visitor at a show tapping the /fees
 * footer link is exactly this principal.
 *
 * Asserted separately from barrier 2 on purpose — one test cannot cover both,
 * and the anon-role policy passing says nothing about this path.
 */
describe('barrier 3 — the anonymous SESSION, judged as `authenticated`', () => {
  const anonymousSessionPolicies = ALL_STATEMENTS.filter(
    ({ statement }) =>
      /^CREATE\s+POLICY\b/i.test(statement) &&
      /\bON\s+(?:public\.)?platform_settings\b/i.test(statement) &&
      /\bFOR\s+SELECT\b/i.test(statement) &&
      /\bTO\s+[^;]*\bauthenticated\b/i.test(statement) &&
      /is_anonymous/i.test(statement)
  );

  it('admits an anonymous session through a policy of its own', () => {
    const admitting = anonymousSessionPolicies.filter(({ statement }) =>
      /is_anonymous'\)::boolean\)?\s*\)?\s*is true/i.test(statement)
    );
    expect(
      admitting.length,
      'no policy admits an anonymous session — a passcode visitor reading /fees ' +
        'gets an empty row and the page says it cannot load the fee'
    ).toBeGreaterThan(0);
  });

  it('leaves the original is-not-anonymous policy in place rather than relaxing it', () => {
    // That policy guards whatever operator config lands in this table next.
    // Widening it would hand a future column to anonymous sessions silently;
    // the separate policy above has to be revisited instead.
    // Every definition of it, in replay order — NOT just the ones mentioning
    // is_anonymous. Filtering on that made this vacuous: a later migration that
    // relaxed the policy to USING (true) drops out of the filter, leaving the
    // old guarded definition as the last match and the test green over exactly
    // the regression it exists to catch.
    const original = ALL_STATEMENTS.filter(({ statement }) =>
      /^CREATE\s+POLICY\s+platform_settings_select\b/i.test(statement)
    );
    expect(original.length).toBeGreaterThan(0);
    const effective = original[original.length - 1];
    expect(
      effective.statement,
      `${effective.filename} redefines platform_settings_select without the ` +
        'is_anonymous guard, which hands every future operator-config column ' +
        'on this table to anonymous sessions'
    ).toMatch(/is_anonymous/i);
    expect(effective.statement).toMatch(/is not true/i);
  });

  it('admits anonymous sessions to SELECT only, never to a write', () => {
    for (const { filename, statement } of anonymousSessionPolicies) {
      expect(
        /\bFOR\s+SELECT\b/i.test(statement),
        `${filename} gives an anonymous session more than SELECT`
      ).toBe(true);
    }
  });
});

/**
 * The trade-off this pins: `authenticated` holds TABLE-level SELECT, so the
 * anonymous-session policy admits the whole ROW — `updated_at` and `updated_by`
 * included — where the anon role is held to three columns. That is acceptable
 * for the row as it exists today and NOT acceptable in general, so a new column
 * on this table must fail here and force the decision to be made again rather
 * than inherited in silence.
 */
describe('the column set the anonymous-session trade-off was judged against', () => {
  const CREATED_COLUMNS = ['id', 'platform_fee_percent', 'updated_at', 'updated_by'];
  // MYK9-579: stripe_livemode inherits the SAME anonymous-session trade-off as
  // the fee columns (whole-row admission via the authenticated table grant) —
  // deliberately, since no anon or passcode-session surface reads it. Adding
  // it here is the "re-decide, don't inherit silently" force-fail this test
  // exists for; the anon COLUMN grant below stays at exactly the three fee
  // columns, because stripe_livemode is read only by genuinely signed-in
  // (non-anonymous-session) callers via the existing table-level grant.
  // MYK9-2170: the payout brake and its change stamp are re-decided the same
  // way. An anonymous session can learn whether payouts wait for approval and
  // when and by whom (a people.id, as updated_by already shows) that last
  // changed: no club, show or amount. anon's column grant stays at the fees.
  // MYK9-1957: stripe_livemode_since, the live cutover time, re-decided the
  // same way. It says only when the platform went live, which stripe_livemode
  // already shows is the case; anon's column grant stays at the fees.
  // MYK9-2598: premium_included, re-decided the same way, and the one column
  // anon is also granted: it is site-wide and says only whether exhibitor
  // Premium is included for everyone.
  const ADDED_COLUMNS = [
    'platform_fee_flat_cents',
    'platform_fee_min_cents',
    'stripe_livemode',
    'stripe_livemode_since',
    'payouts_require_approval',
    'payouts_require_approval_changed_at',
    'payouts_require_approval_changed_by',
    'premium_included',
    // MYK9-2885: the merge-people switch. Authenticated reads it through the table grant (the
    // sheet shows whether Merge is on); anon gets no column grant.
    'person_merge_enabled',
  ];

  it('is exactly the columns reviewed in MYK9-229 (plus stripe_livemode, its cutover time, the payout brake, the Premium switch and the merge switch)', () => {
    const added = ALL_STATEMENTS.flatMap(({ statement }) => {
      if (!/^ALTER\s+TABLE\s+(?:public\.)?platform_settings\b/i.test(statement)) return [];
      return [...statement.matchAll(/ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?"?([a-z_]+)"?/gi)].map(
        m => m[1].toLowerCase()
      );
    });
    expect([...new Set(added)].sort()).toEqual([...ADDED_COLUMNS].sort());

    const dropped = ALL_STATEMENTS.flatMap(({ statement }) => {
      if (!/^ALTER\s+TABLE\s+(?:public\.)?platform_settings\b/i.test(statement)) return [];
      return [...statement.matchAll(/DROP\s+COLUMN\s+(?:IF\s+EXISTS\s+)?"?([a-z_]+)"?/gi)].map(m =>
        m[1].toLowerCase()
      );
    });
    const live = [...CREATED_COLUMNS, ...ADDED_COLUMNS].filter(c => !dropped.includes(c));
    expect(live.sort()).toEqual(
      [
        'id',
        'platform_fee_flat_cents',
        'platform_fee_min_cents',
        'platform_fee_percent',
        'payouts_require_approval',
        'payouts_require_approval_changed_at',
        'payouts_require_approval_changed_by',
        'person_merge_enabled',
        'premium_included',
        'stripe_livemode',
        'stripe_livemode_since',
        'updated_at',
        'updated_by',
      ].sort()
    );
  });
});

describe('barrier 2 — an RLS SELECT policy admitting anon', () => {
  it('creates one, without which the grant alone still 403s', () => {
    const policies = ALL_STATEMENTS.filter(
      ({ statement }) =>
        /^CREATE\s+POLICY\b/i.test(statement) &&
        /\bON\s+(?:public\.)?platform_settings\b/i.test(statement) &&
        /\bFOR\s+SELECT\b/i.test(statement) &&
        /\bTO\s+[^;]*\banon\b/i.test(statement)
    );
    expect(policies.length).toBeGreaterThan(0);
  });

  it('does not widen the existing authenticated policies to anon', () => {
    // platform_settings_update must stay authenticated-only: a public page
    // needs to READ the fee, never to change it.
    const updatePolicies = ALL_STATEMENTS.filter(
      ({ statement }) =>
        /^CREATE\s+POLICY\b/i.test(statement) &&
        /\bON\s+(?:public\.)?platform_settings\b/i.test(statement) &&
        /\bFOR\s+(?:UPDATE|INSERT|DELETE|ALL)\b/i.test(statement)
    );
    expect(updatePolicies.length).toBeGreaterThan(0);
    for (const policy of updatePolicies) {
      expect(
        /\bTO\s+[^;]*\banon\b/i.test(policy.statement),
        `${policy.filename} lets anon write platform_settings`
      ).toBe(false);
    }
  });

  it('leaves RLS enabled on the table', () => {
    expect(
      ALL_STATEMENTS.some(({ statement }) =>
        /^ALTER\s+TABLE\s+(?:public\.)?platform_settings\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY$/i.test(
          statement
        )
      )
    ).toBe(true);
    expect(
      ALL_STATEMENTS.some(({ statement }) =>
        /^ALTER\s+TABLE\s+(?:public\.)?platform_settings\s+DISABLE\s+ROW\s+LEVEL\s+SECURITY$/i.test(
          statement
        )
      )
    ).toBe(false);
  });
});
