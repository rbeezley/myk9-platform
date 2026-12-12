-- MYK9-2953 behavioral contract: calendar feed tokens are a bearer credential
-- (the webcal URL IS the secret), so who can mint, rotate, revoke and read one
-- is pinned per role:
--   anon         -> cannot call issue/revoke, cannot read the table
--   exhibitor A  -> mints a 64-hex token for their own (user, show); reads only
--                   their own row; cannot write the table directly (no chosen
--                   token, no un-revoking, no repointing show_id)
--   exhibitor B  -> cannot see, revoke or rotate A's token; rotating their own
--                   leaves A's token untouched
--   unauthenticated session (no uid) -> issue/revoke raise 42501
-- A soft-deleted show cannot be subscribed to. All fixtures roll back.

BEGIN;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000000295301', 'MYK9-2953 Club');

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status)
VALUES
  ('00000000-0000-0000-0000-000000295302', 'MYK9-2953 Live Show', 'AKC', current_date, current_date + 1, '00000000-0000-0000-0000-000000295301', 'published'),
  ('00000000-0000-0000-0000-000000295303', 'MYK9-2953 Deleted Show', 'AKC', current_date, current_date + 1, '00000000-0000-0000-0000-000000295301', 'published');

UPDATE public.shows
SET deleted_at = now()
WHERE id = '00000000-0000-0000-0000-000000295303';

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000000295311', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2953-a@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000295312', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2953-b@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

-- ---------------------------------------------------------------------------
-- anon: no EXECUTE, no table access.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE anon;

DO $$
DECLARE
  v_show CONSTANT uuid := '00000000-0000-0000-0000-000000295302';
  v_denied boolean;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'anon')::text, true);

  -- Catalog check first: the functions also raise 42501 in-body when there is
  -- no uid, so a missing REVOKE would otherwise pass the checks below.
  IF has_function_privilege('anon', 'public.issue_calendar_feed_token(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.revoke_calendar_feed_token(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon holds EXECUTE on a calendar feed token function';
  END IF;

  v_denied := false;
  BEGIN
    PERFORM public.issue_calendar_feed_token(v_show);
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := SQLERRM LIKE 'permission denied%';
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'FAIL anon could call issue_calendar_feed_token';
  END IF;

  v_denied := false;
  BEGIN
    PERFORM public.revoke_calendar_feed_token(v_show);
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := SQLERRM LIKE 'permission denied%';
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'FAIL anon could call revoke_calendar_feed_token';
  END IF;

  v_denied := false;
  BEGIN
    PERFORM count(*) FROM public.calendar_feed_tokens;
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'FAIL anon could read calendar_feed_tokens';
  END IF;
END $$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- Exhibitor A mints a token; the write paths stay closed.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  a_id CONSTANT uuid := '00000000-0000-0000-0000-000000295311';
  v_show CONSTANT uuid := '00000000-0000-0000-0000-000000295302';
  v_deleted_show CONSTANT uuid := '00000000-0000-0000-0000-000000295303';
  v_token text;
  v_rotated text;
  v_rows integer;
  v_denied boolean;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', a_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', a_id, 'role', 'authenticated')::text, true);

  v_token := public.issue_calendar_feed_token(v_show);
  IF v_token IS NULL OR v_token !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'FAIL issued token is not 64 hex chars: %', v_token;
  END IF;

  SELECT count(*) INTO v_rows FROM public.calendar_feed_tokens;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'FAIL exhibitor A should read exactly their own row, saw %', v_rows;
  END IF;

  -- Rotation replaces the secret.
  v_rotated := public.issue_calendar_feed_token(v_show);
  IF v_rotated IS NULL OR v_rotated !~ '^[0-9a-f]{64}$' OR v_rotated IS NOT DISTINCT FROM v_token THEN
    RAISE EXCEPTION 'FAIL rotation returned the same token';
  END IF;
  IF (SELECT token FROM public.calendar_feed_tokens WHERE show_id = v_show) IS DISTINCT FROM v_rotated THEN
    RAISE EXCEPTION 'FAIL stored token is not the rotated secret (old URL may stay valid)';
  END IF;
  PERFORM set_config('myk9.a_token', v_rotated, true);

  -- A soft-deleted show cannot be subscribed to.
  v_denied := false;
  BEGIN
    PERFORM public.issue_calendar_feed_token(v_deleted_show);
  EXCEPTION WHEN no_data_found THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'FAIL token issued for a soft-deleted show';
  END IF;

  -- Direct writes are closed: no chosen token, no repointing, no insert.
  v_denied := false;
  BEGIN
    UPDATE public.calendar_feed_tokens SET token = repeat('a', 64);
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'FAIL authenticated user could UPDATE a feed token directly';
  END IF;

  v_denied := false;
  BEGIN
    INSERT INTO public.calendar_feed_tokens (user_id, show_id, token)
    VALUES (a_id, v_deleted_show, repeat('b', 64));
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'FAIL authenticated user could INSERT a chosen feed token';
  END IF;

  v_denied := false;
  BEGIN
    DELETE FROM public.calendar_feed_tokens;
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'FAIL authenticated user could DELETE feed tokens directly';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Exhibitor B cannot see, revoke or disturb A's token.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  b_id CONSTANT uuid := '00000000-0000-0000-0000-000000295312';
  v_show CONSTANT uuid := '00000000-0000-0000-0000-000000295302';
  v_rows integer;
  v_revoked boolean;
  v_b_first text;
  v_b_rotated text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', b_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', b_id, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_rows FROM public.calendar_feed_tokens;
  IF v_rows <> 0 THEN
    RAISE EXCEPTION 'FAIL exhibitor B can read % feed token row(s) that are not theirs', v_rows;
  END IF;

  -- Revoking "my" token for the show touches nothing: B holds none.
  v_revoked := public.revoke_calendar_feed_token(v_show);
  IF v_revoked IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'FAIL exhibitor B revoked a token they do not own';
  END IF;

  -- B's own issue and rotation leave A's token alone.
  v_b_first := public.issue_calendar_feed_token(v_show);
  v_b_rotated := public.issue_calendar_feed_token(v_show);
  IF v_b_first IS NULL OR v_b_rotated IS NULL OR v_b_first IS NOT DISTINCT FROM v_b_rotated THEN
    RAISE EXCEPTION 'FAIL exhibitor B rotation returned the same token';
  END IF;
  SELECT count(*) INTO v_rows FROM public.calendar_feed_tokens;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'FAIL exhibitor B should read exactly their own row, saw %', v_rows;
  END IF;
  IF (SELECT token FROM public.calendar_feed_tokens) IS DISTINCT FROM v_b_rotated THEN
    RAISE EXCEPTION 'FAIL exhibitor B stored token is not their rotated secret';
  END IF;
  PERFORM set_config('myk9.b_token', v_b_rotated, true);
  IF v_b_rotated IS NOT DISTINCT FROM current_setting('myk9.a_token') OR v_b_first IS NOT DISTINCT FROM current_setting('myk9.a_token') THEN
    RAISE EXCEPTION 'FAIL exhibitor B was issued exhibitor A''s token';
  END IF;
