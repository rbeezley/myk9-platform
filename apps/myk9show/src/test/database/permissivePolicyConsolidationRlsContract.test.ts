import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  availabilityMigration,
  catalogMigration,
  expectedPolicyTables,
  identityMigration,
  intentionalPolicyOverlaps,
  migrationNames,
  operationsMigration,
  policyCommands,
  policyRoleClasses,
  showdayMigration,
} from './permissivePolicyConsolidationConfig';
import {
  allowed,
  applies,
  assignments,
  insert,
  manage,
  remove,
  select,
  splitManage,
  splitNames,
  update,
  type Policy,
} from './permissivePolicyModel';
import {
  expectedForwardPolicySignature,
  expectedRollbackPolicySignature,
} from './permissivePolicySqlDigests';
import { policyDefinitionSignature } from './permissivePolicySqlContract';

interface TableCase {
  table: string;
  migration: string;
  before: Policy[];
  after: Policy[];
  drops: string[];
  creates: string[];
}

const migrationsDir = resolve(__dirname, '../../../../../supabase/migrations');
const rollbackPath = resolve(
  __dirname,
  '../../../../../openspec/changes/archive/2026-07-28-consolidate-permissive-rls-policies/rollback.sql'
);

/**
 * Later migrations that intentionally change policies on the reviewed tables.
 *
 * The tripwire below exists so nobody edits these policies without the
 * consolidation model being re-reviewed. Recording the migration here IS that
 * review — it is not a bypass, and the tripwire keeps firing for every file not
 * listed. Each entry states which reviewed tables it touches and what it changes,
 * so the next reader can tell at a glance whether the consolidation still holds.
 */
