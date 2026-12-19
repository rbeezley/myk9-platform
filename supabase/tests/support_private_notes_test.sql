-- MYK9-3201: private operator notes on support tickets.
-- Migration: 20261219061900_myk9_3201_support_private_notes.sql.
--
-- Covers:
--   1. Visibility: the ticket owner never reads a note through PostgREST's role
--      (authenticated + her jwt), while she still reads replies; a site admin reads both.
--   2. Writes: the owner cannot insert a note (as herself or claiming operator), and
--      a non-operator note is refused by the CHECK even for the table owner.
--      A site admin can insert a note.
--   3. Updates: the owner's "mark read" update reaches replies but never a note, and
--      nobody can flip is_private_note after insert.
--   4. Notifications: a note enqueues no post to push-trigger-support-message; a reply
--      still does (positive control, so a trigger that never fires cannot pass).
--
-- Posts are observed in net.http_request_queue: pg_net only enqueues there and its
-- worker sends after COMMIT, so inside this rolled-back transaction nothing leaves
-- the database. The Vault secrets the trigger reads are created in-transaction when
-- absent (the CI database has none), pointing at a closed loopback port.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'edge_function_base_url') THEN
    PERFORM vault.create_secret('http://127.0.0.1:9/functions/v1', 'edge_function_base_url');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'push_webhook_secret') THEN
    PERFORM vault.create_secret('myk9-3201-test-secret', 'push_webhook_secret');
  END IF;
END;
$$;

CREATE FUNCTION pg_temp.support_posts(p_message_id uuid) RETURNS integer
LANGUAGE sql AS $$
  SELECT count(*)::integer
  FROM net.http_request_queue q
  WHERE q.url LIKE '%/push-trigger-support-message'
    AND convert_from(q.body, 'UTF8')::jsonb -> 'record' ->> 'id' = p_message_id::text
$$;

CREATE FUNCTION pg_temp.act_as(p_uid uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', p_uid::text, 'role', 'authenticated')::text, true);
END;
$$;


-- 3201101 owns the ticket; 3201102 is a site admin (the operator).
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  (
    '00000000-0000-0000-0000-000003201101',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'myk9-3201-owner@example.test', '', now(),
    now(), now(), '{}', '{}', false, false, false
  ),
  (
    '00000000-0000-0000-0000-000003201102',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'myk9-3201-operator@example.test', '', now(),
    now(), now(), '{}', '{}', false, false, false
  );

-- The auth.users insert creates each person through the sign-up trigger.
INSERT INTO public.user_roles (user_id, role_id, is_active, auth_user_id)
SELECT p.id, r.id, true, p.auth_user_id
FROM public.people p
CROSS JOIN public.roles r
WHERE p.auth_user_id = '00000000-0000-0000-0000-000003201102'
  AND r.name = 'site_admin';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE auth_user_id = '00000000-0000-0000-0000-000003201102'
  ) THEN
    RAISE EXCEPTION 'FAIL fixture: the operator has no site_admin role';
  END IF;
END;
$$;

INSERT INTO public.support_tickets (id, owner_id, subject, status)
VALUES (
  '00000000-0000-0000-0000-000003201301',
  '00000000-0000-0000-0000-000003201101',
  'MYK9-3201 ticket',
  'open'
);

-- Fixture rows: one owner message, one operator reply, one note, all unread.
INSERT INTO public.support_ticket_messages (
  id, ticket_id, sender_id, body, is_from_operator, is_private_note, created_at
)
VALUES
  (
    '00000000-0000-0000-0000-000003201401',
    '00000000-0000-0000-0000-000003201301',
    '00000000-0000-0000-0000-000003201101',
    'Where is my armband?', false, false, now() - interval '30 minutes'
  ),
  (
    '00000000-0000-0000-0000-000003201402',
    '00000000-0000-0000-0000-000003201301',
    '00000000-0000-0000-0000-000003201102',
    'Open My Entries.', true, false, now() - interval '20 minutes'
  ),
  (
    '00000000-0000-0000-0000-000003201403',
    '00000000-0000-0000-0000-000003201301',
    '00000000-0000-0000-0000-000003201102',
    'Checked her entry; filed MYK9-0000.', true, true, now() - interval '10 minutes'
  );

-- A note must be an operator row, whoever writes it.
DO $$
BEGIN
  BEGIN
    INSERT INTO public.support_ticket_messages (ticket_id, sender_id, body, is_from_operator, is_private_note)
    VALUES (
      '00000000-0000-0000-0000-000003201301',
      '00000000-0000-0000-0000-000003201101',
      'not an operator', false, true
    );
    RAISE EXCEPTION 'FAIL a non-operator note was stored';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END;
$$;

-- The trigger fired for the fixture reply and owner message but not for the note.
DO $$
BEGIN
  IF pg_temp.support_posts('00000000-0000-0000-0000-000003201402') <> 1 THEN
    RAISE EXCEPTION 'FAIL control: the fixture reply did not enqueue a support post';
  END IF;
  IF pg_temp.support_posts('00000000-0000-0000-0000-000003201403') <> 0 THEN
    RAISE EXCEPTION 'FAIL the fixture note enqueued a support post';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- The ticket owner.
-- ---------------------------------------------------------------------------
SELECT pg_temp.act_as('00000000-0000-0000-0000-000003201101');
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  visible uuid[];
  touched integer;
