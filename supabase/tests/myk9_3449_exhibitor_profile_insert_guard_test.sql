-- MYK9-3449: the exhibitor profile guard covers inserts, and a person has one profile.
-- Migration: 20261224174500_myk9_3449_exhibitor_profile_insert_guard.sql.
-- Fixtures roll back.

BEGIN;

CREATE FUNCTION pg_temp.act_as(p_uid uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_uid, 'role', 'authenticated', 'is_anonymous', false)::text, true);
END;
$$;

-- Runs one statement and requires the given SQLSTATE.
CREATE FUNCTION pg_temp.refused(p_label text, p_state text, p_sql text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> p_state THEN
      RAISE EXCEPTION 'FAIL MYK9-3449: % failed with % (%), expected %',
        p_label, SQLSTATE, SQLERRM, p_state;
    END IF;
    RAISE NOTICE 'PASS MYK9-3449 refused: %', p_label;
    RETURN;
  END;
  RAISE EXCEPTION 'FAIL MYK9-3449: % was accepted', p_label;
END;
$$;

GRANT EXECUTE ON FUNCTION pg_temp.refused(text, text, text) TO authenticated, service_role;

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
) VALUES
  ('00000000-0000-0000-0000-000034490101', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3449-a@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000034490102', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3449-b@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false);

-- Sign-up still creates a free profile for each account.
DO $$
BEGIN
  IF (SELECT count(*) FROM public.exhibitor_profiles
       WHERE auth_user_id IN ('00000000-0000-0000-0000-000034490101',
                              '00000000-0000-0000-0000-000034490102')
         AND subscription_tier = 'free') <> 2 THEN
    RAISE EXCEPTION 'FAIL MYK9-3449: sign-up did not create the two free profiles';
  END IF;
END;
$$;

-- Replace the sign-up rows so each account owns a known person and has no profile.
DELETE FROM public.people WHERE auth_user_id IN
  ('00000000-0000-0000-0000-000034490101', '00000000-0000-0000-0000-000034490102');
DELETE FROM public.exhibitor_profiles WHERE auth_user_id IN
  ('00000000-0000-0000-0000-000034490101', '00000000-0000-0000-0000-000034490102');
INSERT INTO public.people (id, first_name, last_name, email, auth_user_id) VALUES
  ('00000000-0000-0000-0000-000034490011', 'Account', 'A', 'myk9-3449-a@example.test',
   '00000000-0000-0000-0000-000034490101'),
  ('00000000-0000-0000-0000-000034490012', 'Account', 'B', 'myk9-3449-b@example.test',
   '00000000-0000-0000-0000-000034490102');

-- Fixture-only privileges for a clean database; they roll back.
GRANT SELECT, INSERT, UPDATE ON public.exhibitor_profiles TO service_role;

-- A client creating its own profile.
SELECT pg_temp.act_as('00000000-0000-0000-0000-000034490101');
SET LOCAL ROLE authenticated;

SELECT pg_temp.refused('insert with a paid tier', '42501', $q$
  INSERT INTO public.exhibitor_profiles (person_id, auth_user_id, subscription_tier)
  VALUES ('00000000-0000-0000-0000-000034490011', auth.uid(), 'premium') $q$);
SELECT pg_temp.refused('insert with an expiry', '42501', $q$
  INSERT INTO public.exhibitor_profiles (person_id, auth_user_id, subscription_expires_at)
  VALUES ('00000000-0000-0000-0000-000034490011', auth.uid(), now() + interval '1 year') $q$);
SELECT pg_temp.refused('insert with a Stripe customer', '42501', $q$
  INSERT INTO public.exhibitor_profiles (person_id, auth_user_id, stripe_customer_id)
  VALUES ('00000000-0000-0000-0000-000034490011', auth.uid(), 'cus_3449') $q$);
SELECT pg_temp.refused('insert for another person', '42501', $q$
  INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
  VALUES ('00000000-0000-0000-0000-000034490012', auth.uid()) $q$);

INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
VALUES ('00000000-0000-0000-0000-000034490011', auth.uid());

SELECT pg_temp.refused('re-pointing a profile at another person', '42501', $q$
  UPDATE public.exhibitor_profiles SET person_id = '00000000-0000-0000-0000-000034490012'
   WHERE auth_user_id = auth.uid() $q$);
SELECT pg_temp.refused('update to a paid tier', 'P0001', $q$
  UPDATE public.exhibitor_profiles SET subscription_tier = 'premium'
   WHERE auth_user_id = auth.uid() $q$);

-- An ordinary edit still works.
UPDATE public.exhibitor_profiles SET results_public = true WHERE auth_user_id = auth.uid();

RESET ROLE;

-- The webhook path: the service role still sets the subscription columns.
SET LOCAL ROLE service_role;
UPDATE public.exhibitor_profiles
   SET subscription_tier = 'premium', subscription_expires_at = now() + interval '30 days',
       stripe_customer_id = 'cus_3449_a'
 WHERE person_id = '00000000-0000-0000-0000-000034490011';
INSERT INTO public.exhibitor_profiles (person_id, auth_user_id, subscription_tier)
VALUES ('00000000-0000-0000-0000-000034490012', '00000000-0000-0000-0000-000034490102', 'premium');
RESET ROLE;

SELECT pg_temp.refused('a second profile for one person', '23505', $q$
  UPDATE public.exhibitor_profiles SET person_id = '00000000-0000-0000-0000-000034490011'
   WHERE auth_user_id = '00000000-0000-0000-0000-000034490102' $q$);

DO $$
BEGIN
  IF (SELECT count(*) FROM public.exhibitor_profiles
       WHERE person_id IN ('00000000-0000-0000-0000-000034490011',
                           '00000000-0000-0000-0000-000034490012')
         AND subscription_tier = 'premium') <> 2 THEN
    RAISE EXCEPTION 'FAIL MYK9-3449: the service role writes did not take';
  END IF;
  RAISE NOTICE 'PASS MYK9-3449 exhibitor profile guard';
END;
$$;

ROLLBACK;