const reviewedLaterPolicyDdl: Readonly<Record<string, string>> = {
  '20261223215700_myk9_3435_unapproved_club_powers.sql':
    'MYK9-3435. From this inventory it touches dogs only: dogs_insert is dropped and created ' +
    'again as the same single authenticated INSERT policy, with a narrower WITH CHECK ' +
    '(may_write_for_person on both ownership columns). No other policy, command or role changes, ' +
    'so the consolidation counts this test pins are unaffected.',
  '20260731180000_exclude_anonymous_sessions_from_account_reads.sql':
    'MYK9-117 / SA-2026-07-29-02. Adds public.is_real_account() to unconditional SELECT ' +
    'policies so an anonymous (ringside passcode) session cannot read volunteer PII, the ' +
    'RBAC catalog or audit data. From this inventory it touches offline_scoring, volunteers, ' +
    'volunteer_roles, volunteer_class_assignments and volunteer_general_assignments. SELECT ' +
    'policies only — no INSERT/UPDATE/DELETE policy, grant, RLS-mode or helper changes, so ' +
    'the consolidation counts this test pins are unaffected.',
  '20260801160000_remove_steward_office_writes.sql':
    'MYK9-147. Adds public.is_show_office_manager() and replaces the office-write arm on ' +
    'judge_assignments (judge_assignments_insert/update/delete) and enrollments ' +
    '(enrollments_insert/update) so steward/chairman show-official access no longer satisfies ' +
    'those mutation policies — only site admin, club admin, or the current show/club secretary ' +
    'do. Policy names and command/role topology are unchanged (the same INSERT/UPDATE/DELETE ' +
    'policies remain on the same tables, to the same authenticated/public roles); only the ' +
    'USING/WITH CHECK predicate swaps an is_show_official()-derived manager check for ' +
    'is_show_office_manager(). enrollments SELECT, and every other reviewed table, are ' +
    'untouched. No grant, RLS-mode, or existing-helper change, so the consolidation counts and ' +
    'overlap groups this test pins are unaffected.',
  '20260912154500_scope_public_select_policies_to_published_shows.sql':
    'MYK9-469 / SA-2026-09-12-01. Replaces the unconditional USING (TRUE) on four PUBLIC SELECT ' +
    'policies that let anon read rows belonging to unpublished shows: from this inventory it ' +
    'touches judge_assignments (judge_assignments_select) only — armbands, achievements and ' +
    'show_templates are not reviewed tables. The public predicate admits the row when its show ' +
    'is non-deleted and in published/upcoming/in_progress/completed; the authenticated policy ' +
    'repeats it and adds the assigned judge, show office managers, show officials and site ' +
    'admin. SPLITS the single PUBLIC judge_assignments_select into judge_assignments_anon_select ' +
    '(TO anon, public predicate only) plus judge_assignments_select (TO authenticated), because ' +
    'anon has no EXECUTE on is_show_office_manager/can_manage_show and evaluating them raises ' +
    '42501 for the whole request — the shape entries already uses (entries_anon_select_for_tv TO ' +
    'anon, entries_select TO authenticated). The two policies target DIFFERENT roles, so they ' +
    'form no multiple-permissive-policies overlap and add nothing to the MYK9-112 debt. SELECT ' +
    'only — no INSERT/UPDATE/DELETE policy, grant, RLS-mode or helper change, so the ' +
    'consolidation counts this test pins are unaffected.',
  '20260912171500_scope_unscoped_role_predicates.sql':
    'MYK9-470 / SA-2026-09-12-02. Replaces the ARGUMENT-LESS is_club_admin()/is_trial_secretary() ' +
    '("any club") with show-scoped predicates. From this inventory it touches vaccinations ' +
    '(vaccinations_select) and offline_scoring (offline_scoring_insert/update/delete); the other ' +
    'tables in the migration — nationals_scores/rankings/advancement and result_submissions — are ' +
    'not reviewed tables. volunteer_roles IS a reviewed table and is deliberately NOT changed: it ' +
    'has no show_id or club_id to scope by, so its unscoped write is recorded as an intentional ' +
    'boundary in a COMMENT ON TABLE instead. Policy names, commands and roles are all unchanged ' +
    '(same SELECT on vaccinations, same INSERT/UPDATE/DELETE on offline_scoring, all TO ' +
    'authenticated) — predicates only, like the MYK9-147 and MYK9-469 entries above. Scoping uses ' +
    'the UNCORRELATED manageable_show_ids() and a new secretary-only trial_secretary_show_ids(), ' +
    'never a per-row can_manage_show(), so it does not reintroduce the 20260611120000 ' +
    'statement-timeout shape. offline_scoring_select (is_real_account, MYK9-117) and ' +
    'volunteer_roles_select are untouched, so the consolidation counts and overlap groups this ' +
    'test pins are unaffected.',
  '20260912194500_vaccinations_select_dog_soft_delete.sql':
    'MYK9-475. From this inventory it touches vaccinations (vaccinations_select) only. Adds the ' +
    'dog-level `deleted_at IS NULL` gate that the owner arm was missing, by restructuring the ' +
    'predicate into one correlated EXISTS over dogs.id so soft-delete AND-s over every ' +
    'dog-derived arm — the same shape achievements_select took in MYK9-469, and matching ' +
    "dogs_select. Narrowing only: it removes access to a soft-deleted dog's records and adds " +
    'none. Same policy name, same SELECT command, same TO authenticated role — predicate only, ' +
    'like the MYK9-147 / MYK9-469 / MYK9-470 entries above. The MYK9-470 secretary arm and its ' +
    'UNCORRELATED trial_secretary_show_ids() are preserved, and vaccinations ' +
    'INSERT/UPDATE/DELETE (which carry a has_effective_premium_access arm) are untouched, so ' +
    'the consolidation counts this test pins are unaffected.',
  '20260918173900_scope_enrollments_select_to_show_club.sql':
    'MYK9-663. From this inventory it touches enrollments (enrollments_select) only. The role ' +
    'disjunct matched `ur.show_id = enrollments.show_id OR ur.show_id IS NULL` with no ' +
    'ur.club_id term, and club-scoped staff appointments are exactly the show_id IS NULL rows, ' +
    "so any club's secretary or club_admin read EVERY club's enrollments. Replaces that one " +
    'disjunct with `show_id IN (SELECT manageable_show_ids())` — the same UNCORRELATED shape ' +
    'entries_select took in MYK9-126 (20260730170000), never a per-row can_manage_show(), so it ' +
    'does not reintroduce the 20260611120000 statement-timeout shape. Club-scoped manager reads ' +
    "are narrowed to the show's club. The is_site_admin, is_show_official(show_id), " +
    'is_platform_admin and handler_id arms are carried over byte-identical, so the exhibitor and ' +
    'show-official reads are untouched. Same policy name, same SELECT command, same TO public ' +
    'role — predicate only, like the MYK9-147 / MYK9-469 / MYK9-470 / MYK9-475 entries above. ' +
    'enrollments_insert and enrollments_update are untouched, so the consolidation counts and ' +
    'overlap groups this test pins are unaffected.',
  '20260919135700_enrollment_select_show_scope.sql':
    'MYK9-663 follow-up. Replaces the already-applied enrollments_select policy and aligns ' +
    'entries_select with the new uncorrelated entry_enrollment_select_show_ids() helper. That ' +
    'helper keeps club-scoped secretary/club_admin access within the show club and keeps a ' +
    'show-pinned club_admin on the assigned show, avoiding the widening caused by ' +
    'manageable_show_ids(). The migration also corrects can_manage_show() and ' +
    'is_show_office_manager() so entries/enrollments mutation policies cannot write through the ' +
    'same pinned-role widening. The helper is SECURITY DEFINER and granted only to ' +
    'authenticated/service_role; anon remains excluded by the existing table grant contract. ' +
    'The SELECT policy names, commands and TO public role remain unchanged.',
  '20260924051700_myk9_660_667_668_manager_reads_catalog_writes_official_hoist.sql':
    'MYK9-660 / MYK9-667 / MYK9-668. From this inventory it touches enrollments ' +
    '(enrollments_select) and volunteer_roles (volunteer_roles_manage_insert/update/delete). It ' +
    'also widens the waitlist_entries and result_submissions SELECT policies (not reviewed ' +
    'tables) and adds a COMMENT, with no predicate change, to judge_availability_select and to ' +
    'vaccinations_select. enrollments_select replaces the correlated per-row is_show_official(show_id) ' +
    'with `show_id IN (SELECT official_show_ids())`, an uncorrelated SECURITY DEFINER set that ' +
    'keeps all three is_show_official arms (site admin; club-scoped secretary/chairman/steward; ' +
    'show-scoped steward) and is granted to authenticated/service_role only — anon holds no ' +
    'privilege on enrollments. The other enrollments_select arms are carried over byte-identical. ' +
    'volunteer_roles_manage_* narrow from any-club club admin/secretary or platform admin to ' +
    'is_site_admin() via ALTER POLICY; volunteer_roles_select is untouched. Same policy names, ' +
    'commands and roles throughout — predicates only, so the consolidation counts and overlap ' +
    'groups this test pins are unaffected.',
  '20260927174500_dogs_directory_show_scoped_secretary.sql':
    'MYK9-854. From this inventory it touches dogs (dogs_select) and people (people_select) ' +
    'only. A SHOW-scoped secretary (club_id and show_id both set on her user_roles row) fell ' +
    'through the is_show_manager() arm — is_trial_secretary() was narrowed to club-wide-only ' +
    '(show_id IS NULL) by 20260830210000 — and could see only her own dogs, not the shared ' +
    'directory a secretary needs to key in a mail-in entry. Adds a new, narrowly-named ' +
    'can_read_dog_directory() = is_show_manager() OR is_any_secretary() (any granularity) and ' +
    'swaps ONLY the is_show_manager() term for it in dogs_select and people_select — ' +
    'is_show_manager() itself is untouched (not CREATE OR REPLACEd here), so every one of its ' +
    '~30 other callers (entries, judge_assignments, people_private, user_roles_select, clubs, ' +
    'achievements, armbands, and more) keeps its existing, narrower meaning. Same policy names, ' +
    'same SELECT command, same TO authenticated role on both tables — predicate only, like the ' +
    'MYK9-147 / MYK9-469 / MYK9-470 entries above. dog_registrations_select is not in this ' +
    'inventory and is not edited: it delegates to dogs_select via an un-DEFINERed EXISTS with ' +
    'no BYPASSRLS, so it widens transitively with no text change. user_roles, entries, ' +
    'judge_assignments, and every other is_show_manager() caller are untouched, so the ' +
    'consolidation counts and overlap groups this test pins are unaffected.',
  '20261012224900_dogs_update_secretary_created_dogs.sql':
    'From this inventory it touches dogs (dogs_update) only. A secretary was offered Edit on ' +
    'every dog she could read (MYK9-854) but dogs_update admitted only the owner, co-owner, ' +
    'site admin, or a manager of a show the dog is already entered in, so a mail-in edit made ' +
    'before the entry existed was refused on every upload and Retry. The predicate moves into ' +
    'a new dog_edit_allowed() fed the row columns and gains two arms: created_from_show_id is ' +
    'a show the caller can manage, and created_by is the caller while she still holds a staff ' +
    'role. Same policy name, same single UPDATE policy, same TO authenticated role, USING and ' +
    'WITH CHECK identical — predicate only, like the MYK9-147 / MYK9-854 entries above. ' +
    'dogs_insert / dogs_insert_secretary (the policies this test pins for dogs), dogs_select ' +
    'and dogs_delete are untouched, so the consolidation counts and overlap groups are ' +
    'unaffected.',
  '20261013143900_people_update_secretary_created_people.sql':
    'From this inventory it touches people (people_update) only. A secretary could not save ' +
    'an edit to a mail-in person she had just created in Quick Create (MYK9-1134): ' +
    'people_update and update_person_details admitted only the person themselves, a site ' +
    'admin, or a manager of a show the person is already entered in. The predicate moves ' +
    'into a new person_edit_allowed() fed the row columns and gains two arms, both only for ' +
    'a person with no sign-in account: created_from_show_id is a show the caller can manage, ' +
    'and created_by is the caller while she still holds a staff role. Same policy name, same ' +
    'single UPDATE policy, same TO authenticated role, USING and WITH CHECK identical — ' +
    'predicate only, like the dogs_update entry above. people_insert (the other policy this ' +
    'test pins for people) and people_select are untouched, so the consolidation counts and ' +
    'overlap groups are unaffected.',
  '20261023154300_myk9_639_payment_link_order_owner_read.sql':
    'MYK9-639. From this inventory it touches stripe_orders (stripe_orders_select) only. A ' +
    "secretary payment-link order is written with customer_id NULL, so the policy's customer " +
    'arm never admitted it and My Payments omitted every link-paid charge. The customer and ' +
    'is_platform_admin arms are carried over byte-identical; one arm is ADDED, applying only ' +
    'to rows the customer arm can never match (customer_id IS NULL): `stripe_checkout_session_id ' +
    'IN (SELECT my_entry_payment_link_session_ids())`, an UNCORRELATED SECURITY DEFINER set in ' +
    'the manageable_show_ids() shape, never a per-row call. The set holds a session only when ' +
    "every entry on its persisted entry_payment_links row is the caller's (its handler; the " +
    "dog's owner or co-owner only on a handler-less entry) and in the link's show, deciding " +
    'against the LINK, never stripe_orders.entry_ids (accepted lines only, while ' +
    'amount_cents is the whole charge). EXECUTE is granted to authenticated only; anon holds no ' +
    'privilege on stripe_orders. Same policy name, same SELECT command, same TO authenticated ' +
    'role — predicate only. stripe_orders_manage_insert/update/delete are untouched, so the ' +
    'consolidation counts and overlap groups this test pins are unaffected.',
  '20261128235700_myk9_2577_judge_assignments_select_hoist.sql':
    'MYK9-2577. Drops and recreates judge_assignments_select (TO authenticated) with the same ' +
    'name, the same SELECT command and the same role; the first three arms are verbatim and the ' +
    'two per-row calls (is_show_office_manager, is_show_official) become IN (SELECT ' +
    'entry_enrollment_select_show_ids()) and IN (SELECT official_show_ids()), the same sets ' +
    'once per statement. The visible rows are pinned by its behavioral SQL test. ' +
    'judge_assignments_anon_select, every write policy, and every other table are untouched, ' +
    'with no new function or grant change. It also rewrites the body of entry_enrollment_select_show_ids() in place (same set, driven by the caller own role rows, not a scan of every show), so the consolidation counts this test pins are unaffected.',
  '20261206224300_myk9_2333_volunteer_rows_same_show.sql':
    'MYK9-2333. From this inventory it touches volunteer_class_assignments ' +
    '(volunteer_class_assignments_manage_insert/update) only. Drops and recreates both with the ' +
    'same names, the same INSERT/UPDATE commands and the same TO authenticated role; the ' +
    'existing can_manage_show(volunteer_show_id(volunteer_id)) arm is kept verbatim and ANDed ' +
    "with an EXISTS over classes/trials that the class is in the volunteer's show. Narrowing " +
    'only. The manage_delete and select policies, volunteers and volunteer_general_assignments ' +
    'are untouched, and there is no grant or RLS-mode change, so the consolidation counts and ' +
    'overlap groups this test pins are unaffected. Pinned by its behavioral SQL test.',
  '20261221061700_myk9_3226_rls_advisor_cleanup.sql':
    'MYK9-3226. Clears the advisor overlaps on dogs INSERT and all four push_subscriptions ' +
    'commands, which this test recorded in July as intentional because merging would change ' +
    'the role set (TO public versus TO authenticated). Re-checked live on 2026-12-21: the only ' +
    'role that holds a privilege on either table and is subject to RLS is authenticated; every ' +
    'other privileged role (postgres, service_role, supabase_admin, the etl and read-only ' +
    'users) has BYPASSRLS, and anon holds none. So TO public reaches nobody beyond TO ' +
    'authenticated. dogs_insert and dogs_insert_secretary become one dogs_insert TO ' +
    'authenticated whose WITH CHECK is exactly their union; "Users manage own subscriptions" ' +
    '(owner only) is dropped as a strict subset of push_subscriptions_user_access (owner or ' +
    'platform admin). sync_conflicts_select keeps its name, command, role and arms and only ' +
    'moves auth.jwt() into its own SELECT. No grant, RLS-mode or helper change. The July model ' +
    'below stays the record of that migration, not of the live state.',
  '20261222141300_myk9_3356_cancelled_shows_public.sql':
    'judge_assignments_select and judge_assignments_anon_select: ALTER only, same roles and command; the public-show arm also admits a cancelled show that had been public (MYK9-3356).',
  '20261223165300_myk9_3411_directory_after_club_approval.sql':
    'MYK9-3411. From this inventory it touches dogs (dogs_select) and people (people_select). ' +
    'can_read_dog_directory() now needs an approved, live club (authorized_at set, deleted_at null) ' +
    'behind the staff role, so a new club cannot read every person and dog before approval; each ' +
    'policy gains a read-back arm for rows the caller created while she holds a staff role ' +
    '(people: unclaimed rows only). Same policy names, same single SELECT command, same TO ' +
    'authenticated role; the INSERT policies this test pins for dogs are untouched, so the ' +
    'consolidation counts and overlap groups are unaffected.',
  '20261230014300_myk9_3764_dog_edit_rights_end.sql':
    'From this inventory it touches dogs (dogs_update) only. The staff arms of ' +
    'dog_edit_allowed() had no end date; for a dog whose owner has an account they now end ' +
    '30 days after the show, or after the dog was added. The function takes created_at, so ' +
    'the policy is recreated to pass it. Same name, same single UPDATE policy, same ' +
    'TO authenticated role; USING applies the end date to the stored row and WITH CHECK ' +
    'does not apply it to the new one. Predicate only.',
  '20261230232300_myk9_3779_unproven_sign_in_stays_editable.sql':
    'MYK9-3779. From this inventory it touches people (people_select) only. The staff creator ' +
    'read-back arm applied to people with no sign-in; it now also covers a person whose account ' +
    'has neither confirmed its email nor signed in, so an unconfirmed sign-up does not hide the ' +
    'person from the staff member who added them. Same policy name, same single SELECT command, ' +
    'same TO authenticated role; no INSERT or UPDATE policy changes, so the consolidation counts ' +
    'and overlap groups are unaffected.',
  '20261231142300_myk9_3855_hide_test_accounts.sql':
    'MYK9-3855. From this inventory it touches dogs (dogs_select) and people (people_select). ' +
    'The directory arm of each now also skips test accounts and their dogs for staff of a real ' +
    'club. Same policy names, same single SELECT command, same TO authenticated role; narrowing ' +
    'only, and no INSERT/UPDATE/DELETE policy is touched, so the consolidation counts this test ' +
    'pins are unaffected.',
};

