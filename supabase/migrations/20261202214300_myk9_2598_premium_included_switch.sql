-- MYK9-2598 Phase 1 — the server learns the "Premium is included" switch. It ships OFF.
--
-- Plan: docs/plan-premium-free-at-launch.md. Owner decision 2026-11-29: exhibitor Premium
-- (title tracking, health records, training journal, pedigree, manual results, statistics)
-- is free for everyone at launch, as a switch; the subscription code is kept. This
-- migration only teaches the server the switch. A later one-row migration (Phase 2) turns
-- it on, after the shape A cutover in the plan.
--
-- What changes, and nothing else:
--
--   1. platform_settings.premium_included boolean NOT NULL DEFAULT false.
--      anon may read that one column (the signed-out pricing address follows it), the same
--      column-level way it reads the three fee columns (20260823160000). The anonymous
--      session and signed-in callers already read the row through the existing policies.
--
--   2. has_paid_or_granted_premium(person, at): today's body of
--      has_effective_premium_access, moved word for word (paid tier with a future expiry,
--      or an active grant). No client role may execute it; only the two SECURITY DEFINER
--      functions below call it. It has no caller scoping of its own for that reason.
--
--   3. has_effective_premium_access keeps its name, signature, grants and caller rule
--      (own person or site admin, otherwise false). Its answer becomes: the switch is on,
--      or has_paid_or_granted_premium. All 20 Premium row-level policies (10 tables) call
--      it, so none is rewritten.
--
--   4. reserve_askq_query reads the switch first. On: 10 questions a day for every account
--      (owner, 2026-11-29), paid and granted included. Off: today's rule, 50 for a paid or
--      granted account and 10 for everyone else, via has_paid_or_granted_premium. Copied
--      from the latest definition (20260801210000); only the limit expression changes.
--
-- With the switch off (the default, and this migration does not set it) every answer is
-- exactly today's. A missing settings row reads as off; the helpers never error, because
-- row-level policies call them.

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. The switch
-- -----------------------------------------------------------------------------
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS premium_included boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.platform_settings.premium_included IS
  'MYK9-2598: when true, every signed-in account has exhibitor Premium and nothing can be bought (stripe-checkout refuses subscription mode). The server reads it in has_effective_premium_access and reserve_askq_query; the app reads it to decide what to show. Off = paid Premium as before. Changed only by a migration or a site admin''s direct update, with the owner''s go-ahead; the cutover checklist is docs/entitlement-operations.md.';

-- anon: the one new column, column-level, as with the fees. Never table-level.
GRANT SELECT (premium_included) ON public.platform_settings TO anon;

-- The authenticated surface is unchanged; restated so this migration carries an
-- explicit decision for BOTH API roles (migrationGrantDecisionContract), as
-- 20260823160000 does. A re-GRANT of an identical set is a no-op and never narrows.
GRANT SELECT, UPDATE ON public.platform_settings TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. Today's paid-or-granted body, moved
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_paid_or_granted_premium(
  p_person_id uuid,
  p_evaluated_at timestamptz DEFAULT now()
)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT
    EXISTS (
      SELECT 1
      FROM public.exhibitor_profiles ep
      WHERE ep.person_id = p_person_id
        AND ep.subscription_tier IN ('premium', 'pro')
        AND ep.subscription_expires_at IS NOT NULL
        AND ep.subscription_expires_at > p_evaluated_at
    )
    OR EXISTS (
      SELECT 1
      FROM public.subscription_entitlement_grants g
      WHERE g.person_id = p_person_id
        AND g.revoked_at IS NULL
        AND g.superseded_at IS NULL
        AND g.starts_at <= p_evaluated_at
        AND g.ends_at > p_evaluated_at
    );
$$;

COMMENT ON FUNCTION public.has_paid_or_granted_premium(uuid, timestamptz) IS
  'MYK9-2598: paid tier with a non-null future expiry, OR an active grant — the body has_effective_premium_access had before the premium_included switch. Internal: no client role may execute it, and it is not caller-scoped; only has_effective_premium_access and reserve_askq_query call it.';

REVOKE ALL ON FUNCTION public.has_paid_or_granted_premium(uuid, timestamptz)
  FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. The authority every Premium policy calls: switch on, or paid/granted
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_effective_premium_access(
  p_person_id uuid,
  p_evaluated_at timestamptz DEFAULT now()
)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT
    (p_person_id = public.get_my_person_id() OR public.is_site_admin())
    AND (
      COALESCE(
        (SELECT ps.premium_included FROM public.platform_settings ps WHERE ps.id = true),
        false
      )
      OR public.has_paid_or_granted_premium(p_person_id, p_evaluated_at)
    );
$$;

COMMENT ON FUNCTION public.has_effective_premium_access(uuid, timestamptz) IS
  'Server authority for account-Premium: platform_settings.premium_included is on (MYK9-2598), OR has_paid_or_granted_premium (paid tier with non-null future expiry, or an active grant). Caller-scoped: own person or site admin only, else false. Used by Premium record RLS so UI and write authorization cannot diverge. Analytics trial is intentionally excluded.';

