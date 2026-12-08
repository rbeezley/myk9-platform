-- MYK9-2398 behavioral contract: only a site admin (or a server-side caller) may set a support
-- ticket's question tag. The ticket owner can update their own ticket, so RLS alone would let them.
-- All fixtures roll back.

BEGIN;

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
) VALUES
  ('00000000-0000-0000-0000-000000239800', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'tag-admin-2398@example.test', '', now(), now(), now(),
   '{}'::jsonb, '{}'::jsonb, false, false, false),
  ('00000000-0000-0000-0000-000000239801', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'tag-owner-2398@example.test', '', now(), now(), now(),
   '{}'::jsonb, '{}'::jsonb, false, false, false);

-- Creating the auth user already creates its people row (same email), so grant the role to that.
INSERT INTO public.user_roles (user_id, role_id, is_active, auth_user_id)
SELECT p.id, r.id, true, p.auth_user_id
FROM public.people p
CROSS JOIN public.roles r
WHERE p.auth_user_id = '00000000-0000-0000-0000-000000239800'
  AND r.name = 'site_admin';

INSERT INTO public.support_tickets (id, owner_id, subject)
VALUES ('00000000-0000-0000-0000-000000239820', '00000000-0000-0000-0000-000000239801', 'Tag guard');

-- The ticket owner cannot tag their own ticket, on update or on insert, but can still update it.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000239801', true);

DO $$
DECLARE
  v_blocked boolean;
BEGIN
  UPDATE public.support_tickets SET status = 'waiting'
  WHERE id = '00000000-0000-0000-0000-000000239820';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'the owner should still be able to update their own ticket';
  END IF;

  v_blocked := false;
  BEGIN
    UPDATE public.support_tickets
    SET question_tag = 'S-01', question_tagged_at = now()
    WHERE id = '00000000-0000-0000-0000-000000239820';
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'the owner must not be able to tag their own ticket';
  END IF;

  v_blocked := false;
  BEGIN
    INSERT INTO public.support_tickets (owner_id, subject, question_tag, question_tagged_at)
    VALUES ('00000000-0000-0000-0000-000000239801', 'Pre-tagged', 'new', now());
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'the owner must not be able to insert a pre-tagged ticket';
  END IF;
END $$;

RESET ROLE;

-- A site admin can tag and clear a tag.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000239800', true);

DO $$
BEGIN
  UPDATE public.support_tickets
  SET question_tag = 'S-01', question_tagged_at = now()
  WHERE id = '00000000-0000-0000-0000-000000239820';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'a site admin should be able to tag a ticket';
  END IF;

  UPDATE public.support_tickets
  SET question_tag = NULL, question_tagged_at = NULL
  WHERE id = '00000000-0000-0000-0000-000000239820';
END $$;

RESET ROLE;

-- A tag that is not a bank-shaped id or 'new' is refused, and tag and stamp travel together.
DO $$
DECLARE
  v_refused boolean;
BEGIN
  v_refused := false;
  BEGIN
    UPDATE public.support_tickets SET question_tag = 'free text', question_tagged_at = now()
    WHERE id = '00000000-0000-0000-0000-000000239820';
  EXCEPTION WHEN check_violation THEN
    v_refused := true;
  END;
  IF NOT v_refused THEN
    RAISE EXCEPTION 'a free-text tag must be refused';
  END IF;

  v_refused := false;
  BEGIN
    UPDATE public.support_tickets SET question_tag = 'S-01'
    WHERE id = '00000000-0000-0000-0000-000000239820';
  EXCEPTION WHEN check_violation THEN
    v_refused := true;
  END;
  IF NOT v_refused THEN
    RAISE EXCEPTION 'a tag without its stamp must be refused';
  END IF;
END $$;

-- No client role can read or write the AskQ miss table.
DO $$
BEGIN
  IF has_table_privilege('anon', 'public.askq_unanswered_questions', 'SELECT')
     OR has_table_privilege('anon', 'public.askq_unanswered_questions', 'INSERT')
     OR has_table_privilege('authenticated', 'public.askq_unanswered_questions', 'SELECT')
     OR has_table_privilege('authenticated', 'public.askq_unanswered_questions', 'INSERT') THEN
    RAISE EXCEPTION 'anon and authenticated must have no access to askq_unanswered_questions';
  END IF;
END $$;

ROLLBACK;
