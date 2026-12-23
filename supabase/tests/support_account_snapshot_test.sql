-- MYK9-2399: read-only account snapshot on the support ticket.
-- Migration: 20261223184700_myk9_2399_support_account_snapshot.sql.
--
-- Covers:
--   1. Only a site admin can open a snapshot: an ordinary signed-in user is refused,
--      as is an unknown ticket and the operator's own ticket.
--   2. The snapshot is the ticket owner's own view: it returns the owner's entry and
--      not another exhibitor's entry in the same show.
--   3. The first look posts exactly one non-private operator reply on the ticket and
--      the second posts none; every look appends one log row.
--   4. The caller's identity is restored after the call (auth.uid() is the operator
--      again), so nothing later in the transaction runs as the owner.
--   5. The person's data is not written: the owner's entry row is unchanged.
--   6. The log is unreachable by client roles and append-only even for the owner role.
--
-- pg_net only enqueues the note's push post; nothing leaves this rolled-back
-- transaction. The Vault secrets the trigger reads point at a closed loopback port.

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'edge_function_base_url') THEN
    PERFORM vault.create_secret('http://127.0.0.1:9/functions/v1', 'edge_function_base_url');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'push_webhook_secret') THEN
    PERFORM vault.create_secret('myk9-2399-test-secret', 'push_webhook_secret');
  END IF;
END;
$$;

CREATE FUNCTION pg_temp.act_as(p_uid uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_uid::text, true);
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', p_uid::text, 'role', 'authenticated')::text, true);
END;
$$;

-- 2399101 owns the ticket; 2399102 is another exhibitor in the same show;
-- 2399103 is the operator (site admin).
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
SELECT u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       u.email, '', now(), now(), now(), '{}', '{}', false, false, false
FROM (VALUES
  ('00000000-0000-0000-0000-000002399101'::uuid, 'myk9-2399-owner@example.test'),
  ('00000000-0000-0000-0000-000002399102'::uuid, 'myk9-2399-other@example.test'),
  ('00000000-0000-0000-0000-000002399103'::uuid, 'myk9-2399-operator@example.test')
) AS u(id, email);

-- The sign-up trigger created a person for each account; name the operator.
UPDATE public.people SET first_name = 'Opal'
WHERE auth_user_id = '00000000-0000-0000-0000-000002399103';

INSERT INTO public.user_roles (user_id, role_id, is_active, auth_user_id)
SELECT p.id, r.id, true, p.auth_user_id
FROM public.people p
CROSS JOIN public.roles r
WHERE p.auth_user_id = '00000000-0000-0000-0000-000002399103'
  AND r.name = 'site_admin';

DO $$
BEGIN
  IF (SELECT count(*) FROM public.people WHERE auth_user_id IN (
        '00000000-0000-0000-0000-000002399101',
        '00000000-0000-0000-0000-000002399102',
        '00000000-0000-0000-0000-000002399103')) <> 3 THEN
    RAISE EXCEPTION 'FAIL fixture: the sign-up trigger did not create three people';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles WHERE auth_user_id = '00000000-0000-0000-0000-000002399103'
  ) THEN
    RAISE EXCEPTION 'FAIL fixture: the operator has no site_admin role';
  END IF;
END;
$$;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000002399201', 'MYK9-2399 Club');

INSERT INTO public.dogs (id, name, call_name, breed, status)
VALUES
  ('00000000-0000-0000-0000-000002399301', 'MYK9-2399 Owner Dog', 'Pepper', 'Beagle', 'active'),
  ('00000000-0000-0000-0000-000002399302', 'MYK9-2399 Other Dog', 'Juno', 'Beagle', 'active');

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status,
                          accept_check_payments, accept_cash_payments)
VALUES ('00000000-0000-0000-0000-000002399401', 'MYK9-2399 Show', 'AKC',
        current_date + 10, current_date + 10, '00000000-0000-0000-0000-000002399201',
        'published', true, true);

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES ('00000000-0000-0000-0000-000002399501', '00000000-0000-0000-0000-000002399401',
        'MYK9-2399 Trial', current_date + 10, 'AKC', 'Scent Work', 'America/Chicago');

INSERT INTO public.entries (id, dog_id, handler_id, show_id, trial_id, entry_status, payment_status)
SELECT e.id, e.dog_id, p.id, '00000000-0000-0000-0000-000002399401',
       '00000000-0000-0000-0000-000002399501', 'confirmed', 'pending'
FROM (VALUES
  ('00000000-0000-0000-0000-000002399601'::uuid, '00000000-0000-0000-0000-000002399301'::uuid,
   '00000000-0000-0000-0000-000002399101'::uuid),
  ('00000000-0000-0000-0000-000002399602'::uuid, '00000000-0000-0000-0000-000002399302'::uuid,
   '00000000-0000-0000-0000-000002399102'::uuid)
) AS e(id, dog_id, auth_id)
JOIN public.people p ON p.auth_user_id = e.auth_id;

INSERT INTO public.support_tickets (id, owner_id, subject, status)
VALUES
  ('00000000-0000-0000-0000-000002399701', '00000000-0000-0000-0000-000002399101',
   'MYK9-2399 owner ticket', 'open'),
  ('00000000-0000-0000-0000-000002399702', '00000000-0000-0000-0000-000002399103',
   'MYK9-2399 operator''s own ticket', 'open');

CREATE TEMP TABLE entry_before AS
SELECT id, updated_at, version, entry_status, payment_status
FROM public.entries
WHERE id = '00000000-0000-0000-0000-000002399601';
GRANT SELECT ON entry_before TO authenticated;