-- Restated, unchanged (20260724120000): CREATE OR REPLACE keeps the ACL, and this
-- makes the decision explicit for both API roles.
REVOKE ALL ON FUNCTION public.has_effective_premium_access(uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_effective_premium_access(uuid, timestamptz) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. AskQ: 10 for everyone while included; today's split while not
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reserve_askq_query(p_query text)
RETURNS TABLE (
  allowed boolean,
  log_id uuid,
  remaining integer,
  daily_limit integer,
  resets_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
  v_now timestamptz;
  v_day_start timestamptz;
  v_resets_at timestamptz;
  v_person_id uuid;
  v_daily_limit integer;
  v_used integer;
  v_log_id uuid;
  v_premium_included boolean;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'authentication required'
      USING ERRCODE = '42501';
  END IF;

  IF COALESCE((auth.jwt() ->> 'is_anonymous')::boolean, false) THEN
    RAISE EXCEPTION 'real account required'
      USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended('askq:' || v_user_id::text, 0)
  );

  -- AFTER the lock. A request can wait here, and if it waited across UTC
  -- midnight a timestamp captured earlier would bill it to yesterday's budget
  -- and report yesterday's reset. One clock read serves the entitlement
  -- evaluation, the day window, and the row's created_at, so all three agree.
  v_now := clock_timestamp();

  SELECT p.id
    INTO v_person_id
  FROM public.people p
  WHERE p.auth_user_id = v_user_id
  LIMIT 1;

  -- MYK9-2598: while Premium is included for everyone, every account gets the
  -- standard 10 (owner, 2026-11-29) — a paid or granted account too. Off, the
  -- higher limit still follows a paid tier or an active grant. A missing
  -- settings row reads as off.
  SELECT ps.premium_included
    INTO v_premium_included
  FROM public.platform_settings ps
  WHERE ps.id = true;

  -- An account with no people row is not premium; it still gets the free quota
  -- rather than an error, matching the previous COALESCE fall-through.
  v_daily_limit := CASE
    WHEN COALESCE(v_premium_included, false) THEN 10
    WHEN v_person_id IS NOT NULL
     AND public.has_paid_or_granted_premium(v_person_id, v_now)
    THEN 50
    ELSE 10
  END;

  v_day_start := (v_now AT TIME ZONE 'UTC')::date AT TIME ZONE 'UTC';
  v_resets_at := v_day_start + interval '1 day';

  SELECT count(*)::integer
    INTO v_used
  FROM public.chatbot_query_log
  WHERE user_id = v_user_id
    AND created_at >= v_day_start
    AND created_at < v_resets_at;

  IF v_used >= v_daily_limit THEN
    RETURN QUERY SELECT false, NULL::uuid, 0, v_daily_limit, v_resets_at;
    RETURN;
  END IF;

  INSERT INTO public.chatbot_query_log (
    query,
    tools_used,
    user_id,
    app_source,
    response_time_ms,
    created_at
  )
  VALUES (
    left(coalesce(p_query, ''), 2000),
    ARRAY[]::text[],
    v_user_id,
    'myk9show',
    0,
    v_now
  )
  RETURNING id INTO v_log_id;

  RETURN QUERY SELECT
    true,
    v_log_id,
    v_daily_limit - v_used - 1,
    v_daily_limit,
    v_resets_at;
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_askq_query(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_askq_query(text) TO authenticated;

COMMENT ON FUNCTION public.reserve_askq_query(text) IS
  'MYK9-148: atomically reserves one real-account AskQ quota slot per UTC day; anonymous identities are denied. MYK9-2598: while platform_settings.premium_included is on, every account gets 10; off, a paid tier with a future expiry or an active founding/complimentary grant (has_paid_or_granted_premium) gets 50 and everyone else 10.';

-- ---------------------------------------------------------------------------
-- Dog ownership on the six owner_id tables (Codex review, PR #4737).
-- Their INSERT/UPDATE policies checked only auth.uid() = owner_id, so a
-- Premium account could attach a record to someone else's dog. Paid Premium
-- kept that to a few accounts; the switch would open it to every account.
-- Writes now also require the caller to own or co-own the row's dog, the
-- predicate the health tables (vaccinations) already use. Policy names, roles,
-- the UPDATE USING clause and the Premium check are unchanged. The six tables
-- held no rows when this was written, so no existing row is stranded.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
  v_check text := '((SELECT auth.uid()) = owner_id)'
    || ' AND dog_id IN (SELECT d.id FROM public.dogs d'
    || ' WHERE d.owner_id = (SELECT public.get_my_person_id())'
    || ' OR d.co_owner_id = (SELECT public.get_my_person_id()))'
    || ' AND (SELECT public.has_effective_premium_access(public.get_my_person_id()))';
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('ofa_screenings',           'Users can create own OFA screenings',     'Users can update own OFA screenings'),
    ('genetic_screenings',       'Users can create own genetic screenings', 'Users can update own genetic screenings'),
    ('training_journal_entries', 'Users can create own training entries',   'Users can update own training entries'),
    ('training_milestones',      'Users can create own milestones',         'Users can update own milestones'),
    ('pedigree_ancestors',       'Users can create own pedigree ancestors', 'Users can update own pedigree ancestors'),
    ('manual_results',           'Users can create own manual results',     'Users can update own manual results')
  ) AS t(tbl, ins_policy, upd_policy)
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.ins_policy, r.tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT WITH CHECK (%s)',
      r.ins_policy, r.tbl, v_check);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.upd_policy, r.tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE USING ((SELECT auth.uid()) = owner_id) WITH CHECK (%s)',
      r.upd_policy, r.tbl, v_check);
  END LOOP;
END
$$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Verify against the APPLIED database, never the text above:
--
--   select premium_included from public.platform_settings;                        -- false
--   select a.attname, a.attacl::text from pg_attribute a
--    where a.attrelid = 'public.platform_settings'::regclass and a.attacl is not null;
--     -- anon=r on the three fee columns and premium_included, nothing else
--   select proname, proacl::text from pg_proc
--    where proname in ('has_paid_or_granted_premium', 'has_effective_premium_access');
--     -- has_paid_or_granted_premium: owner only; has_effective_premium_access: authenticated
--   select count(*) from pg_policies
--    where qual ilike '%has_effective_premium_access%' or with_check ilike '%has_effective_premium_access%';
--     -- 20
