-- MYK9-3435 catalog: every function and policy that asks "is the caller staff ANYWHERE?" is
-- listed here. Those helpers count approved clubs only, so a listed caller follows the rule.
-- A new one fails this test: decide whether it may rest on "staff of any approved club" (or,
-- for the direct user_roles readers, on any club at all), then add it.

BEGIN;

DO $$
DECLARE
  unexpected text;
  helpers constant text :=
    '(is_trial_secretary|is_club_admin|is_show_manager|is_any_secretary|is_show_secretary)\s*\(\s*(NULL::uuid)?\s*\)'
    || '|has_role\s*\(\s*''(secretary|trial_secretary|club_admin)''(::text)?\s*(,\s*NULL(::uuid)?)?\s*\)'
    || '|holds_staff_role\s*\(\s*\)';
BEGIN
  WITH found AS (
    SELECT n.nspname || '.' || p.proname AS caller
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('public', 'private')
      AND (
        p.prosrc ~ helpers
        -- Reads role names straight from user_roles without tying them to a club.
        OR (p.prosrc ~ 'user_roles' AND p.prosrc ~ '''(secretary|trial_secretary|club_admin)'''
            AND p.prosrc !~ 'club_id')
      )
    UNION
    SELECT pol.schemaname || '.' || pol.tablename || ' ' || pol.policyname
    FROM pg_policies pol
    WHERE coalesce(pol.qual, '') || ' ' || coalesce(pol.with_check, '') ~ helpers
       OR (coalesce(pol.qual, '') || ' ' || coalesce(pol.with_check, '') ~ 'user_roles'
           AND coalesce(pol.qual, '') || ' ' || coalesce(pol.with_check, '') ~ '''(secretary|trial_secretary|club_admin)'''
           AND coalesce(pol.qual, '') || ' ' || coalesce(pol.with_check, '') !~ 'club_id')
  )
  SELECT string_agg(caller, E'\n' ORDER BY caller) INTO unexpected
  FROM found
  WHERE caller <> ALL (ARRAY[
    -- The helpers built from other helpers.
    'public.is_show_manager', 'public.is_show_secretary', 'public.holds_staff_role',
    -- Staff of any approved club.
    'public.create_dog_with_registrations', 'public.create_or_reuse_club',
    'public.get_visible_person_ids_by_role', 'public.get_visible_person_roles',
    'public.replace_judge_qualifications', 'public.may_write_for_person',
    'public.achievements achievements_select', 'public.clubs clubs_insert',
    'public.dog_registrations dog_registrations_insert',
    'public.judge_availability judge_availability_select',
    'public.judge_certifications judge_certifications_select',
    'public.judge_qualifications judge_qualifications_insert',
    'public.judge_qualifications judge_qualifications_update',
    -- Any club, approved or not: only rows the caller typed in herself (or refusals).
    'public.dog_edit_allowed', 'public.person_edit_allowed', 'public.dogs dogs_select',
    'public.people people_insert', 'public.people people_select',
    'private.dogs_guard_owner_change',
    -- Names the role only in a comment.
    'public.restrict_payment_status_update'
  ]);

  IF unexpected IS NOT NULL THEN
    RAISE EXCEPTION E'FAIL unlisted no-club staff test callers:\n%', unexpected;
  END IF;
END;
$$;

ROLLBACK;
