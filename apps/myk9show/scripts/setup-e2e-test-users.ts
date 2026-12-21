/**
 * Setup E2E Test Users in Supabase.
 *
 * Each canonical account uses its own env-provided password; never print or
 * commit credentials.
 *
 * Usage:
 *   pnpm exec tsx scripts/setup-e2e-test-users.ts --dry-run
 *   pnpm exec tsx scripts/setup-e2e-test-users.ts --apply
 *   pnpm exec tsx scripts/setup-e2e-test-users.ts --apply --only-load-exhibitors   (the 95 load accounts only)
 *
 * WARNING: --apply reconciles each canonical user's role grants and deactivates
 * stale grants. Run --dry-run first and review the role plan before mutating
 * the shared Supabase project.
 */

import { createClient, type User } from '@supabase/supabase-js';
import * as dotenv from 'dotenv';
import {
  DEMO_ACCOUNT_ADDRESSES,
  DEMO_ACCOUNT_NAMES,
  type DemoAccountAddress,
} from './demoAccountNames';
import {
  LOAD_EXHIBITOR_EMAILS,
  LOAD_EXHIBITOR_PASSWORD_ENV,
} from '../src/test/load/loadExhibitors';
import {
  planAccountProvisioning,
  planRoleReconciliation,
  resolveEffectiveSetupMode,
  assertKnownArgs,
  selectSetupUsers,
  resolveScopedClubId,
  type ScopedRoleGrant,
} from './setup-e2e-test-users.helpers';