const tableCases: TableCase[] = [
  {
    table: 'dogs',
    migration: availabilityMigration,
    before: [
      insert('dogs_insert', 'authenticated', ['owner', 'coOwner', 'siteAdmin']),
      insert('dogs_insert_secretary', 'public', ['secretaryInsert']),
    ],
    after: [
      insert('dogs_insert', 'authenticated', ['owner', 'coOwner', 'siteAdmin']),
      insert('dogs_insert_secretary', 'public', ['secretaryInsert']),
    ],
    drops: [],
    creates: [],
  },
  {
    table: 'enrollments',
    migration: identityMigration,
    before: [
      insert('enrollments_insert_show_official', 'public', ['official']),
      insert('registrations_insert_admin', 'public', ['admin']),
      insert('registrations_insert_own', 'public', ['own']),
      select('enrollments_select_show_official', 'public', ['official']),
      select('enrollments_select_show_secretary', 'public', ['secretary']),
      select('registrations_select_admin', 'public', ['admin']),
      select('registrations_select_own', 'public', ['own']),
      update('enrollments_update_show_official', 'public', ['official']),
      update('registrations_update_admin', 'public', ['admin']),
      update('registrations_update_own', 'public', ['own']),
    ],
    after: [
      insert('enrollments_insert', 'public', ['official', 'admin', 'own']),
      select('enrollments_select', 'public', ['official', 'secretary', 'admin', 'own']),
      update('enrollments_update', 'public', ['official', 'admin', 'own']),
    ],
    drops: [
      'enrollments_insert_show_official',
      'registrations_insert_admin',
      'registrations_insert_own',
      'enrollments_select_show_official',
      'enrollments_select_show_secretary',
      'registrations_select_admin',
      'registrations_select_own',
      'enrollments_update_show_official',
      'registrations_update_admin',
      'registrations_update_own',
    ],
    creates: ['enrollments_insert', 'enrollments_select', 'enrollments_update'],
  },
  {
    table: 'exhibitor_profiles',
    migration: identityMigration,
    before: [
      select('exhibitor_profiles_select', 'public', ['admin', 'own']),
      select('users_view_own_profile', 'public', ['own']),
    ],
    after: [select('exhibitor_profiles_select', 'public', ['admin', 'own'])],
    drops: ['exhibitor_profiles_select', 'users_view_own_profile'],
    creates: ['exhibitor_profiles_select'],
  },
  {
    table: 'judge_assignments',
    migration: showdayMigration,
    before: [
      manage('judge_assignments_write', 'authenticated', ['manager']),
      select('judge_assignments_select', 'public', ['TRUE']),
    ],
    after: [
      ...splitManage('judge_assignments', 'authenticated', ['manager']),
      select('judge_assignments_select', 'public', ['TRUE']),
    ],
    drops: ['judge_assignments_write'],
    creates: splitNames('judge_assignments'),
  },
  {
    table: 'judge_availability',
    migration: availabilityMigration,
    before: [
      manage('Admins can manage all availability', 'public', ['admin']),
      manage('Users can manage own availability', 'public', ['own']),
      select('Secretaries can view all availability', 'public', ['secretary']),
      select('Users can view own availability', 'public', ['own']),
    ],
    after: [
      insert('judge_availability_insert', 'public', ['admin', 'own']),
      select('judge_availability_select', 'public', ['admin', 'own', 'secretary']),
      update('judge_availability_update', 'public', ['admin', 'own']),
      remove('judge_availability_delete', 'public', ['admin', 'own']),
    ],
    drops: [
      'Admins can manage all availability',
      'Users can manage own availability',
      'Secretaries can view all availability',
      'Users can view own availability',
    ],
    creates: [
      'judge_availability_insert',
      'judge_availability_select',
      'judge_availability_update',
      'judge_availability_delete',
    ],
  },
  {
    table: 'notification_queue',
    migration: operationsMigration,
    before: [
      manage('notification_queue_manage', 'authenticated', ['admin']),
      select('notification_queue_select', 'authenticated', ['own', 'admin']),
    ],
    after: [
      ...splitManage('notification_queue', 'authenticated', ['admin']),
      select('notification_queue_select', 'authenticated', ['own', 'admin']),
    ],
    drops: ['notification_queue_manage'],
    creates: splitNames('notification_queue'),
  },
  {
    table: 'offline_scoring',
    migration: showdayMigration,
    before: [
      manage('offline_scoring_manage', 'authenticated', ['manager']),
      select('offline_scoring_select', 'authenticated', ['TRUE']),
    ],
    after: [
      ...splitManage('offline_scoring', 'authenticated', ['manager']),
      select('offline_scoring_select', 'authenticated', ['TRUE']),
    ],
    drops: ['offline_scoring_manage'],
    creates: splitNames('offline_scoring'),
  },
  {
    table: 'people',
    migration: identityMigration,
    before: [
      insert('people_insert', 'authenticated', ['self', 'siteAdmin']),
      insert('people_insert_secretary', 'authenticated', ['secretaryNew']),
      update('people_update_own', 'authenticated', ['own']),
      update('people_update_privileged', 'authenticated', ['privileged', 'siteAdmin']),
    ],
    after: [
      insert('people_insert', 'authenticated', ['self', 'siteAdmin', 'secretaryNew']),
      update('people_update', 'authenticated', ['own', 'privileged', 'siteAdmin']),
    ],
    drops: [
      'people_insert',
      'people_insert_secretary',
      'people_update_own',
      'people_update_privileged',
    ],
    creates: ['people_insert', 'people_update'],
  },
  {
    table: 'push_notification_queue',
    migration: operationsMigration,
    before: [
      manage('push_notification_queue_manage', 'authenticated', ['admin']),
      select('push_notification_queue_select', 'authenticated', ['own', 'admin']),
    ],
    after: [
      ...splitManage('push_notification_queue', 'authenticated', ['admin']),
      select('push_notification_queue_select', 'authenticated', ['own', 'admin']),
    ],
    drops: ['push_notification_queue_manage'],
    creates: splitNames('push_notification_queue'),
  },
  {
    table: 'push_subscriptions',
    migration: availabilityMigration,
    before: [
      manage('Users manage own subscriptions', 'public', ['own']),
      manage('push_subscriptions_user_access', 'authenticated', ['own', 'admin']),
    ],
    after: [
      manage('Users manage own subscriptions', 'public', ['own']),
      manage('push_subscriptions_user_access', 'authenticated', ['own', 'admin']),
    ],
    drops: [],
    creates: [],
  },
  {
    table: 'role_requests',
    migration: identityMigration,
    before: [
      select('Site admins can view role requests', 'authenticated', ['admin']),
      select('Users can view their own role requests', 'authenticated', ['own']),
    ],
    after: [select('role_requests_select', 'authenticated', ['admin', 'own'])],
    drops: ['Site admins can view role requests', 'Users can view their own role requests'],
    creates: ['role_requests_select'],
  },
  ...[
    ['sport_class_rules', 'sport_class_rules_modify', 'sport_class_rules_select'],
    ['sport_templates', 'sport_templates_modify', 'sport_templates_select'],
    ['sport_titles', 'sport_titles_modify', 'sport_titles_select'],
  ].map(([table, manageName, selectName]): TableCase => ({
    table,
    migration: catalogMigration,
    before: [
      manage(manageName, 'authenticated', ['admin']),
      select(selectName, 'public', ['TRUE']),
    ],
    after: [
      ...splitManage(`${table}_manage`, 'authenticated', ['admin']),
      select(selectName, 'public', ['TRUE']),
    ],
    drops: [manageName],
    creates: splitNames(`${table}_manage`),
  })),
  ...[
    ['stripe_customers', 'own'],
    ['stripe_orders', 'ownCustomer'],
    ['stripe_subscriptions', 'ownCustomer'],
  ].map(([table, ownAtom]): TableCase => ({
    table,
    migration: operationsMigration,
    before: [
      manage(`${table}_manage`, 'authenticated', ['admin']),
      select(`${table}_select`, 'authenticated', [ownAtom, 'admin']),
    ],
    after: [
      ...splitManage(`${table}_manage`, 'authenticated', ['admin']),
      select(`${table}_select`, 'authenticated', [ownAtom, 'admin']),
    ],
    drops: [`${table}_manage`],
    creates: splitNames(`${table}_manage`),
  })),
  {
    table: 'sync_conflicts',
    migration: operationsMigration,
    before: [
      manage('sync_conflicts_manage', 'authenticated', ['admin']),
      select('sync_conflicts_select', 'authenticated', ['nonAnonymous']),
    ],
    after: [
      ...splitManage('sync_conflicts', 'authenticated', ['admin']),
      select('sync_conflicts_select', 'authenticated', ['nonAnonymous', 'admin']),
    ],
    drops: ['sync_conflicts_manage', 'sync_conflicts_select'],
    creates: [...splitNames('sync_conflicts'), 'sync_conflicts_select'],
  },
  {
    table: 'vaccinations',
    migration: identityMigration,
    before: [
      select('vaccinations_select', 'authenticated', ['owner', 'admin']),
      select('vaccinations_secretary_select', 'authenticated', ['secretary']),
    ],
    after: [select('vaccinations_select', 'authenticated', ['owner', 'admin', 'secretary'])],
    drops: ['vaccinations_select', 'vaccinations_secretary_select'],
    creates: ['vaccinations_select'],
  },
  ...[
    [
      'volunteer_class_assignments',
      'Show managers can manage class assignments',
      'Authenticated users can view class assignments',
    ],
    [
      'volunteer_general_assignments',
      'Show managers can manage general assignments',
      'Authenticated users can view general assignments',
    ],
    [
      'volunteers',
      'Show managers can manage volunteers',
      'Authenticated users can view volunteers',
    ],
  ].map(([table, manageName, selectName]): TableCase => ({
    table,
    migration: catalogMigration,
    before: [
      manage(manageName, 'authenticated', ['manager']),
      select(selectName, 'authenticated', ['TRUE']),
    ],
    after: [
      ...splitManage(`${table}_manage`, 'authenticated', ['manager']),
      select(selectName, 'authenticated', ['TRUE']),
    ],
    drops: [manageName],
    creates: splitNames(`${table}_manage`),
  })),
  {
    table: 'volunteer_roles',
    migration: catalogMigration,
    before: [
      manage('volunteer_roles_manage', 'authenticated', ['manager']),
      select('volunteer_roles_select', 'authenticated', ['TRUE']),
    ],
    after: [
      ...splitManage('volunteer_roles_manage', 'authenticated', ['manager']),
      select('volunteer_roles_select', 'authenticated', ['TRUE']),
    ],
    drops: ['volunteer_roles_manage'],
    creates: splitNames('volunteer_roles_manage'),
  },
];