-- ---------------------------------------------------------------------------
-- 1. An ordinary signed-in user is refused.
-- ---------------------------------------------------------------------------
SELECT pg_temp.act_as('00000000-0000-0000-0000-000002399102');
SET LOCAL ROLE authenticated;

DO $$
BEGIN
  BEGIN
    PERFORM public.open_support_account_snapshot('00000000-0000-0000-0000-000002399701');
    RAISE EXCEPTION 'FAIL a non-admin opened a snapshot';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    PERFORM count(*) FROM public.support_account_views;
    RAISE EXCEPTION 'FAIL a client role can read support_account_views';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END;
$$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 2-5. The operator.
-- ---------------------------------------------------------------------------
SELECT pg_temp.act_as('00000000-0000-0000-0000-000002399103');
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  snap jsonb;
  entry_ids uuid[];
  notes integer;
BEGIN
  BEGIN
    PERFORM public.open_support_account_snapshot('00000000-0000-0000-0000-000002399799');
    RAISE EXCEPTION 'FAIL an unknown ticket opened';
  EXCEPTION WHEN no_data_found THEN
    NULL;
  END;

  BEGIN
    PERFORM public.open_support_account_snapshot('00000000-0000-0000-0000-000002399702');
    RAISE EXCEPTION 'FAIL the operator opened a snapshot of their own ticket';
  EXCEPTION WHEN invalid_parameter_value THEN
    NULL;
  END;

  snap := public.open_support_account_snapshot('00000000-0000-0000-0000-000002399701');

  IF auth.uid() IS DISTINCT FROM '00000000-0000-0000-0000-000002399103'::uuid THEN
    RAISE EXCEPTION 'FAIL identity not restored after the call: auth.uid() is %', auth.uid();
  END IF;

  SELECT coalesce(array_agg((e->>'id')::uuid), '{}') INTO entry_ids
  FROM jsonb_array_elements(snap->'entries') e;
  IF entry_ids IS DISTINCT FROM ARRAY['00000000-0000-0000-0000-000002399601']::uuid[] THEN
    RAISE EXCEPTION 'FAIL snapshot entries are % (expected only the owner''s entry)', entry_ids;
  END IF;

  IF (snap->'entries'->0->>'dog_name') IS DISTINCT FROM 'Pepper' THEN
    RAISE EXCEPTION 'FAIL snapshot dog name is %', snap->'entries'->0->>'dog_name';
  END IF;

  IF (snap->>'note_posted')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL the first look did not post a note';
  END IF;

  IF (snap->'account'->>'email') IS DISTINCT FROM 'myk9-2399-owner@example.test' THEN
    RAISE EXCEPTION 'FAIL snapshot account email is %', snap->'account'->>'email';
  END IF;

  snap := public.open_support_account_snapshot('00000000-0000-0000-0000-000002399701');
  IF (snap->>'note_posted')::boolean IS NOT FALSE THEN
    RAISE EXCEPTION 'FAIL the second look posted another note';
  END IF;

  SELECT count(*) INTO notes
  FROM public.support_ticket_messages m
  WHERE m.ticket_id = '00000000-0000-0000-0000-000002399701'
    AND m.is_from_operator
    AND NOT m.is_private_note
    AND m.sender_id = '00000000-0000-0000-0000-000002399103'
    AND m.body = 'Opal from myK9 viewed your account to help with this question. '
              || 'The view is read-only, so nothing was changed.';
  IF notes <> 1 THEN
    RAISE EXCEPTION 'FAIL expected exactly one viewed-your-account note, found %', notes;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.entries e
    JOIN entry_before b ON b.id = e.id
    WHERE (e.updated_at, e.version, e.entry_status, e.payment_status)
          IS DISTINCT FROM (b.updated_at, b.version, b.entry_status, b.payment_status)
  ) THEN
    RAISE EXCEPTION 'FAIL the snapshot changed the owner''s entry';
  END IF;
END;
$$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 6. The log: two rows, and append-only even for the table owner.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  n integer;
  with_note integer;
BEGIN
  SELECT count(*), count(note_message_id) INTO n, with_note
  FROM public.support_account_views
  WHERE ticket_id = '00000000-0000-0000-0000-000002399701'
    AND operator_id = '00000000-0000-0000-0000-000002399103'
    AND viewed_user_id = '00000000-0000-0000-0000-000002399101';
  IF n <> 2 OR with_note <> 1 THEN
    RAISE EXCEPTION 'FAIL expected 2 log rows (1 with a note), found % (% with a note)', n, with_note;
  END IF;

  BEGIN
    UPDATE public.support_account_views SET viewed_at = now()
    WHERE ticket_id = '00000000-0000-0000-0000-000002399701';
    RAISE EXCEPTION 'FAIL the log row was updated';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    DELETE FROM public.support_account_views
    WHERE ticket_id = '00000000-0000-0000-0000-000002399701';
    RAISE EXCEPTION 'FAIL the log row was deleted';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  IF has_table_privilege('authenticated', 'public.support_account_views', 'SELECT')
     OR has_table_privilege('anon', 'public.support_account_views', 'SELECT')
     OR has_table_privilege('authenticated', 'public.support_account_views', 'INSERT') THEN
    RAISE EXCEPTION 'FAIL a client role holds a privilege on support_account_views';
  END IF;

  IF has_function_privilege('anon', 'public.open_support_account_snapshot(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon can execute open_support_account_snapshot';
  END IF;
END;
$$;

ROLLBACK;
