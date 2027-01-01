-- MYK9-3436: account-only writes require an account.
-- Migration: 20261224023700_myk9_3436_account_only_writes.sql.
--
--   A. each account-only statement succeeds for a real account (the control, then rolled
--      back) and the identical statement is refused with 42501 for a passcode session.
--      A case that fails for any other reason proves nothing, so it fails the test.
--   B. the same session still scores at its show and reports a problem there
--   C. a real account can register itself; no writer can link a person to an anonymous user
--   D. catalog: every write policy and every callable VOLATILE function is classified.
--      A new one fails here until someone decides whether a passcode session may use it.
--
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

CREATE FUNCTION pg_temp.act_as_passcode(p_uid uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_uid, 'role', 'authenticated', 'is_anonymous', true,
    'app_metadata', jsonb_build_object(
      'kind', 'ringside_passcode', 'show_id', '00000000-0000-0000-0000-000034360021',
      'ringside_role', 'admin', 'passcode_generation', '2026-10-10T00:00:00Z'))::text, true);
END;
$$;

-- Runs one statement and requires it to be refused for lack of permission.
CREATE FUNCTION pg_temp.refused(p_label text, p_sql text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS MYK9-3436 refused: %', p_label;
    RETURN;
  END;
  RAISE EXCEPTION 'FAIL MYK9-3436: % was accepted', p_label;
END;
$$;

-- The same statement for both callers: the real account must succeed (rolled back), the
-- passcode session must get 42501. Any other error propagates and fails the file.
CREATE FUNCTION pg_temp.account_only(p_label text, p_sql text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act_as('00000000-0000-0000-0000-000034360101');
  BEGIN
    EXECUTE p_sql;
    RAISE EXCEPTION USING ERRCODE = 'ZZ001';
  EXCEPTION WHEN SQLSTATE 'ZZ001' THEN NULL;
  END;
  PERFORM pg_temp.act_as_passcode('00000000-0000-0000-0000-000034360102');
  PERFORM pg_temp.refused(p_label, p_sql);
END;
$$;

GRANT EXECUTE ON FUNCTION pg_temp.act_as(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.act_as_passcode(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.refused(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.account_only(text, text) TO authenticated;

-- Users: ...101 a real account (the control), ...102 a passcode session, ...104 a new signup.
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
) VALUES
  ('00000000-0000-0000-0000-000034360101', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3436-real@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000034360102', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', NULL, '', NULL, now(), now(), '{}', '{}', false, false, true),
  ('00000000-0000-0000-0000-000034360104', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3436-new@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false);

-- Signup creates a people row; remove it so each fixture controls its own.
DELETE FROM public.people WHERE auth_user_id IN
  ('00000000-0000-0000-0000-000034360101', '00000000-0000-0000-0000-000034360104');
INSERT INTO public.people (id, first_name, last_name, email, auth_user_id) VALUES
  ('00000000-0000-0000-0000-000034360011', 'Real', 'Account', 'myk9-3436-real@example.test',
   '00000000-0000-0000-0000-000034360101');
INSERT INTO public.people (id, first_name, last_name) VALUES
  ('00000000-0000-0000-0000-000034360012', 'Dog', 'Owner');

INSERT INTO public.clubs (id, name) VALUES
  ('00000000-0000-0000-0000-000034360020', 'MYK9-3436 Club');
INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status) VALUES
  ('00000000-0000-0000-0000-000034360021', 'MYK9-3436 Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000034360020', 'published'),
  ('00000000-0000-0000-0000-000034360025', 'MYK9-3436 Other Show', 'AKC', current_date,
   current_date, '00000000-0000-0000-0000-000034360020', 'published');
INSERT INTO public.trials (id, show_id, name, date) VALUES
  ('00000000-0000-0000-0000-000034360022', '00000000-0000-0000-0000-000034360021',
   'MYK9-3436 Trial', current_date);
INSERT INTO public.classes (id, trial_id, name, status) VALUES
  ('00000000-0000-0000-0000-000034360023', '00000000-0000-0000-0000-000034360022',
   'Container Novice', 'upcoming');
INSERT INTO public.dogs (id, name, call_name, breed, owner_id) VALUES
  ('00000000-0000-0000-0000-000034360024', 'Ring Dog', 'Ring Dog', 'Beagle',
   '00000000-0000-0000-0000-000034360012');
INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
VALUES ('00000000-0000-0000-0000-000034360024', 'AKC (American Kennel Club)', 'SR34360001', true);
INSERT INTO public.entries (
  id, dog_id, class_id, show_id, trial_id, handler_id, entry_status, payment_status, entry_fee
) VALUES
  ('00000000-0000-0000-0000-000034360033', '00000000-0000-0000-0000-000034360024',
   '00000000-0000-0000-0000-000034360023', '00000000-0000-0000-0000-000034360021',
   '00000000-0000-0000-0000-000034360022', '00000000-0000-0000-0000-000034360012',
   'confirmed', 'paid', 25);
INSERT INTO public.show_passcodes (show_id, role, passcode_hash, created_at, person_id) VALUES
  ('00000000-0000-0000-0000-000034360021', 'judge', 'myk9-3436-judge',
   '2026-10-10T00:00:00Z', '00000000-0000-0000-0000-000034360012');
INSERT INTO public.show_passcodes (show_id, role, passcode_hash, created_at) VALUES
  ('00000000-0000-0000-0000-000034360021', 'admin', 'myk9-3436-admin',
   '2026-10-10T00:00:00Z'),
  ('00000000-0000-0000-0000-000034360021', 'steward', 'myk9-3436-steward',
   '2026-10-10T00:00:00Z'),
  ('00000000-0000-0000-0000-000034360021', 'exhibitor', 'myk9-3436-exhibitor',
   '2026-10-10T00:00:00Z');

CREATE TEMPORARY TABLE myk9_3436 (version integer) ON COMMIT DROP;
INSERT INTO myk9_3436 SELECT version FROM public.entries
 WHERE id = '00000000-0000-0000-0000-000034360033';
GRANT SELECT ON myk9_3436 TO authenticated;

SET LOCAL ROLE authenticated;

-- A. Account-only statements, each with its real-account control.
SELECT pg_temp.account_only('starting a message thread', $q$
  INSERT INTO public.show_message_threads (show_id, participant_id)
  VALUES ('00000000-0000-0000-0000-000034360021', auth.uid()) $q$);
SELECT pg_temp.account_only('writing the activity log', $q$
  INSERT INTO public.activity_log (action_type, description, actor_id)
  VALUES ('note', 'x', auth.uid()) $q$);
SELECT pg_temp.account_only('opening a support ticket', $q$
  SELECT public.create_support_ticket(auth.uid(), 'x', '{}'::jsonb, NULL, true, 'x') $q$);
SELECT pg_temp.account_only('issuing a calendar feed token', $q$
  SELECT public.issue_calendar_feed_token('00000000-0000-0000-0000-000034360021') $q$);
SELECT pg_temp.account_only('requesting a club', $q$
  SELECT public.request_new_club('MYK9-3436 New Club', '{"AKC":"3436"}'::jsonb) $q$);
SELECT pg_temp.account_only('setting notification preferences', $q$
  SELECT public.set_my_notification_preferences(p_push_enabled => true) $q$);
SELECT pg_temp.account_only('creating an exhibitor profile', $q$
  INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
  VALUES ('00000000-0000-0000-0000-000034360011', auth.uid()) $q$);
SELECT pg_temp.account_only('asking to join a club', $q$
  SELECT public.submit_club_membership_request('00000000-0000-0000-0000-000034360020', NULL) $q$);
SELECT pg_temp.account_only('asking for a role', $q$
  SELECT public.submit_role_request('secretary', 'club',
  '00000000-0000-0000-0000-000034360020', NULL, 'Please') $q$);
SELECT pg_temp.account_only('creating a dog', $q$
  SELECT public.create_dog_with_registrations(jsonb_build_object(
  'id', '00000000-0000-0000-0000-000034360025', 'name', 'x', 'call_name', 'x', 'breed', 'Beagle',
  'owner_id', '00000000-0000-0000-0000-000034360011'), '[]'::jsonb) $q$);
SELECT pg_temp.account_only('editing a person', $q$
  SELECT public.update_person_details(
  '00000000-0000-0000-0000-000034360011', '{"first_name":"Real"}'::jsonb, '{}'::jsonb, false) $q$);
SELECT pg_temp.account_only('editing a person by version', $q$
  SELECT public.update_person_details_versioned(
  '00000000-0000-0000-0000-000034360011', 1, '{"first_name":"Real"}'::jsonb, '{}'::jsonb) $q$);
SELECT pg_temp.account_only('following a club', $q$
  SELECT public.follow_club('00000000-0000-0000-0000-000034360020') $q$);
SELECT pg_temp.account_only('keeping a follow tick', $q$
  SELECT public.record_club_follow_intent('00000000-0000-0000-0000-000034360021', true) $q$);
SELECT pg_temp.account_only('using an AskQ question', $q$
  SELECT public.reserve_askq_query('x') $q$);
SELECT pg_temp.account_only('saving a push subscription', $q$
  SELECT public.claim_my_push_subscription('https://fcm.googleapis.com/fcm/send/x', 'k', 'a') $q$);

-- No control for these: a real account would insert the same rows as section C, or the
-- show is not taking volunteers. The refusals are explicit in the functions or triggers.
SELECT pg_temp.act_as_passcode('00000000-0000-0000-0000-000034360102');
SELECT pg_temp.refused('creating a people row', $q$
  INSERT INTO public.people (first_name, last_name, auth_user_id)
  VALUES ('No', 'Account', auth.uid()) $q$);
SELECT set_config('request.jwt.claims', jsonb_build_object(
  'sub', '00000000-0000-0000-0000-000034360102', 'role', 'authenticated',
  'is_anonymous', true)::text, true);
SELECT pg_temp.refused('paging with no show and no passcode', $q$
  SELECT public.report_show_day_problem('short_download', NULL) $q$);
SELECT pg_temp.act_as_passcode('00000000-0000-0000-0000-000034360102');
SELECT pg_temp.refused('offering to volunteer', $q$
  SELECT public.offer_to_volunteer('00000000-0000-0000-0000-000034360021') $q$);
SELECT pg_temp.refused('withdrawing a volunteer offer', $q$
  SELECT public.withdraw_volunteer_offer('00000000-0000-0000-0000-000034360021') $q$);

-- Rows that already exist cannot be changed either.
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claims', '', true);

-- No writer can give an anonymous user a people row, not even the table owner. With no
-- claims set, only refuse_anonymous_person_link stands in the way. The controls link the
-- same way for a real account, then roll back.
SAVEPOINT person_link;
INSERT INTO public.people (first_name, last_name, email, auth_user_id)
VALUES ('New', 'Account', 'myk9-3436-new@example.test', '00000000-0000-0000-0000-000034360104');
ROLLBACK TO SAVEPOINT person_link;
UPDATE public.people SET auth_user_id = '00000000-0000-0000-0000-000034360104',
       email = 'myk9-3436-new@example.test'
 WHERE id = '00000000-0000-0000-0000-000034360012';
ROLLBACK TO SAVEPOINT person_link;
SELECT pg_temp.refused('linking a person to an anonymous user on insert', $q$
  INSERT INTO public.people (first_name, last_name, auth_user_id)
  VALUES ('No', 'Account', '00000000-0000-0000-0000-000034360102') $q$);
SELECT pg_temp.refused('linking a person to an anonymous user on update', $q$
  UPDATE public.people SET auth_user_id = '00000000-0000-0000-0000-000034360102'
   WHERE id = '00000000-0000-0000-0000-000034360012' $q$);

INSERT INTO public.notification_preferences (auth_user_id)
VALUES ('00000000-0000-0000-0000-000034360102')
ON CONFLICT DO NOTHING;
INSERT INTO public.calendar_feed_tokens (user_id, show_id, token) VALUES
  ('00000000-0000-0000-0000-000034360102', '00000000-0000-0000-0000-000034360021',
   repeat('a', 64));
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as_passcode('00000000-0000-0000-0000-000034360102');
SELECT pg_temp.refused('revoking an existing calendar token', $q$
  SELECT public.revoke_calendar_feed_token('00000000-0000-0000-0000-000034360021') $q$);
SELECT pg_temp.refused('changing existing notification preferences', $q$
  SELECT public.set_my_notification_preferences(p_push_enabled => false) $q$);

-- B. The ringside flow.
SELECT pg_temp.act_as_passcode('00000000-0000-0000-0000-000034360102');
DO $$
BEGIN
  PERFORM public.ringside_update_entry(
    '00000000-0000-0000-0000-000034360033',
    jsonb_build_object('result_status', 'nq', 'is_scored', true, 'search_time_seconds', 0,
      'total_faults', 0, 'scoring_completed_at', now(), 'points_earned', 0),
    (SELECT version FROM myk9_3436));
  IF public.report_show_day_problem('score_stuck', '00000000-0000-0000-0000-000034360021')
     IS DISTINCT FROM 'reported' THEN
    RAISE EXCEPTION 'FAIL MYK9-3436: a passcode session could not report a stuck score';
  END IF;
  -- A short download that names no show still pages, under the passcode's show.
  IF public.report_show_day_problem('short_download', NULL) IS DISTINCT FROM 'reported' THEN
    RAISE EXCEPTION 'FAIL MYK9-3436: a passcode session could not report a short download';
  END IF;
END;
$$;

RESET ROLE;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.entries
                  WHERE id = '00000000-0000-0000-0000-000034360033' AND is_scored) THEN
    RAISE EXCEPTION 'FAIL MYK9-3436: the passcode score was not saved';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.operator_alerts
     WHERE page_kind = 'short_download'
       AND page_show_id = '00000000-0000-0000-0000-000034360021'
       AND dedupe_key LIKE 'short_download:00000000-0000-0000-0000-000034360021:%') THEN
    RAISE EXCEPTION 'FAIL MYK9-3436: the short download was not filed under the show';
  END IF;
  RAISE NOTICE 'PASS MYK9-3436 a passcode session still scores and reports';
END;
$$;
SET LOCAL ROLE authenticated;

-- Every passcode role against the report function, with and without a show id. A short
-- download is accepted for the passcode's own show; a stuck score needs a staff role; a
-- replaced passcode, another show and a deleted show are refused.
CREATE FUNCTION pg_temp.check_reports(p_deleted boolean) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_own CONSTANT uuid := '00000000-0000-0000-0000-000034360021';
  v_other CONSTANT uuid := '00000000-0000-0000-0000-000034360025';
  v_claims jsonb;
  v_role text;
  v_show text;
  v_label text;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['admin', 'judge', 'steward', 'exhibitor'] LOOP
    PERFORM pg_temp.act_as_passcode('00000000-0000-0000-0000-000034360102');
    v_claims := jsonb_set(current_setting('request.jwt.claims')::jsonb,
      '{app_metadata,ringside_role}', to_jsonb(v_role));
    IF v_role = 'judge' THEN
      v_claims := jsonb_set(v_claims, '{app_metadata,ringside_person_id}',
        '"00000000-0000-0000-0000-000034360012"');
    END IF;
    PERFORM set_config('request.jwt.claims', v_claims::text, true);

    FOREACH v_show IN ARRAY ARRAY[v_own::text, NULL] LOOP
      v_label := v_role || CASE WHEN v_show IS NULL THEN ', no show' ELSE ', own show' END;
      IF p_deleted THEN
        PERFORM pg_temp.refused('short download on a deleted show: ' || v_label,
          format('SELECT public.report_show_day_problem(%L, %L)', 'short_download', v_show));
      ELSIF public.report_show_day_problem('short_download', v_show::uuid)
            NOT IN ('reported', 'already_open') THEN
        RAISE EXCEPTION 'FAIL MYK9-3436: short download not accepted (%)', v_label;
      END IF;
    END LOOP;

    IF p_deleted OR v_role = 'exhibitor' THEN
      PERFORM pg_temp.refused('stuck score: ' || v_role,
        format('SELECT public.report_show_day_problem(%L, %L)', 'score_stuck', v_own));
    ELSIF public.report_show_day_problem('score_stuck', v_own)
          NOT IN ('reported', 'already_open') THEN
      RAISE EXCEPTION 'FAIL MYK9-3436: stuck score not accepted (%)', v_role;
    END IF;

    PERFORM pg_temp.refused('short download for another show: ' || v_role,
      format('SELECT public.report_show_day_problem(%L, %L)', 'short_download', v_other));

    PERFORM set_config('request.jwt.claims', jsonb_set(v_claims,
      '{app_metadata,passcode_generation}', '"2026-01-01T00:00:00Z"')::text, true);
    FOREACH v_show IN ARRAY ARRAY[v_own::text, NULL] LOOP
      PERFORM pg_temp.refused('short download with a replaced passcode: ' || v_role
          || coalesce(' ' || v_show, ', no show'),
        format('SELECT public.report_show_day_problem(%L, %L)', 'short_download', v_show));
    END LOOP;
  END LOOP;
END;
$$;
GRANT EXECUTE ON FUNCTION pg_temp.check_reports(boolean) TO authenticated;

SELECT pg_temp.check_reports(false);
SAVEPOINT deleted_show;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claims', '', true);
UPDATE public.shows SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-000034360021';
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_reports(true);
ROLLBACK TO SAVEPOINT deleted_show;

-- C. A new real account registers itself and pages a report with no show.
SELECT pg_temp.act_as('00000000-0000-0000-0000-000034360104');
DO $$
BEGIN
  INSERT INTO public.people (first_name, last_name, email, auth_user_id)
  VALUES ('New', 'Account', 'myk9-3436-new@example.test', auth.uid());
  IF public.report_show_day_problem('short_download', NULL) IS DISTINCT FROM 'reported' THEN
    RAISE EXCEPTION 'FAIL MYK9-3436: a real account could not report';
  END IF;
  RAISE NOTICE 'PASS MYK9-3436 a real account passes';
END;
$$;
RESET ROLE;

-- D1. Every write policy a signed-in session can reach is paired with a restriction, or
--     is on the short list of tables a passcode session keeps.
DO $$
DECLARE
  v_missing text;
BEGIN
  WITH writes AS (
    SELECT p.schemaname, p.tablename, c.cmd
      FROM pg_catalog.pg_policies p
     CROSS JOIN LATERAL unnest(CASE WHEN p.cmd = 'ALL'
                                    THEN ARRAY['INSERT', 'UPDATE', 'DELETE']
                                    ELSE ARRAY[p.cmd] END) AS c(cmd)
     WHERE p.schemaname IN ('public', 'storage')
       AND p.cmd <> 'SELECT'
       AND p.permissive = 'PERMISSIVE'
       AND (coalesce(p.qual, p.with_check, '') <> 'false'
         OR coalesce(p.with_check, p.qual, '') <> 'false')
       AND p.roles && ARRAY['authenticated', 'public']::name[]
  )
  SELECT string_agg(DISTINCT w.schemaname || '.' || w.tablename || ' ' || w.cmd, ', ')
    INTO v_missing
    FROM writes w
   WHERE w.tablename NOT IN (
           'show_announcement_reads', 'user_preferences', 'analytics_events', 'platform_waitlist')
     AND NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_policies r
        WHERE r.schemaname = w.schemaname
          AND r.tablename = w.tablename
          AND r.cmd = w.cmd
          AND r.permissive = 'RESTRICTIVE'
          AND r.roles && ARRAY['authenticated', 'public']::name[]
          AND coalesce(r.with_check, r.qual) LIKE '%is_real_account%'
          AND coalesce(r.qual, r.with_check) LIKE '%is_real_account%');
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL MYK9-3436: unclassified write policies (add account_only_* restrictions, see the migration): %', v_missing;
  END IF;
  RAISE NOTICE 'PASS MYK9-3436 every write policy is classified';