dotenv.config({ path: '.env' });
dotenv.config({ path: '.env.local' });

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  console.error('Missing required environment variables:');
  console.error('- VITE_SUPABASE_URL:', !!supabaseUrl);
  console.error('- SUPABASE_SERVICE_ROLE_KEY:', !!serviceRoleKey);
  console.error('\nAdd SUPABASE_SERVICE_ROLE_KEY from Supabase Settings → API to .env.local.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const authOnly = process.env.MYK9_E2E_AUTH_ONLY === 'true';
const setupMode = resolveEffectiveSetupMode(process.argv.slice(2), authOnly);
const isPreview = setupMode === 'preview';

interface TestUser {
  email: string;
  passwordEnv: string;
  firstName: string;
  lastName: string;
  /** MYK9-1010: an AKC entry needs the dog owner's complete address. */
  address?: DemoAccountAddress;
  roles: string[];
  /** Provisioned only where its password env is set; otherwise skipped. */
  optional?: boolean;
}

interface RoleScope {
  club_id: string | null;
  show_id: string | null;
}

type TestUserResult =
  | { success: true; email: string; userId: string }
  | { success: false; email: string; error: string };

const CANONICAL_TEST_USERS: TestUser[] = [
  // MYK9-126 per-show load secretaries. One per additional load show, so a staff
  // session for show N can manage show N and nothing else.
  //
  // roles is deliberately EMPTY. getRoleScope() scopes every 'secretary' grant to
  // one resolved club, so granting the role here would scope all three to the
  // canonical demo club — the shared-club situation that makes per-show scoping
  // impossible in the first place. supabase/seed-load-fixture.sql (the opt-in
  // MYK9-109 load fixture, applied only for a load rehearsal) grants each one a
  // club-level secretary role on its OWN load club instead, conditionally, so a
  // missing account never breaks it. On a plain reseed these accounts hold no
  // role at all.
  //
  // optional: the rehearsal harness fails closed when these passwords are unset,
  // so provisioning them is a deliberate step rather than a prerequisite for
  // everyone running this script.
  {
    email: 'load-secretary-1@myk9t.com',
    passwordEnv: 'E2E_LOAD_SECRETARY_1_PASSWORD',
    firstName: 'Renee',
    lastName: 'Lawson',
    roles: [],
    optional: true,
  },
  {
    email: 'load-secretary-2@myk9t.com',
    passwordEnv: 'E2E_LOAD_SECRETARY_2_PASSWORD',
    firstName: 'Tanya',
    lastName: 'Ortiz',
    roles: [],
    optional: true,
  },
  {
    email: 'load-secretary-3@myk9t.com',
    passwordEnv: 'E2E_LOAD_SECRETARY_3_PASSWORD',
    firstName: 'Caleb',
    lastName: 'Morgan',
    roles: [],
    optional: true,
  },
  {
    email: 'exhibitor@myk9t.com',
    passwordEnv: 'E2E_DEMO_EXHIBITOR_PASSWORD',
    ...DEMO_ACCOUNT_NAMES['exhibitor@myk9t.com']!,
    address: DEMO_ACCOUNT_ADDRESSES['exhibitor@myk9t.com']!,
    roles: ['exhibitor'],
  },
  {
    email: 'secretary@myk9t.com',
    passwordEnv: 'E2E_SECRETARY_PASSWORD',
    ...DEMO_ACCOUNT_NAMES['secretary@myk9t.com']!,
    address: DEMO_ACCOUNT_ADDRESSES['secretary@myk9t.com']!,
    roles: ['secretary', 'steward', 'exhibitor'],
  },
  {
    email: 'judge@myk9t.com',
    passwordEnv: 'E2E_JUDGE_PASSWORD',
    ...DEMO_ACCOUNT_NAMES['judge@myk9t.com']!,
    address: DEMO_ACCOUNT_ADDRESSES['judge@myk9t.com']!,
    roles: ['judge'],
  },
  {
    email: 'testadmin@myk9t.com',
    passwordEnv: 'E2E_ADMIN_PASSWORD',
    ...DEMO_ACCOUNT_NAMES['testadmin@myk9t.com']!,
    address: DEMO_ACCOUNT_ADDRESSES['testadmin@myk9t.com']!,
    roles: ['site_admin', 'secretary', 'club_admin', 'exhibitor'],
  },
  // Club-scoped authority with NO site-wide role (MYK9-137). e2e-admin above is
  // both a site_admin and a club_admin, and every club gate is a disjunction
  // (`is_site_admin() OR is_club_admin(id)`), so it clears them through the site
  // branch and can never demonstrate that a club admin is confined to its club.
  //
  // Optional: provisioning it needs an E2E_CLUB_ADMIN_PASSWORD secret that does
  // not exist yet. Marked so, rather than added to the required set, because this
  // script runs inside scripts/qa/isolated-e2e-lifecycle.ts — a required account
  // with no secret would abort the nightly run outright.
  //
  // LOCAL-ONLY UNTIL WIRED. Creating the GitHub secret is NOT sufficient: no
  // workflow passes E2E_CLUB_ADMIN_PASSWORD to either isolated-lifecycle step, so
  // CI keeps skipping this account until .github/workflows also forwards it.
  // Deliberately not done here — the seed and fixture halves are the parts that
  // can be reviewed without a secret in hand.
  {
    email: 'clubadmin@myk9t.com',
    passwordEnv: 'E2E_CLUB_ADMIN_PASSWORD',
    ...DEMO_ACCOUNT_NAMES['clubadmin@myk9t.com']!,
    address: DEMO_ACCOUNT_ADDRESSES['clubadmin@myk9t.com']!,
    roles: ['club_admin'],
    optional: true,
  },
  // Chairman-only actor, split off testadmin 2026-08-23 for the same reason the
  // club admin was split off it: testadmin holds site_admin, so it clears a role
  // gate through the wrong branch and can never demonstrate chairman scoping.
  // Optional on the same terms — no workflow forwards E2E_CHAIRMAN_PASSWORD yet.
  {
    email: 'chairman@myk9t.com',
    passwordEnv: 'E2E_CHAIRMAN_PASSWORD',
    ...DEMO_ACCOUNT_NAMES['chairman@myk9t.com']!,
    address: DEMO_ACCOUNT_ADDRESSES['chairman@myk9t.com']!,
    roles: ['chairman'],
    optional: true,
  },
  // Second exhibitor. The auth user already exists (migration 152, id a1000002…)
  // but held no roles; this gives it the exhibitor grant so two-exhibitor flows
  // have a real second actor rather than a bare auth row.
  {
    email: 'exhibitor2@myk9t.com',
    passwordEnv: 'E2E_EXHIBITOR2_PASSWORD',
    ...DEMO_ACCOUNT_NAMES['exhibitor2@myk9t.com']!,
    address: DEMO_ACCOUNT_ADDRESSES['exhibitor2@myk9t.com']!,
    roles: ['exhibitor'],
    optional: true,
  },
  // MYK9-3335 per-exhibitor load accounts: each owns two or three load dogs, so a load
  // exhibitor looks like a real one instead of one account owning all 1,260 entries.
  // supabase/seed-load-fixture.sql hands each dog to its account when the account exists.
  // optional for the same reason as the load secretaries: one shared password env, set only
  // where the rehearsal is run.
  ...LOAD_EXHIBITOR_EMAILS.map((email, index): TestUser => ({
    email,
    passwordEnv: LOAD_EXHIBITOR_PASSWORD_ENV,
    firstName: 'Fixture',
    lastName: `Exhibitor ${String(index + 1).padStart(2, '0')}`,
    address: DEMO_ACCOUNT_ADDRESSES['exhibitor@myk9t.com']!,
    roles: ['exhibitor'],
    optional: true,
  })),
];

// The scope is applied BEFORE the password plan: a scoped run must neither skip its own accounts
// quietly when their password is unset nor refuse to run over canonical passwords it will not touch.
assertKnownArgs(process.argv.slice(2));
const scopedAccounts = selectSetupUsers(
  CANONICAL_TEST_USERS,
  process.argv.slice(2),
  LOAD_EXHIBITOR_EMAILS
);

const provisioningPlan = planAccountProvisioning(scopedAccounts, process.env);

if (provisioningPlan.missingRequired.length > 0) {
  for (const user of provisioningPlan.missingRequired) {
    console.error(
      `Refusing to run: set ${user.passwordEnv} for ${user.email} in apps/myk9show/.env.local`
    );
  }
  process.exit(1);
}

// One line per unset password, not per account: the load exhibitors share one password env.
const skippedByPasswordEnv = new Map<string, string[]>();
for (const user of provisioningPlan.skipped) {
  skippedByPasswordEnv.set(user.passwordEnv, [
    ...(skippedByPasswordEnv.get(user.passwordEnv) ?? []),
    user.email,
  ]);
}
for (const [passwordEnv, emails] of skippedByPasswordEnv) {
  const [first] = emails;
  console.warn(
    `Skipping ${first}${emails.length > 1 ? ` and ${emails.length - 1} more` : ''}: ` +
      `${passwordEnv} is not set. ` +
      'Club-scope tests that sign in as this account cannot run until it is.'
  );
}

const TEST_USERS = provisioningPlan.provision;

const roleIdCache: Record<string, string> = {};
let scopedClubId: string | null = null;

async function getRoleId(roleName: string): Promise<string | null> {
  if (roleIdCache[roleName]) {
    return roleIdCache[roleName];
  }

  const { data, error } = await supabase
    .from('roles')
    .select('id, name')
    .eq('name', roleName)
    .single();

  if (error || !data) {
    console.warn(`  Role '${roleName}' not found in roles table`);
    return null;
  }

  roleIdCache[roleName] = data.id;
  return data.id;
}

async function getScopedClubId(): Promise<string> {
  if (scopedClubId) {
    return scopedClubId;
  }

  // Every club, not just the first: with two seeded clubs sharing a created_at,
  // "order by created_at limit 1" is a coin flip, and losing it scopes the
  // canonical secretary/club_admin grants to the WRONG club (MYK9-137).
  const { data, error } = await supabase
    .from('clubs')
    .select('id, name, created_at')
    .order('created_at', { ascending: true });

  if (error || !data || data.length === 0) {
    throw new Error(
      `Could not find a club for scoped test roles: ${error?.message || 'none found'}`
    );
  }

  scopedClubId = resolveScopedClubId(
    data.map(club => ({ id: club.id, createdAt: club.created_at }))
  );
  const scopedClub = data.find(club => club.id === scopedClubId);
  console.log(
    `Using club scope for secretary/club_admin roles: ${scopedClub?.name || scopedClubId}`
  );
  return scopedClubId;
}

async function getRoleScope(roleName: string): Promise<RoleScope> {
  if (roleName === 'secretary' || roleName === 'club_admin') {
    return { club_id: await getScopedClubId(), show_id: null };
  }

  return { club_id: null, show_id: null };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function desiredRoleGrants(roleNames: readonly string[]): Promise<ScopedRoleGrant[]> {
  const desired: ScopedRoleGrant[] = [];

  for (const roleName of roleNames) {
    const roleId = await getRoleId(roleName);
    if (!roleId) throw new Error(`Required role '${roleName}' was not found`);
    const scope = await getRoleScope(roleName);
    desired.push({ roleId, clubId: scope.club_id, showId: scope.show_id });
  }

  return desired;
}

async function reconcileRoles(
  peopleId: string,
  authUserId: string,
  roleNames: readonly string[]
): Promise<void> {
  const desired = await desiredRoleGrants(roleNames);
  const { data, error } = await supabase
    .from('user_roles')
    .select('id, role_id, club_id, show_id, is_active')
    .eq('user_id', peopleId);

  if (error) throw new Error(`Role inventory failed: ${error.message}`);

  const plan = planRoleReconciliation(
    (data ?? []).map(grant => ({
      id: grant.id,
      roleId: grant.role_id,
      clubId: grant.club_id,
      showId: grant.show_id,
      isActive: grant.is_active,
    })),
    desired
  );

  console.log(
    `  Role plan: deactivate ${plan.deactivateIds.length}, reactivate ${plan.reactivateIds.length}, insert ${plan.insert.length}`
  );
  if (isPreview) return;

  if (plan.deactivateIds.length > 0) {
    const { error: deactivateError } = await supabase
      .from('user_roles')
      .update({ is_active: false })
      .in('id', plan.deactivateIds);
    if (deactivateError) throw new Error(`Role deactivation failed: ${deactivateError.message}`);
  }

  if (plan.reactivateIds.length > 0) {
    const { error: reactivateError } = await supabase
      .from('user_roles')
      .update({ is_active: true, auth_user_id: authUserId, expires_at: null })
      .in('id', plan.reactivateIds);
    if (reactivateError) throw new Error(`Role reactivation failed: ${reactivateError.message}`);
  }

  if (plan.insert.length > 0) {
    const { error: insertError } = await supabase.from('user_roles').insert(
      plan.insert.map(grant => ({
        user_id: peopleId,
        role_id: grant.roleId,
        club_id: grant.clubId,
        show_id: grant.showId,
        is_active: true,
        auth_user_id: authUserId,
        granted_at: new Date().toISOString(),
      }))
    );
    if (insertError) throw new Error(`Role insertion failed: ${insertError.message}`);
  }
}

/**
 * The account's auth user, searching every page. listUsers returns 50 users by default, and this
 * script now provisions over a hundred, so an unpaged lookup misses accounts on a re-run and then
 * tries to create them again.
 */
async function findAuthUserByEmail(email: string): Promise<User | undefined> {
  const perPage = 200;
  for (let page = 1; page <= 50; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(`Auth user lookup failed: ${error.message}`);
    const match = data.users.find(candidate => candidate.email?.toLowerCase() === email);
    if (match) return match;
    if (data.users.length < perPage) return undefined;
  }
  return undefined;
}

/**
 * A load exhibitor must not be sent to /onboarding, or every browser session for it waits on a
 * page that never renders (MYK9-3335). Mirrors scripts/entry-rush-fixture.ts.
 */
async function completeOnboarding(authUserId: string): Promise<void> {
  const { data, error } = await supabase
    .from('exhibitor_profiles')
    .update({ onboarding_completed_at: new Date().toISOString() })
    .eq('auth_user_id', authUserId)
    .is('onboarding_completed_at', null)
    .select('id');
  if (error) throw new Error(`Exhibitor onboarding update failed: ${error.message}`);
  if (data && data.length > 0) {
    console.log('  Exhibitor onboarding completed');
    return;
  }
  // Nothing to update: either already complete, or the profile row does not exist at all, which
  // would send every browser session for this account to /onboarding.
  const { data: existing, error: lookupError } = await supabase
    .from('exhibitor_profiles')
    .select('id')
    .eq('auth_user_id', authUserId)
    .maybeSingle();
  if (lookupError) throw new Error(`Exhibitor profile lookup failed: ${lookupError.message}`);
  if (!existing)
    throw new Error('No exhibitor_profiles row for this account; cannot mark onboarding complete');
  console.log('  Exhibitor onboarding already complete');
}

async function createTestUser(user: TestUser): Promise<TestUserResult> {
  const { email, passwordEnv, firstName, lastName, address, roles } = user;
  const password = process.env[passwordEnv];
  const addressColumns = address
    ? {
        street_address: address.streetAddress,
        city: address.city,
        state: address.state,
        zip_code: address.zipCode,
      }
    : {};

  if (!password) {
    return { success: false, email, error: `Missing ${passwordEnv}` };
  }

  console.log(`\nProcessing: ${email}`);

  try {
    const existingUser = await findAuthUserByEmail(email);
    let userId: string;

    if (existingUser) {
      console.log(`  Auth user exists: ${existingUser.id}`);
      userId = existingUser.id;

      if (!isPreview) {
        const { error: updateError } = await supabase.auth.admin.updateUserById(userId, {
          password,
          email_confirm: true,
          user_metadata: { first_name: firstName, last_name: lastName },
        });

        if (updateError) {
          throw new Error(`Auth password update failed: ${updateError.message}`);
        }
        console.log(`  Auth password reset from ${passwordEnv}`);
      }
    } else {
      if (isPreview) {
        console.log('  Auth user missing: would create');
        return { success: true, email, userId: '' };
      }
      const { data: authData, error: authError } = await supabase.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { first_name: firstName, last_name: lastName },
      });

      if (authError || !authData.user) {
        throw new Error(`Auth creation failed: ${authError?.message || 'missing user'}`);
      }

      userId = authData.user.id;
      console.log(`  Auth user created: ${userId}`);
    }

    if (authOnly) {
      console.log('  Auth-only mode: profile and role setup delegated to isolated SQL');
      return { success: true, email, userId };
    }

    const { data: profile } = await supabase
      .from('people')
      .select('id, auth_user_id')
      .eq('auth_user_id', userId)
      .maybeSingle();

    let peopleId: string | undefined;

    if (profile) {
      peopleId = profile.id;
      if (!isPreview) {
        const { error: updateError } = await supabase
          .from('people')
          .update({ first_name: firstName, last_name: lastName, email, ...addressColumns })
          .eq('auth_user_id', userId);

        if (updateError) {
          throw new Error(`People profile update failed: ${updateError.message}`);
        }
        console.log('  People profile updated');
      }
    } else {
      if (isPreview) {
        console.log('  People profile missing: would create');
        return { success: true, email, userId };
      }
      const { data: newProfile, error: insertError } = await supabase
        .from('people')
        .insert({
          auth_user_id: userId,
          first_name: firstName,
          last_name: lastName,
          email,
          ...addressColumns,
        })
        .select('id')
        .single();

      if (insertError) throw new Error(`People profile creation failed: ${insertError.message}`);
      peopleId = newProfile?.id;
      console.log('  People profile created');
    }

    if (!peopleId) {
      throw new Error('No people profile ID - cannot reconcile RBAC roles');
    } else {
      await reconcileRoles(peopleId, userId, roles);
      if (!isPreview && LOAD_EXHIBITOR_EMAILS.includes(email)) await completeOnboarding(userId);
    }

    return { success: true, email, userId };
  } catch (error) {
    const message = errorMessage(error);
    console.error(`  FAILED: ${message}`);
    return { success: false, email, error: message };
  }
}

