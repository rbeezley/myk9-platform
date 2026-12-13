-- MYK9-1959: a club's first live payout waits for a site admin's release, even
-- with the payout brake off. claim_show_payout_for_send records it as
-- awaiting_approval; once the club has a completed live payout, later payouts
-- follow the brake. A test-mode payout never counts as paid, and a test-mode
-- destination is never held by this rule. No club skips it (owner, 2026-12-13).
-- Migration: 20261213044700_myk9_1959_first_payout_waits_for_release.sql.

BEGIN;

-- Club A: live account, never paid. Club B: test-mode account only.
-- Club C: live account plus a completed TEST-mode payout. Club D: live account
-- with a completed live payout of $0 / no transfer, which is not a payout.
INSERT INTO public.clubs (id, name)
VALUES
  ('00000000-0000-0000-0000-000001959001', 'MYK9-1959 club A'),
  ('00000000-0000-0000-0000-000001959002', 'MYK9-1959 club B'),
  ('00000000-0000-0000-0000-000001959003', 'MYK9-1959 club C'),
  ('00000000-0000-0000-0000-000001959004', 'MYK9-1959 club D');

INSERT INTO public.people (id, first_name, last_name, email, auth_user_id)
VALUES ('00000000-0000-0000-0000-000001959009', 'MYK9', 'Admin', 'myk9-1959-admin@example.test', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000001959109', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-1959-admin@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false);

UPDATE public.people SET auth_user_id = '00000000-0000-0000-0000-000001959109'
WHERE id = '00000000-0000-0000-0000-000001959009';

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000001959009'::uuid, roles.id, NULL::uuid, true,
       '00000000-0000-0000-0000-000001959109'::uuid
FROM public.roles WHERE roles.name = 'site_admin';

-- Shows 1959020..1959024 (club A), 1959030 (B), 1959040..1959041 (C), 1959050..1959051 (D).
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
SELECT ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       'MYK9-1959 fixture ' || n, 'AKC', DATE '2026-09-01', DATE '2026-09-02',
       CASE
         WHEN n < 1959030 THEN '00000000-0000-0000-0000-000001959001'
         WHEN n < 1959040 THEN '00000000-0000-0000-0000-000001959002'
         WHEN n < 1959050 THEN '00000000-0000-0000-0000-000001959003'
         ELSE '00000000-0000-0000-0000-000001959004'
       END::uuid,
       'draft'
FROM unnest(ARRAY[1959020, 1959021, 1959022, 1959023, 1959024, 1959030,
                  1959040, 1959041, 1959050, 1959051]) AS n;

INSERT INTO public.club_stripe_accounts (id, club_id, stripe_account_id, onboarding_complete, payouts_enabled, livemode)
VALUES
  ('00000000-0000-0000-0000-000001959101', '00000000-0000-0000-0000-000001959001', 'acct_1959_a_live', true, true, true),
  ('00000000-0000-0000-0000-000001959102', '00000000-0000-0000-0000-000001959002', 'acct_1959_b_test', true, true, false),
  ('00000000-0000-0000-0000-000001959103', '00000000-0000-0000-0000-000001959003', 'acct_1959_c_live', true, true, true),
  ('00000000-0000-0000-0000-000001959113', '00000000-0000-0000-0000-000001959003', 'acct_1959_c_test', true, true, false),
  ('00000000-0000-0000-0000-000001959104', '00000000-0000-0000-0000-000001959004', 'acct_1959_d_live', true, true, true);

-- Club C was paid in TEST mode; club D has a live row closed at $0 with no transfer.
INSERT INTO public.show_payouts (show_id, club_stripe_account_id, amount_cents, status, stripe_transfer_id)
VALUES
  ('00000000-0000-0000-0000-000001959040', '00000000-0000-0000-0000-000001959113', 9000, 'completed', 'tr_1959_c_test'),
  ('00000000-0000-0000-0000-000001959050', '00000000-0000-0000-0000-000001959104', 0, 'completed', NULL);

CREATE FUNCTION pg_temp.as_user(p_auth_user_id uuid)
RETURNS void
LANGUAGE plpgsql
AS $function$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_auth_user_id::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object(
      'sub', p_auth_user_id, 'role', 'authenticated',
      'amr', jsonb_build_array(jsonb_build_object(
        'method', 'password',
        'timestamp', extract(epoch FROM now())::bigint - 10))
    )::text, true);