END;
$$;

-- D2. Every VOLATILE function a signed-in session can call is on exactly one list below,
--     and no listed name has a second signature.
DO $$
DECLARE
  -- A passcode session is meant to call these.
  v_passcode CONSTANT text[] := ARRAY[
    'clear_ringside_session_presence', 'merge_user_preferences', 'record_app_heartbeat',
    'refresh_class_scoring_state_authorized', 'report_refused_score', 'report_show_day_problem',
    'ringside_complete_stale_class', 'ringside_update_class', 'ringside_update_entry',
    'unfollow_club_by_token', 'upsert_ringside_session'
  ];
  -- Closed to a passcode session: each needs a people row or a role, which an anonymous
  -- user cannot hold, or has nothing of its own to change, or writes to a table guarded
  -- by require_account_for_write.
  -- Before adding a name, confirm one of those is true.
  v_account CONSTANT text[] := ARRAY[
    'add_club_admin_by_email', 'add_to_waitlist', 'admin_grant_entitlement',
    'admin_revoke_entitlement', 'approve_club_membership_request', 'approve_club_role_request',
    'approve_role_request', 'approve_show_payout', 'assign_armband',
    'begin_or_reconcile_premium_publish', 'cancel_own_entry_class_change',
    'clear_class_judge_sign_off', 'clear_class_results_verified', 'clear_flagged_pull',
    'clear_my_sms_consent', 'confirm_operator_page_test', 'copy_club_committee_to_show',
    'count_blocking_entries_by_dog', 'create_dog_with_registrations', 'create_or_reuse_club',
    'create_role_with_permissions', 'create_show_managed_dog', 'create_show_managed_person',
    'create_show_with_children', 'create_support_ticket', 'delete_show_managed_person',
    'deny_club_membership_request', 'deny_club_role_request', 'deny_role_request',
    'dismiss_substitute_judge_email_offer', 'fill_entry_owner_address', 'force_delete_dog',
    'get_judge_day_capacity', 'get_show_access_codes', 'get_show_email_content', 'grant_club_admin',
    'grant_club_secretary', 'grant_show_official', 'hard_delete_show', 'hold_show_payout',
    'insert_show_passcodes', 'issue_calendar_feed_token', 'mark_class_results_verified',
    'mark_classes_judge_signed_off', 'mark_enrollment_paid_online', 'mark_refused_score_handled',
    'move_show_trial_days', 'move_up_entry', 'promote_waitlist_entry', 'publish_premium_artifact',
    'queue_substitute_judge_emails', 'recompute_entry_handler_junior_flags',
    'reconcile_cart_closed_classes', 'record_club_settled_refund', 'record_enrollment_payment', 'record_entry_desk_refund',
    'record_entry_agreement', 'record_entry_form_payment',
    'record_waiver_acceptances', 'regenerate_judge_passcode', 'regenerate_show_passcodes',
    'replace_judge_qualifications', 'replace_show_committee', 'request_entry_draw',
    'request_new_club', 'request_own_entry_class_change', 'reserve_operator_support_query',
    'resolve_operator_alert', 'restore_class', 'restore_club', 'restore_dog', 'restore_entry',
    'restore_person', 'restore_show', 'restore_trial', 'retire_club_waiver',
    'reverse_club_settled_refund', 'reverse_move_up_entry', 'review_club_access_request', 'revoke_calendar_feed_token',
    'revoke_club_admin', 'revoke_club_secretary', 'revoke_show_official',
    'ringside_containment_rearm', 'run_entry_draw', 'run_system_health_check_now',
    'save_club_waiver', 'self_checkin_entry', 'send_waitlist_offer_message', 'set_class_judge',
    'set_class_tie_order', 'set_club_authorization', 'set_club_follow_enabled',
    'set_entry_refund_decision', 'set_judge_affiliation', 'set_judge_day_capacity',
    'set_my_judge_numbers', 'set_my_notification_preferences', 'set_own_premium',
    'set_show_exhibitor_note', 'set_show_official_mailing_address', 'set_show_online_entries',
    'set_show_waivers', 'soft_delete_class', 'soft_delete_club', 'soft_delete_dog',
    'soft_delete_entry', 'soft_delete_person', 'soft_delete_show', 'soft_delete_trial',
    'submit_club_membership_request', 'submit_role_request', 'submit_show_entries',
    'submit_signup_role_requests', 'undo_entry_draw', 'unfollow_club', 'unpublish_premium', 'update_entry_handler',
    'update_entry_handler_for_entry_management', 'update_own_entry_jump_height',
    'update_person_details', 'update_person_details_versioned', 'update_role_with_permissions',
    'update_show_style', 'withdraw_entry_draw_request', 'withdraw_own_entry',
    'withdraw_result_submission'
  ];
  -- Refuse an anonymous session in their own body (exercised in section A).
  v_self CONSTANT text[] := ARRAY[
    'claim_my_push_subscription', 'follow_club', 'offer_to_volunteer',
    'record_club_follow_intent', 'reserve_askq_query', 'withdraw_volunteer_offer'
  ];
  v_unknown text;
BEGIN
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname)
    INTO v_unknown
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.provolatile = 'v'
     AND p.prorettype <> 'trigger'::pg_catalog.regtype
     AND pg_catalog.has_function_privilege('authenticated', p.oid, 'execute')
     AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d
                      WHERE d.objid = p.oid AND d.deptype = 'e')
     AND (p.proname <> ALL (v_passcode || v_account || v_self)
          -- A new overload of a listed name has not been classified.
          OR (SELECT count(*) FROM pg_catalog.pg_proc o
               WHERE o.pronamespace = p.pronamespace AND o.proname = p.proname) > 1);
  IF v_unknown IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL MYK9-3436: unclassified functions: %', v_unknown;
  END IF;
  RAISE NOTICE 'PASS MYK9-3436 every callable function is classified';
END;
$$;

ROLLBACK;