END $$;

-- Back as the owner: A's row is still live, B's is a separate row, and a
-- rotation by B did not collide with A's.
RESET ROLE;

DO $$
DECLARE
  v_a_live integer;
  v_total integer;
BEGIN
  SELECT count(*) INTO v_a_live
  FROM public.calendar_feed_tokens
  WHERE user_id = '00000000-0000-0000-0000-000000295311' AND revoked_at IS NULL;
  IF v_a_live <> 1 THEN
    RAISE EXCEPTION 'FAIL exhibitor A token was disturbed by exhibitor B (live rows: %)', v_a_live;
  END IF;

  IF (SELECT token FROM public.calendar_feed_tokens WHERE user_id = '00000000-0000-0000-0000-000000295311')
       IS DISTINCT FROM current_setting('myk9.a_token') THEN
    RAISE EXCEPTION 'FAIL exhibitor A stored token changed after exhibitor B subscribed';
  END IF;

  SELECT count(*) INTO v_total
  FROM public.calendar_feed_tokens
  WHERE show_id = '00000000-0000-0000-0000-000000295302';
  IF v_total <> 2 THEN
    RAISE EXCEPTION 'FAIL expected one token row per exhibitor, saw %', v_total;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- A revokes their own token; B's stays live.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  a_id CONSTANT uuid := '00000000-0000-0000-0000-000000295311';
  v_show CONSTANT uuid := '00000000-0000-0000-0000-000000295302';
  v_revoked boolean;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', a_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', a_id, 'role', 'authenticated')::text, true);

  v_revoked := public.revoke_calendar_feed_token(v_show);
  IF v_revoked IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'FAIL exhibitor A could not revoke their own token';
  END IF;
  IF public.revoke_calendar_feed_token(v_show) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'FAIL second revoke should report nothing was live';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- authenticated role but no uid (a malformed or stripped session): refused.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_show CONSTANT uuid := '00000000-0000-0000-0000-000000295302';
  v_denied boolean;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated')::text, true);

  v_denied := false;
  BEGIN
    PERFORM public.issue_calendar_feed_token(v_show);
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'FAIL issue_calendar_feed_token ran without a caller uid';
  END IF;

  v_denied := false;
  BEGIN
    PERFORM public.revoke_calendar_feed_token(v_show);
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'FAIL revoke_calendar_feed_token ran without a caller uid';
  END IF;
END $$;

RESET ROLE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.calendar_feed_tokens
    WHERE user_id = '00000000-0000-0000-0000-000000295311' AND revoked_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'FAIL exhibitor A revocation did not persist';
  END IF;
  -- B's row must still exist, carry the token B was issued, and stay live.
  IF NOT EXISTS (
    SELECT 1 FROM public.calendar_feed_tokens
    WHERE user_id = '00000000-0000-0000-0000-000000295312'
      AND token = current_setting('myk9.b_token')
      AND revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'FAIL exhibitor A revocation leaked onto exhibitor B';
  END IF;
END $$;

ROLLBACK;
