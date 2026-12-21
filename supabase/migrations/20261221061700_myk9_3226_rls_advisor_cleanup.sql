-- MYK9-3226: clear the remaining auth_rls_initplan and multiple_permissive_policies
-- advisor warnings without changing who can read or write anything.
--
-- Each block below restates the live rule (pg_policies, 2026-12-21) in a shape the
-- advisor accepts. The access comparison for every table is in the PR.
--
-- Role evidence for dogs and push_subscriptions (live, 2026-12-21): the only role
-- that holds a privilege on either table AND is subject to RLS is `authenticated`.
-- Every other role with a privilege (postgres, service_role, supabase_admin,
-- supabase_etl_admin, supabase_read_only_user) has BYPASSRLS, and anon holds no
-- privilege at all. So a `TO public` policy on these tables reaches nobody that a
-- `TO authenticated` policy does not, which is what lets them merge.

-- ---------------------------------------------------------------------------
-- platform_settings: initplan form only. The two SELECT policies stay separate on
-- purpose (platformSettingsAnonFeeReadContract.test.ts): platform_settings_select
-- keeps its is-not-anonymous guard so a future operator column is not handed to
-- anonymous sessions by default, and the anonymous-session fee read is its own
-- policy that must be revisited instead. That overlap is the one advisor warning
-- this migration leaves in place.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS platform_settings_select ON public.platform_settings;
CREATE POLICY platform_settings_select ON public.platform_settings
  FOR SELECT
  TO authenticated
  USING (((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE);

DROP POLICY IF EXISTS platform_settings_fee_read_anonymous_session ON public.platform_settings;
CREATE POLICY platform_settings_fee_read_anonymous_session ON public.platform_settings
  FOR SELECT
  TO authenticated
  USING (((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS TRUE);

-- ---------------------------------------------------------------------------
-- sync_conflicts: initplan form only. Non-anonymous sessions or platform admins.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS sync_conflicts_select ON public.sync_conflicts;
CREATE POLICY sync_conflicts_select ON public.sync_conflicts
  FOR SELECT
  TO authenticated
  USING (
    ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
    OR (SELECT public.is_platform_admin())
  );

-- ---------------------------------------------------------------------------
-- club_waiver_versions: two authenticated SELECT policies become one. Permissive
-- policies are OR-ed, so the merged USING is exactly the union: managers read the
-- versions of waivers they can see, and show secretaries read the versions behind
-- the acceptances they can see, even after the waiver moved on.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS club_waiver_versions_manager_select ON public.club_waiver_versions;
DROP POLICY IF EXISTS club_waiver_versions_secretary_select ON public.club_waiver_versions;
CREATE POLICY club_waiver_versions_select ON public.club_waiver_versions
  FOR SELECT
  TO authenticated
  USING (
    waiver_id IN (SELECT w.id FROM public.club_waivers w)
    OR id IN (SELECT a.waiver_version_id FROM public.waiver_acceptances a)
  );

-- ---------------------------------------------------------------------------
-- entry_draw_requests: managers of the show, or the exhibitor who made the request.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS entry_draw_requests_manager_select ON public.entry_draw_requests;
DROP POLICY IF EXISTS entry_draw_requests_own_select ON public.entry_draw_requests;
CREATE POLICY entry_draw_requests_select ON public.entry_draw_requests
  FOR SELECT
  TO authenticated
  USING (
    show_id IN (SELECT public.manageable_show_ids())
    OR exhibitor_id IN (
      SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = (SELECT auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- show_officials: the FOR ALL site-admin write policy also counted as a second
-- SELECT policy. Split it into INSERT, UPDATE and DELETE. Reads are unchanged:
-- show_officials_select already admits site admins.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS show_officials_write ON public.show_officials;
CREATE POLICY show_officials_insert ON public.show_officials
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT public.is_site_admin()));
CREATE POLICY show_officials_update ON public.show_officials
  FOR UPDATE
  TO authenticated
  USING ((SELECT public.is_site_admin()))
  WITH CHECK ((SELECT public.is_site_admin()));
CREATE POLICY show_officials_delete ON public.show_officials
  FOR DELETE
  TO authenticated
  USING ((SELECT public.is_site_admin()));

-- ---------------------------------------------------------------------------
-- dogs INSERT: dogs_insert (authenticated: owner, co-owner or site admin) and
-- dogs_insert_secretary (public: a signed-in owner, or a secretary, club admin,
-- site admin or platform admin by active role) become one authenticated policy.
-- The secretary policy's owner arm is already inside dogs_insert's, so the union
-- is: owner, co-owner, site admin, or a signed-in holder of one of those roles.
-- See the role evidence at the top for why TO public narrows to nobody.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS dogs_insert ON public.dogs;
DROP POLICY IF EXISTS dogs_insert_secretary ON public.dogs;
CREATE POLICY dogs_insert ON public.dogs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    owner_id = (SELECT public.get_my_person_id())
    OR co_owner_id = (SELECT public.get_my_person_id())
    OR (SELECT public.is_site_admin())
    OR (
      (SELECT auth.uid()) IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.user_roles ur
        JOIN public.roles r ON r.id = ur.role_id
        WHERE ur.auth_user_id = (SELECT auth.uid())
          AND ur.is_active = true
          AND (ur.expires_at IS NULL OR ur.expires_at > now())
          AND r.name = ANY (ARRAY['secretary', 'club_admin', 'site_admin', 'platform_admin'])
      )
    )
  );

-- ---------------------------------------------------------------------------
-- push_subscriptions: "Users manage own subscriptions" (public, owner only) is a
-- strict subset of push_subscriptions_user_access (authenticated, owner or
-- platform admin) for every role that can reach the table, so it is dropped.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users manage own subscriptions" ON public.push_subscriptions;