function sourceFor(name: string): string {
  const path = join(migrationsDir, name);
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

describe('MYK9-112 permissive-policy consolidation contract', () => {
  it('covers the exact 23-table applied inventory', () => {
    expect(tableCases.map(entry => entry.table).sort()).toEqual(expectedPolicyTables);
  });

  it.each(tableCases)('$table preserves every role/command predicate outcome', tableCase => {
    const atoms = [
      ...new Set(
        [...tableCase.before, ...tableCase.after].flatMap(policyValue => [
          ...policyValue.using,
          ...policyValue.check,
        ])
      ),
    ];

    for (const assignment of assignments(atoms)) {
      for (const role of policyRoleClasses) {
        for (const command of policyCommands) {
          const paths: ('using' | 'check')[] =
            command === 'UPDATE'
              ? ['using', 'check']
              : command === 'INSERT'
                ? ['check']
                : ['using'];
          for (const path of paths) {
            expect(
              allowed(tableCase.after, role, command, path, assignment),
              `${tableCase.table} ${role} ${command} ${path} ${JSON.stringify(assignment)}`
            ).toBe(allowed(tableCase.before, role, command, path, assignment));
          }
        }
      }
    }
  });

  it('creates every reviewed migration before policy assertions run', () => {
    for (const migration of migrationNames) {
      expect(existsSync(join(migrationsDir, migration)), migration).toBe(true);
    }
  });

  it.each(tableCases.filter(entry => entry.drops.length > 0))(
    '$table drops reviewed policies and creates the target command/role topology',
    tableCase => {
      const source = sourceFor(tableCase.migration);
      const normalizedSource = source.toLowerCase().replace(/\s+/g, ' ');
      for (const name of tableCase.drops) {
        expect(normalizedSource).toContain(
          `drop policy if exists "${name.toLowerCase()}" on public.${tableCase.table}`
        );
      }

      for (const name of tableCase.creates) {
        const target = tableCase.after.find(policyValue => policyValue.name === name);
        expect(target, `${tableCase.table}.${name} target policy`).toBeDefined();
        expect(source.toLowerCase()).toMatch(
          new RegExp(
            `create\\s+policy\\s+"${name.toLowerCase()}"\\s+on\\s+public\\.${tableCase.table}` +
              `\\s+for\\s+${target!.command.toLowerCase()}\\s+to\\s+${target!.role}`
          )
        );
      }
    }
  );

  it('leaves grants, RLS mode, and authorization helpers unchanged', () => {
    const source = migrationNames.map(sourceFor).join('\n');
    expect(source).not.toMatch(/\b(?:grant|revoke)\b/i);
    expect(source).not.toMatch(/\b(?:enable|disable|force|no force)\s+row\s+level\s+security\b/i);
    expect(source).not.toMatch(/\bcreate\s+or\s+replace\s+function\b/i);
  });

  it('binds every created policy to its reviewed role, command, USING, and WITH CHECK SQL', () => {
    const source = migrationNames.map(sourceFor).join('\n');
    expect(policyDefinitionSignature(source)).toEqual(expectedForwardPolicySignature);
  });

  it('preserves duplicate definitions and accepts qualified or unqualified policy tables', () => {
    const source = `
      CREATE POLICY "duplicate" ON example FOR SELECT TO public USING (true);
      CREATE POLICY "duplicate" ON public.example FOR SELECT TO public USING (true);
    `;
    expect(policyDefinitionSignature(source).count).toBe(2);
  });

  it('fails closed when any CREATE POLICY statement cannot be parsed', () => {
    expect(() => policyDefinitionSignature('CREATE POLICY incomplete')).toThrow(
      'Parsed 0 of 1 CREATE POLICY statements'
    );
  });

  it('keeps an exact 70-policy forward-restoration artifact', () => {
    const rollback = readFileSync(rollbackPath, 'utf8');
    expect(policyDefinitionSignature(rollback)).toEqual(expectedRollbackPolicySignature);
  });

  it('does not rewrite the two intentionally layered policy sets', () => {
    const source = sourceFor(availabilityMigration);
    expect(source).not.toMatch(
      /(?:create|alter|drop)\s+policy[\s\S]{0,120}?on\s+public\.(?:dogs|push_subscriptions)\b/i
    );
  });

  it('retains only the five reviewed role-mismatched overlap groups', () => {
    const actual = new Set<string>();
    for (const tableCase of tableCases) {
      for (const role of policyRoleClasses) {
        for (const command of policyCommands) {
          const count = tableCase.after.filter(policyValue =>
            applies(policyValue, role, command)
          ).length;
          if (count > 1) actual.add(`${tableCase.table}|${role}|${command}`);
        }
      }
    }
    expect(actual).toEqual(intentionalPolicyOverlaps);
  });

  it('keeps the reviewed-exception list free of stale entries', () => {
    // An exception list nobody validates rots into a silent hole: rename or drop
    // the migration and the tripwire stays disarmed for a file that no longer
    // exists. Every entry must name a real migration that really does contain
    // policy DDL on a reviewed table — otherwise it should not be excepted.
    const existing = new Set(readdirSync(migrationsDir).filter(file => file.endsWith('.sql')));
    const affected = tableCases.map(entry => entry.table).join('|');
    const policyDdl = new RegExp(
      `(?:create|alter|drop)\\s+policy[\\s\\S]{0,160}?on\\s+(?:public\\.)?(?:${affected})\\b`,
      'i'
    );

    for (const [file, reason] of Object.entries(reviewedLaterPolicyDdl)) {
      expect(existing.has(file), `${file}: excepted but no such migration`).toBe(true);
      expect(reason.length, `${file}: exception needs a reason`).toBeGreaterThan(40);
      expect(
        readFileSync(join(migrationsDir, file), 'utf8'),
        `${file}: excepted but contains no policy DDL on a reviewed table — drop the exception`
      ).toMatch(policyDdl);
    }
  });

  it('rejects later policy DDL on the reviewed tables until the model is updated', () => {
    const lastMigration = availabilityMigration;
    const affected = tableCases.map(entry => entry.table).join('|');
    const laterPolicyDdl = new RegExp(
      `(?:create|alter|drop)\\s+policy[\\s\\S]{0,160}?on\\s+(?:public\\.)?(?:${affected})\\b`,
      'i'
    );
    const laterFiles = readdirSync(migrationsDir)
      .filter(file => file.endsWith('.sql') && file > lastMigration)
      .filter(file => !(file in reviewedLaterPolicyDdl))
      .sort();

    for (const file of laterFiles) {
      expect(readFileSync(join(migrationsDir, file), 'utf8'), file).not.toMatch(laterPolicyDdl);
    }
  });
});