BEGIN
  SELECT coalesce(array_agg(m.id ORDER BY m.id), '{}')
    INTO visible
    FROM public.support_ticket_messages m
   WHERE m.ticket_id = '00000000-0000-0000-0000-000003201301';
  IF visible IS DISTINCT FROM ARRAY[
    '00000000-0000-0000-0000-000003201401',
    '00000000-0000-0000-0000-000003201402'
  ]::uuid[] THEN
    RAISE EXCEPTION 'FAIL owner sees % (expected her message and the reply, no note)', visible;
  END IF;

  IF EXISTS (SELECT 1 FROM public.support_ticket_messages WHERE is_private_note) THEN
    RAISE EXCEPTION 'FAIL owner can read a note by filtering on is_private_note';
  END IF;

  -- Her client marks every unread message from someone else read. The reply is
  -- reached; the note is not.
  UPDATE public.support_ticket_messages
     SET read_at = now()
   WHERE ticket_id = '00000000-0000-0000-0000-000003201301'
     AND sender_id <> '00000000-0000-0000-0000-000003201101'
     AND read_at IS NULL;
  GET DIAGNOSTICS touched = ROW_COUNT;
  IF touched <> 1 THEN
    RAISE EXCEPTION 'FAIL owner mark-read touched % rows (expected only the reply)', touched;
  END IF;

  UPDATE public.support_ticket_messages
     SET read_at = now()
   WHERE id = '00000000-0000-0000-0000-000003201403';
  GET DIAGNOSTICS touched = ROW_COUNT;
  IF touched <> 0 THEN
    RAISE EXCEPTION 'FAIL owner updated a note by id';
  END IF;

  -- She cannot write a note, as herself or claiming to be the operator.
  BEGIN
    INSERT INTO public.support_ticket_messages (ticket_id, sender_id, body, is_from_operator, is_private_note)
    VALUES (
      '00000000-0000-0000-0000-000003201301',
      '00000000-0000-0000-0000-000003201101',
      'owner note', true, true
    );
    RAISE EXCEPTION 'FAIL owner inserted an operator note';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM NOT LIKE 'new row violates row-level security policy%' THEN
      RAISE;
    END IF;
  END;

  -- Her ordinary reply still goes through and still notifies.
  INSERT INTO public.support_ticket_messages (id, ticket_id, sender_id, body)
  VALUES (
    '00000000-0000-0000-0000-000003201404',
    '00000000-0000-0000-0000-000003201301',
    '00000000-0000-0000-0000-000003201101',
    'Thanks, found it.'
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- The site admin.
-- ---------------------------------------------------------------------------
RESET ROLE;
SELECT pg_temp.act_as('00000000-0000-0000-0000-000003201102');
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  visible integer;
  note_read_at timestamptz;
BEGIN
  SELECT count(*) INTO visible
    FROM public.support_ticket_messages m
   WHERE m.ticket_id = '00000000-0000-0000-0000-000003201301';
  IF visible <> 4 THEN
    RAISE EXCEPTION 'FAIL site admin sees % messages (expected 4, note included)', visible;
  END IF;

  INSERT INTO public.support_ticket_messages (id, ticket_id, sender_id, body, is_from_operator, is_private_note)
  VALUES (
    '00000000-0000-0000-0000-000003201405',
    '00000000-0000-0000-0000-000003201301',
    '00000000-0000-0000-0000-000003201102',
    'Waiting on her club to confirm.', true, true
  );

  -- Nobody may turn a reply into a note or a note into a reply.
  BEGIN
    UPDATE public.support_ticket_messages
       SET is_private_note = true
     WHERE id = '00000000-0000-0000-0000-000003201402';
    RAISE EXCEPTION 'FAIL a reply was turned into a note';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Only read_at may be updated on support_ticket_messages' THEN
      RAISE;
    END IF;
  END;
  BEGIN
    UPDATE public.support_ticket_messages
       SET is_private_note = false
     WHERE id = '00000000-0000-0000-0000-000003201403';
    RAISE EXCEPTION 'FAIL a note was turned into a reply';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Only read_at may be updated on support_ticket_messages' THEN
      RAISE;
    END IF;
  END;

  -- The owner's mark-read left the note unread.
  SELECT read_at INTO note_read_at
    FROM public.support_ticket_messages
   WHERE id = '00000000-0000-0000-0000-000003201403';
  IF note_read_at IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL the owner''s mark-read reached the note';
  END IF;
END;
$$;

-- Back to the table owner: authenticated cannot read the pg_net queue.
RESET ROLE;
DO $$
BEGIN
  -- Inserts made as authenticated: the owner's reply notified, the operator's note did not.
  IF pg_temp.support_posts('00000000-0000-0000-0000-000003201404') <> 1 THEN
    RAISE EXCEPTION 'FAIL control: the owner reply did not enqueue a support post';
  END IF;
  IF pg_temp.support_posts('00000000-0000-0000-0000-000003201405') <> 0 THEN
    RAISE EXCEPTION 'FAIL a note written by the operator enqueued a support post';
  END IF;

  -- A note insert never touches the ticket's status in the database.
  IF (SELECT status FROM public.support_tickets WHERE id = '00000000-0000-0000-0000-000003201301')
     IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'FAIL a note changed the ticket status in the database';
  END IF;
END;
$$;

ROLLBACK;
