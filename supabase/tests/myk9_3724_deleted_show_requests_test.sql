-- MYK9-3724 behavioral contract: an exhibitor reads no wait list place whose class, trial or show
-- is deleted and My Shows lists no such draw request (also for an exhibitor who is staff, whose
-- draw checklist stays complete), a restore brings them back, and no offer reminder is queued for a
-- deleted entry. All fixtures roll back.

BEGIN;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000000372401', 'MYK9-3724 Club');

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES ('00000000-0000-0000-0000-000000372411', 'MYK9-3724 S', 'AKC', current_date + 10, current_date + 11,
        '00000000-0000-0000-0000-000000372401', 'published');

INSERT INTO public.trials (id, show_id, name, date)
VALUES ('00000000-0000-0000-0000-000000372421', '00000000-0000-0000-0000-000000372411', 'MYK9-3724 trial', current_date + 10);

INSERT INTO public.classes (id, trial_id, name)
VALUES ('00000000-0000-0000-0000-000000372431', '00000000-0000-0000-0000-000000372421', 'MYK9-3724 class');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES ('00000000-0000-0000-0000-000000372101', 'MYK9-3724', 'Exhibitor', 'myk9-3724@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES ('00000000-0000-0000-0000-000000372201', '00000000-0000-0000-0000-000000000000', 'authenticated',
        'authenticated', 'myk9-3724@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
VALUES ('00000000-0000-0000-0000-000000372101', '00000000-0000-0000-0000-000000372201')
ON CONFLICT (auth_user_id) DO NOTHING;

INSERT INTO public.dogs (id, name, call_name, breed, owner_id)
VALUES ('00000000-0000-0000-0000-000000372501', 'MYK9-3724', 'Dog', 'Beagle', '00000000-0000-0000-0000-000000372101');

INSERT INTO public.dog_registrations (dog_id, organization, registration_number)
VALUES ('00000000-0000-0000-0000-000000372501', 'AKC', 'MYK9-3724-1');

INSERT INTO public.entries (id, dog_id, class_id, trial_id, show_id, handler_id, entry_status, payment_status)
VALUES ('00000000-0000-0000-0000-000000372601', '00000000-0000-0000-0000-000000372501',
        '00000000-0000-0000-0000-000000372431', '00000000-0000-0000-0000-000000372421',
        '00000000-0000-0000-0000-000000372411', '00000000-0000-0000-0000-000000372101',
        'pending-payment', 'pending');

INSERT INTO public.waitlist_entries (id, class_id, exhibitor_id, dog_id, position, status, joined_via,
                                     offered_at, offer_expires_at, promoted_entry_id)
SELECT '00000000-0000-0000-0000-000000372701', '00000000-0000-0000-0000-000000372431', ep.id,
       '00000000-0000-0000-0000-000000372501', 1, 'offered', 'online',
       now() - interval '3 days', now() + interval '1 day', '00000000-0000-0000-0000-000000372601'
  FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = '00000000-0000-0000-0000-000000372201';

INSERT INTO public.entry_draw_requests (show_id, class_id, exhibitor_id, dog_id, joined_via, status)
SELECT '00000000-0000-0000-0000-000000372411', '00000000-0000-0000-0000-000000372431', ep.id,
       '00000000-0000-0000-0000-000000372501', 'online', 'requested'
  FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = '00000000-0000-0000-0000-000000372201';

-- "places/requests" the signed-in exhibitor's My Shows lists: places by row-level security, draw
-- requests less the deleted classes, as drawRequestsRead.ts does.
CREATE FUNCTION pg_temp.visible() RETURNS text
LANGUAGE sql SECURITY INVOKER AS $$
  SELECT (SELECT count(*) FROM public.waitlist_entries WHERE class_id = '00000000-0000-0000-0000-000000372431')::text
      || '/'
      || (SELECT count(*) FROM public.entry_draw_requests WHERE class_id = '00000000-0000-0000-0000-000000372431'
             AND class_id NOT IN (SELECT public.my_deleted_request_class_ids()))::text
$$;

CREATE FUNCTION pg_temp.expect(p_expected text, p_when text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE
  got text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000372201', true);
  PERFORM set_config('request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-000000372201","role":"authenticated"}', true);
  SET LOCAL ROLE authenticated;
  got := pg_temp.visible();
  RESET ROLE;
  IF got IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FAIL %: expected %, got %', p_when, p_expected, got;
  END IF;
  RAISE NOTICE 'PASS % reads %', p_when, got;
END;
$$;

SELECT pg_temp.expect('1/1', 'live show');

UPDATE public.shows SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-000000372411';
SELECT pg_temp.expect('0/0', 'deleted show');
UPDATE public.shows SET deleted_at = NULL WHERE id = '00000000-0000-0000-0000-000000372411';
SELECT pg_temp.expect('1/1', 'restored show');

UPDATE public.trials SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-000000372421';
SELECT pg_temp.expect('0/0', 'deleted trial');
UPDATE public.trials SET deleted_at = NULL WHERE id = '00000000-0000-0000-0000-000000372421';

UPDATE public.classes SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-000000372431';
SELECT pg_temp.expect('0/0', 'deleted class');
UPDATE public.classes SET deleted_at = NULL WHERE id = '00000000-0000-0000-0000-000000372431';

-- A permanent delete leaves the draw request behind with no class row at all.
INSERT INTO public.classes (id, trial_id, name)
VALUES ('00000000-0000-0000-0000-000000372432', '00000000-0000-0000-0000-000000372421', 'MYK9-3724 gone');
INSERT INTO public.entry_draw_requests (show_id, class_id, exhibitor_id, dog_id, joined_via, status)
SELECT '00000000-0000-0000-0000-000000372411', '00000000-0000-0000-0000-000000372432', ep.id,
       '00000000-0000-0000-0000-000000372501', 'online', 'requested'
  FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = '00000000-0000-0000-0000-000000372201';
DELETE FROM public.classes WHERE id = '00000000-0000-0000-0000-000000372432';

DO $$
DECLARE
  got integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.entry_draw_requests
                  WHERE class_id = '00000000-0000-0000-0000-000000372432') THEN
    RAISE EXCEPTION 'FIXTURE the draw request did not survive the permanent delete';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000372201', true);
  PERFORM set_config('request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-000000372201","role":"authenticated"}', true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO got FROM public.my_deleted_request_class_ids() AS d(class_id)
   WHERE d.class_id = '00000000-0000-0000-0000-000000372432';
  RESET ROLE;
  IF got <> 1 THEN
    RAISE EXCEPTION 'FAIL a permanently deleted class is not counted as deleted';
  END IF;
  RAISE NOTICE 'PASS a permanently deleted class counts as deleted';
END;
$$;

-- Staff who entered their own dog keep the whole checklist, and My Shows still leaves it out.
INSERT INTO public.roles (name, description, is_system)
VALUES ('site_admin', 'MYK9-3724 fixture', true) ON CONFLICT (name) DO NOTHING;
UPDATE public.people SET auth_user_id = '00000000-0000-0000-0000-000000372201'
 WHERE id = '00000000-0000-0000-0000-000000372101';
INSERT INTO public.user_roles (user_id, role_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000000372101', r.id, true, '00000000-0000-0000-0000-000000372201'
  FROM public.roles r WHERE r.name = 'site_admin';

-- A second exhibitor's request, which only the staff arm lets the first one read.
INSERT INTO public.people (id, first_name, last_name, email)
VALUES ('00000000-0000-0000-0000-000000372103', 'MYK9-3724', 'Other', 'myk9-3724-other@example.test');
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES ('00000000-0000-0000-0000-000000372203', '00000000-0000-0000-0000-000000000000', 'authenticated',
        'authenticated', 'myk9-3724-other@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
VALUES ('00000000-0000-0000-0000-000000372103', '00000000-0000-0000-0000-000000372203')
ON CONFLICT (auth_user_id) DO NOTHING;
INSERT INTO public.dogs (id, name, call_name, breed, owner_id)
VALUES ('00000000-0000-0000-0000-000000372503', 'MYK9-3724 other', 'Other', 'Beagle', '00000000-0000-0000-0000-000000372103');
INSERT INTO public.entry_draw_requests (show_id, class_id, exhibitor_id, dog_id, joined_via, status)
SELECT '00000000-0000-0000-0000-000000372411', '00000000-0000-0000-0000-000000372431', ep.id,
       '00000000-0000-0000-0000-000000372503', 'online', 'requested'
  FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = '00000000-0000-0000-0000-000000372203';

UPDATE public.classes SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-000000372431';
DO $$
DECLARE
  checklist integer;
  listed integer;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000372201', true);
  PERFORM set_config('request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-000000372201","role":"authenticated"}', true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO checklist FROM public.entry_draw_requests
   WHERE class_id = '00000000-0000-0000-0000-000000372431';
  -- My Shows reads the caller's own requests only.
  SELECT count(*) INTO listed FROM public.entry_draw_requests
   WHERE class_id = '00000000-0000-0000-0000-000000372431'
     AND exhibitor_id IN (SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = (SELECT auth.uid()))
     AND class_id NOT IN (SELECT public.my_deleted_request_class_ids());
  RESET ROLE;
  IF checklist <> 2 OR listed <> 0 THEN
    RAISE EXCEPTION 'FAIL staff on a deleted class: checklist % (their own and another), My Shows %', checklist, listed;
  END IF;
  RAISE NOTICE 'PASS staff keep the whole checklist and their own request is not in My Shows';
END;
$$;
UPDATE public.classes SET deleted_at = NULL WHERE id = '00000000-0000-0000-0000-000000372431';

-- The reminder: none for a deleted entry, one once it is back.
DO $$
DECLARE
  got integer;
BEGIN
  UPDATE public.entries SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-000000372601';
  SELECT count(*) INTO got FROM public.enqueue_due_waitlist_reminder_events(now(), 50) r
   WHERE r.waitlist_entry_id = '00000000-0000-0000-0000-000000372701';
  IF got <> 0 THEN
    RAISE EXCEPTION 'FAIL a reminder was queued for a deleted entry';
  END IF;
  UPDATE public.entries SET deleted_at = NULL WHERE id = '00000000-0000-0000-0000-000000372601';
  SELECT count(*) INTO got FROM public.enqueue_due_waitlist_reminder_events(now(), 50) r
   WHERE r.waitlist_entry_id = '00000000-0000-0000-0000-000000372701';
  IF got <> 1 THEN
    RAISE EXCEPTION 'FAIL expected one reminder for the live entry, got %', got;
  END IF;
  RAISE NOTICE 'PASS reminders skip a deleted entry';
END;
$$;

DO $$
BEGIN
  IF has_function_privilege('anon', 'public.my_deleted_request_class_ids()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon can execute my_deleted_request_class_ids()';
  END IF;
  RAISE NOTICE 'PASS anon cannot execute the helper';
END;
$$;

ROLLBACK;