END;
$function$;

-- The brake is written as the site admin (the settings guard refuses anyone
-- else), then the session goes back to the payout run's own (no JWT).
CREATE FUNCTION pg_temp.set_brake(p_on boolean)
RETURNS void
LANGUAGE plpgsql
AS $function$
BEGIN
  PERFORM pg_temp.as_user('00000000-0000-0000-0000-000001959109');
  SET LOCAL ROLE authenticated;
  UPDATE public.platform_settings SET payouts_require_approval = p_on WHERE id;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  IF (SELECT ps.payouts_require_approval FROM public.platform_settings ps WHERE ps.id) IS DISTINCT FROM p_on THEN
    RAISE EXCEPTION 'FAIL MYK9-1959 setup: the brake did not switch to %', p_on;
  END IF;
END;
$function$;

CREATE FUNCTION pg_temp.claim(p_show_suffix integer, p_account uuid, p_destination text, p_amount integer)
RETURNS jsonb
LANGUAGE sql
AS $function$
  SELECT public.claim_show_payout_for_send(
    ('00000000-0000-0000-0000-' || lpad(p_show_suffix::text, 12, '0'))::uuid,
    p_account, p_destination, p_amount
  );
$function$;

CREATE FUNCTION pg_temp.live(p_show_suffix integer)
RETURNS public.show_payouts
LANGUAGE sql
AS $function$
  SELECT sp.* FROM public.show_payouts sp
   WHERE sp.show_id = ('00000000-0000-0000-0000-' || lpad(p_show_suffix::text, 12, '0'))::uuid
     AND sp.status <> 'failed';
$function$;

CREATE FUNCTION pg_temp.expect(p_claim jsonb, p_show_suffix integer, p_outcome text, p_status text, p_case text)
RETURNS void
LANGUAGE plpgsql
AS $function$
DECLARE
  v_row public.show_payouts;
BEGIN
  v_row := pg_temp.live(p_show_suffix);
  IF p_claim ->> 'outcome' IS DISTINCT FROM p_outcome OR v_row.status IS DISTINCT FROM p_status THEN
    RAISE EXCEPTION 'FAIL MYK9-1959 %: expected %/%, got % / %',
      p_case, p_outcome, p_status, p_claim, v_row.status;
  END IF;
  RAISE NOTICE 'PASS MYK9-1959 %', p_case;
END;
$function$;

DO $$
DECLARE
  v_claim jsonb;
  v_first_id uuid;
