-- MYK9-1977 / MYK9-2570: a judge_record email_log row (what send-judge-record writes: show_id set,
-- a derived related_id that joins to nothing) appears in the show's delivery history for the show's
-- secretary, and stays out of another show's history. Fixtures roll back.

BEGIN;

INSERT INTO public.roles (name, description, is_system)
VALUES ('secretary', 'MYK9-1977 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name)
VALUES
  ('00000000-0000-0000-0000-000000197701', 'MYK9-1977 Club'),
  ('00000000-0000-0000-0000-000000197711', 'MYK9-1977 Other Club');

INSERT INTO public.people (id, first_name, last_name, email, auth_user_id)
VALUES ('00000000-0000-0000-0000-000000197721', 'MYK9-1977', 'Secretary', 'myk9-1977-secretary@example.test', NULL);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000000197731', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-1977-secretary@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES
  ('00000000-0000-0000-0000-000000197702', 'MYK9-1977 Show A', 'AKC', current_date, current_date, '00000000-0000-0000-0000-000000197701', 'published'),
  ('00000000-0000-0000-0000-000000197703', 'MYK9-1977 Show B', 'AKC', current_date, current_date, '00000000-0000-0000-0000-000000197711', 'published');

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT
  '00000000-0000-0000-0000-000000197721', role.id,
  '00000000-0000-0000-0000-000000197701', true,
  '00000000-0000-0000-0000-000000197731'
FROM public.roles AS role WHERE role.name = 'secretary';

SET LOCAL ROLE service_role;
INSERT INTO public.email_log (
  id, recipient_email, email_type, show_id, related_id, status, created_at
)
VALUES
  ('00000000-0000-0000-0000-000000197801', 'judge@example.test', 'judge_record', '00000000-0000-0000-0000-000000197702', '00000000-0000-0000-0000-000000197901', 'sent', '2026-11-28T12:00:00Z'),
  ('00000000-0000-0000-0000-000000197802', 'judge-b@example.test', 'judge_record', '00000000-0000-0000-0000-000000197703', '00000000-0000-0000-0000-000000197902', 'sent', '2026-11-28T12:00:00Z'),
  -- A type outside the allowlist stays out, so the allowlist still keeps internal mail hidden.
  ('00000000-0000-0000-0000-000000197803', 'internal@example.test', 'trial_packet', '00000000-0000-0000-0000-000000197702', '00000000-0000-0000-0000-000000197903', 'sent', '2026-11-28T12:00:00Z');
RESET ROLE;

DO $$
DECLARE
  secretary uuid := '00000000-0000-0000-0000-000000197731';
  show_a uuid := '00000000-0000-0000-0000-000000197702';
  show_b uuid := '00000000-0000-0000-0000-000000197703';
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', secretary::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', secretary, 'role', 'authenticated')::text, true);

  IF NOT EXISTS (
    SELECT 1 FROM public.get_show_email_delivery_history(show_a, 100, NULL, NULL)
    WHERE id = '00000000-0000-0000-0000-000000197801'
      AND source_kind = 'judge_record'
      AND recipient_email = 'judge@example.test'
      AND delivery_status = 'sent'
  ) THEN
    RAISE EXCEPTION 'FAIL judge_record send missing from the show delivery history';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.get_show_email_delivery_history(show_a, 100, NULL, NULL)
    WHERE id IN (
      '00000000-0000-0000-0000-000000197802',
      '00000000-0000-0000-0000-000000197803'
    )
  ) THEN
    RAISE EXCEPTION 'FAIL another show''s judge_record or a non-allowlisted type leaked';
  END IF;

  BEGIN
    PERFORM * FROM public.get_show_email_delivery_history(show_b, 50, NULL, NULL);
    RAISE EXCEPTION 'FAIL secretary read the judge_record history of a show they do not manage';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;

ROLLBACK;