async function main(): Promise<void> {
  console.log('========================================');
  console.log('E2E Test User Setup');
  console.log('========================================');
  console.log(`Mode: ${setupMode}`);
  console.log(
    "Passwords: loaded from each account's E2E_*_PASSWORD env var; values are not printed"
  );

  if (authOnly) {
    console.log('\nAuth-only mode enabled; skipping PostgREST profile and role setup.');
  } else {
    console.log('\nFetching available roles...');
    const { data: rolesData, error: rolesError } = await supabase
      .from('roles')
      .select('id, name, description');

    if (rolesError) {
      console.error('Could not fetch roles:', rolesError.message);
    } else {
      console.log('Available roles:');
      for (const role of rolesData ?? []) {
        roleIdCache[role.name] = role.id;
        console.log(`  - ${role.name} (${role.id})`);
      }
    }
  }

  const results: TestUserResult[] = [];
  console.log(`Accounts in this run: ${TEST_USERS.length} of ${CANONICAL_TEST_USERS.length}`);
  for (const user of TEST_USERS) {
    results.push(await createTestUser(user));
  }

  const successful = results.filter(
    (result): result is Extract<TestUserResult, { success: true }> => result.success
  );
  const failed = results.filter(
    (result): result is Extract<TestUserResult, { success: false }> => !result.success
  );

  console.log('\n========================================');
  console.log('Summary');
  console.log('========================================');
  console.log(`\nSuccessful: ${successful.length}/${results.length}`);
  successful.forEach(result => console.log(`  - ${result.email}`));

  if (failed.length > 0) {
    console.log(`\nFailed: ${failed.length}/${results.length}`);
    failed.forEach(result => console.log(`  - ${result.email}: ${result.error}`));
    process.exitCode = 1;
  }

  console.log('\n========================================');
  console.log('Test Credentials');
  console.log('========================================');
  console.log('Password: loaded from local/CI env; not printed');
  console.log('\nAccounts:');
  // roles[0] is not guaranteed: the per-show load secretaries carry no roles
  // here on purpose, because seed-load-fixture.sql grants each one a club-level
  // secretary role on its OWN load club. Indexing blindly crashed this summary
  // AFTER the accounts were created, turning a successful --apply into a
  // non-zero exit that read like a failure.
  TEST_USERS.forEach(user =>
    console.log(`  ${(user.roles[0] ?? 'no role').padEnd(12)} : ${user.email}`)
  );
}

main().catch(error => {
  console.error(errorMessage(error));
  process.exitCode = 1;
});
