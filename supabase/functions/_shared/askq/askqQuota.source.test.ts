import { readFileSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const endpointSource = readFileSync(resolve(__dirname, '../../ask-myk9show/index.ts'), 'utf8');
const reservationSource = readFileSync(resolve(__dirname, './askqRateLimit.ts'), 'utf8');

/**
 * The LATEST migration that defines the function — not a hard-coded filename.
 *
 * Pinning `20260801170000` meant this contract kept validating a superseded
 * definition: that version computed the daily limit from a column that does not
 * exist, and this pin stayed green while every live call raised. A replacement
 * is how Postgres functions change here, so the contract has to follow the
 * replacement chain the way a reviewer must.
 */
const migrationsDir = resolve(__dirname, '../../../migrations');
const reserveMigrations = readdirSync(migrationsDir)
  .filter(file => file.endsWith('.sql'))
  .sort()
  .filter(file =>
    readFileSync(join(migrationsDir, file), 'utf8').includes(
      'CREATE OR REPLACE FUNCTION public.reserve_askq_query'
    )
  );
const migrationSource = readFileSync(
  join(migrationsDir, reserveMigrations[reserveMigrations.length - 1]!),
  'utf8'
);

describe('AskQ quota and anonymous-identity contract', () => {
  it('rejects anonymous identities before quota reservation or model work', () => {
    const anonymousGuard = endpointSource.indexOf('if (user.is_anonymous === true)');
    const reservation = endpointSource.indexOf('reserveAskQQuery(supabaseClient, message)');
    const unavailableBranch = endpointSource.indexOf("reservation.status === 'unavailable'");
    const limitedBranch = endpointSource.indexOf("reservation.status === 'limited'");
    const modelCall = endpointSource.indexOf('callClaude(');

    expect(anonymousGuard).toBeGreaterThanOrEqual(0);
    expect(reservation).toBeGreaterThan(anonymousGuard);
    expect(unavailableBranch).toBeGreaterThan(reservation);
    expect(limitedBranch).toBeGreaterThan(unavailableBranch);
    expect(modelCall).toBeGreaterThan(limitedBranch);
    expect(endpointSource).toContain(
      "return jsonResponse({ error: 'An account is required for AskQ' }, 403);"
    );
  });

  it('uses one caller-scoped atomic reservation and fails closed on malformed RPC results', () => {
    expect(endpointSource).toContain('reserveAskQQuery(supabaseClient, message)');
    expect(endpointSource).not.toContain(".from('chatbot_query_log')\n        .insert");
    expect(endpointSource).toContain("reservation.status === 'unavailable'");
    expect(endpointSource).toContain("reservation.status === 'limited'");
    expect(reservationSource).toContain("rpc('reserve_askq_query', { p_query: query })");
    expect(reservationSource).toContain("status: 'unavailable'");
  });

  it('keeps show context behind the caller show-access predicate', () => {
    // MYK9-1776: the access decision is the shared RPC, run as the caller, so
    // club-appointed secretaries pass and unrelated users do not.
    expect(endpointSource).toContain('callerHasShowAccess(supabaseClient, showId)');
    expect(endpointSource).not.toContain("from('user_roles')");
  });

  it('uses a transaction-scoped account lock and denies anonymous RPC callers', () => {
    expect(migrationSource).toContain('pg_advisory_xact_lock(');
    expect(migrationSource).toContain("'askq:' || v_user_id::text");
    expect(migrationSource).toContain("auth.jwt() ->> 'is_anonymous'");
    expect(migrationSource).toContain(
      'REVOKE ALL ON FUNCTION public.reserve_askq_query(text) FROM PUBLIC, anon'
    );
    expect(migrationSource).toContain(
      'GRANT EXECUTE ON FUNCTION public.reserve_askq_query(text) TO authenticated'
    );
  });

  it('takes the premium limit from the entitlement authority, not a raw tier column', () => {
    // Two failure modes have already shipped from reading a tier column
    // directly: `people.subscription_tier` (which does not exist) and
    // `exhibitor_profiles.subscription_tier` (which ignores expiry and grants,
    // so a lapsed subscriber keeps 50/day and a founding member gets 10).
    // MYK9-2598 moved the paid-or-granted body out of has_effective_premium_access
    // into has_paid_or_granted_premium (it reads subscription_tier, correctly, with
    // the expiry), and that migration also defines reserve_askq_query. So the
    // check is on the reserve_askq_query function body alone.
    //
    // Comments are stripped first: a migration is entitled to describe the bug
    // it fixes without that reading as committing it.
    const start = migrationSource.indexOf('CREATE OR REPLACE FUNCTION public.reserve_askq_query');
    const end = migrationSource.indexOf('$$;', migrationSource.indexOf('AS $$', start));
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const executableSql = migrationSource
      .slice(start, end)
      .split('\n')
      .filter(line => !line.trimStart().startsWith('--'))
      .join('\n');

    expect(executableSql).toContain('public.has_paid_or_granted_premium(');
    expect(executableSql).not.toMatch(/\bsubscription_tier\b/);
  });

  it('gives every account the standard limit while Premium is included (MYK9-2598)', () => {
    const start = migrationSource.indexOf('CREATE OR REPLACE FUNCTION public.reserve_askq_query');
    const body = migrationSource
      .slice(start, migrationSource.indexOf('$$;', start))
      .split('\n')
      .filter(line => !line.trimStart().startsWith('--'))
      .join('\n');
    // The switch is read, and its branch comes before the paid-or-granted one.
    expect(body).toMatch(/SELECT\s+ps\.premium_included\s+INTO\s+v_premium_included/);
    const included = body.indexOf('WHEN COALESCE(v_premium_included, false) THEN 10');
    const paid = body.indexOf('public.has_paid_or_granted_premium(');
    expect(included).toBeGreaterThanOrEqual(0);
    expect(paid).toBeGreaterThan(included);
  });
});