BEGIN
  -- The brake OFF for the whole test: this rule must hold on its own.
  PERFORM pg_temp.set_brake(false);

  -- 1. Club A's first payout (no row yet) waits, though the brake is off.
  v_claim := pg_temp.claim(1959020, '00000000-0000-0000-0000-000001959101', 'acct_1959_a_live', 10000);
  PERFORM pg_temp.expect(v_claim, 1959020, 'awaiting_approval', 'awaiting_approval', 'first payout, new row');

  -- 2. A pending row (club had not onboarded yet) for a never-paid club waits too.
  INSERT INTO public.show_payouts (show_id, club_stripe_account_id, amount_cents, status)
  VALUES ('00000000-0000-0000-0000-000001959021', '00000000-0000-0000-0000-000001959101', 5000, 'pending');
  v_claim := pg_temp.claim(1959021, '00000000-0000-0000-0000-000001959101', 'acct_1959_a_live', 5000);
  PERFORM pg_temp.expect(v_claim, 1959021, 'awaiting_approval', 'awaiting_approval', 'first payout, pending row');

  -- 3. Running again changes nothing: a waiting first payout never sends by itself.
  v_claim := pg_temp.claim(1959020, '00000000-0000-0000-0000-000001959101', 'acct_1959_a_live', 10000);
  PERFORM pg_temp.expect(v_claim, 1959020, 'awaiting_approval', 'awaiting_approval', 'first payout stays waiting');

  -- 4. The site admin approves it; the next run claims it within the approval.
  v_first_id := (pg_temp.live(1959020)).id;
  PERFORM pg_temp.as_user('00000000-0000-0000-0000-000001959109');
  SET LOCAL ROLE authenticated;
  PERFORM public.approve_show_payout(v_first_id, 10000, 'acct_1959_a_live');
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', '', true);
  v_claim := pg_temp.claim(1959020, '00000000-0000-0000-0000-000001959101', 'acct_1959_a_live', 10000);
  PERFORM pg_temp.expect(v_claim, 1959020, 'claimed', 'processing', 'approved first payout is claimed');

  -- 5. Still in flight, not completed: another payout of the club is still a first one.
  v_claim := pg_temp.claim(1959022, '00000000-0000-0000-0000-000001959101', 'acct_1959_a_live', 7000);
  PERFORM pg_temp.expect(v_claim, 1959022, 'awaiting_approval', 'awaiting_approval', 'first payout still in flight');

  -- 6. The first payout completes. The club's second payout follows the brake (off): it sends.
  UPDATE public.show_payouts sp
     SET status = 'completed', stripe_transfer_id = 'tr_1959_a_first'
   WHERE sp.id = v_first_id;
  v_claim := pg_temp.claim(1959023, '00000000-0000-0000-0000-000001959101', 'acct_1959_a_live', 8000);
  PERFORM pg_temp.expect(v_claim, 1959023, 'claimed', 'processing', 'second payout follows the brake');

  -- 7. A payout recorded as waiting before the club was first paid stays waiting:
  --    an awaiting_approval row never sends without approval.
  v_claim := pg_temp.claim(1959022, '00000000-0000-0000-0000-000001959101', 'acct_1959_a_live', 7000);
  PERFORM pg_temp.expect(v_claim, 1959022, 'awaiting_approval', 'awaiting_approval', 'earlier waiting payout keeps waiting');

  -- 8. With the brake ON, a paid club's payout waits as before (the brake still rules).
  PERFORM pg_temp.set_brake(true);
  v_claim := pg_temp.claim(1959024, '00000000-0000-0000-0000-000001959101', 'acct_1959_a_live', 6000);
  PERFORM pg_temp.expect(v_claim, 1959024, 'awaiting_approval', 'awaiting_approval', 'brake on still holds a paid club');
  PERFORM pg_temp.set_brake(false);

  -- 9. A test-mode destination is never held by this rule.
  v_claim := pg_temp.claim(1959030, '00000000-0000-0000-0000-000001959102', 'acct_1959_b_test', 4000);
  PERFORM pg_temp.expect(v_claim, 1959030, 'claimed', 'processing', 'test-mode payout follows the brake');

  -- 10. A test-mode payout does not count as paid: club C's first LIVE payout waits.
  v_claim := pg_temp.claim(1959041, '00000000-0000-0000-0000-000001959103', 'acct_1959_c_live', 3000);
  PERFORM pg_temp.expect(v_claim, 1959041, 'awaiting_approval', 'awaiting_approval', 'test-mode payout does not count');

  -- 11. A live row closed at $0 with no transfer is not a payout: club D still waits.
  v_claim := pg_temp.claim(1959051, '00000000-0000-0000-0000-000001959104', 'acct_1959_d_live', 2000);
  PERFORM pg_temp.expect(v_claim, 1959051, 'awaiting_approval', 'awaiting_approval', 'a $0 row does not count');

  -- 12. Grants unchanged: the payout run only.
  IF pg_catalog.has_function_privilege('authenticated',
       'public.claim_show_payout_for_send(uuid, uuid, text, integer)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon',
       'public.claim_show_payout_for_send(uuid, uuid, text, integer)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('service_role',
       'public.claim_show_payout_for_send(uuid, uuid, text, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL MYK9-1959: claim_show_payout_for_send is not service_role only';
  END IF;
  RAISE NOTICE 'PASS MYK9-1959 grants';
END;
$$;

ROLLBACK;
