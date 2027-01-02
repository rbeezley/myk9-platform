-- MYK9-3915: training_journal_entries.details holds one small JSON object, and
-- stays private to the entry's owner. All fixtures roll back.

BEGIN;

INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  ('00000000-0000-0000-0000-000000391511', 'Olive', 'Owner', 'myk9-3915-olive@example.test'),
  ('00000000-0000-0000-0000-000000391512', 'Sam', 'Stranger', 'myk9-3915-sam@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000000391501', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3915-olive@example.test', '', now(),
   now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000391502', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3915-sam@example.test', '', now(),
   now(), now(), '{}', '{}', false, false, false);

INSERT INTO public.dogs (id, name, call_name, breed, owner_id)
VALUES ('00000000-0000-0000-0000-000000391521', 'Details Test Dog', 'Dee', 'Beagle',
        '00000000-0000-0000-0000-000000391511');

INSERT INTO public.training_journal_entries (id, dog_id, owner_id, title, details)
VALUES ('00000000-0000-0000-0000-000000391531', '00000000-0000-0000-0000-000000391521',
        '00000000-0000-0000-0000-000000391501', 'Garage hides', '{"hides": 0, "blind": true}');

DO $$
BEGIN
  BEGIN
    UPDATE public.training_journal_entries SET details = '[1]'
    WHERE id = '00000000-0000-0000-0000-000000391531';
    RAISE EXCEPTION 'details accepted an array';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  BEGIN
    UPDATE public.training_journal_entries
    SET details = jsonb_build_object('odor', repeat(md5(random()::text), 400))
    WHERE id = '00000000-0000-0000-0000-000000391531';
    RAISE EXCEPTION 'details accepted an oversized object';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000391502","role":"authenticated"}', true);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.training_journal_entries
             WHERE id = '00000000-0000-0000-0000-000000391531') THEN
    RAISE EXCEPTION 'another user can read the entry details';
  END IF;
END $$;

SELECT set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000391501","role":"authenticated"}', true);

DO $$
BEGIN
  IF (SELECT details ->> 'blind' FROM public.training_journal_entries
      WHERE id = '00000000-0000-0000-0000-000000391531') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'the owner cannot read the entry details';
  END IF;
END $$;

ROLLBACK;
