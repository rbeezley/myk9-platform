-- MYK9-3584: a club can be added with no AKC / UKC / ASCA number. Owner decision
-- 2026-12-25: a new secretary was stuck on the AKC number, which no premium, AKC
-- report or results file uses.
--
-- request_new_club() is copied from 20261115184700_myk9_2046_request_new_club.sql,
-- its latest definition, with two changes: the "Enter at least one club number"
-- refusal is gone, and the numbers are written after the request is settled so an
-- older request's numbers reach the club too. normalize_club_numbers() still validates what is given. The
-- search_path keeps the pg_temp pin that 20261123221500 (MYK9-2341) added by ALTER.
--
-- NOT PUSHED by the authoring agent.

BEGIN;

CREATE OR REPLACE FUNCTION public.request_new_club(
  p_club_name text,
  p_club_numbers jsonb,
  p_request_note text DEFAULT NULL,
  p_club_website text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_person_id uuid;
  v_name text;
  v_website text;
  v_note text;
  v_numbers jsonb;
  v_pending_count int;
  v_existing public.club_access_requests%rowtype;
  v_club_id uuid;
  v_request_id uuid;
  v_secretary_role_id uuid;
  v_secretary_assignment_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to add your club' USING ERRCODE = '42501';
  END IF;

  v_name := nullif(regexp_replace(btrim(coalesce(p_club_name, '')), '\s+', ' ', 'g'), '');
  v_website := nullif(btrim(coalesce(p_club_website, '')), '');
  v_note := nullif(btrim(coalesce(p_request_note, '')), '');

  IF v_name IS NULL OR length(v_name) < 2 THEN
    RAISE EXCEPTION 'Club name must be at least 2 characters' USING ERRCODE = '22023';
  END IF;
  IF length(v_name) > 200 THEN
    RAISE EXCEPTION 'Club name is too long' USING ERRCODE = '22023';
  END IF;

  v_numbers := public.normalize_club_numbers(p_club_numbers);

  SELECT id INTO v_person_id
  FROM public.people
  WHERE auth_user_id = v_uid AND deleted_at IS NULL;

  IF v_person_id IS NULL THEN
    RAISE EXCEPTION 'No person profile found for this user' USING ERRCODE = '42501';
  END IF;

  -- Serialize this caller and this name, so two submissions cannot both pass
  -- the name check below.
  PERFORM pg_advisory_xact_lock(hashtext('request_new_club:user:' || v_uid::text));
  PERFORM pg_advisory_xact_lock(hashtext('request_new_club:name:' || public.normalize_club_name(v_name)));

  -- A second tap on the same form returns the club she already asked for.
  SELECT * INTO v_existing
  FROM public.club_access_requests r
  WHERE r.requester_auth_user_id = v_uid
    AND r.status = 'pending'
    AND r.created_club_id IS NOT NULL
    AND public.normalize_club_name(r.requested_club_name) = public.normalize_club_name(v_name)
    AND EXISTS (
      SELECT 1 FROM public.clubs c
      WHERE c.id = r.created_club_id AND c.deleted_at IS NULL
    )
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'club_id', v_existing.created_club_id,
      'request_id', v_existing.id,
      'already_requested', true
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.clubs c
    WHERE c.deleted_at IS NULL
      AND public.normalize_club_name(c.name) = public.normalize_club_name(v_name)
  ) THEN
    RAISE EXCEPTION 'club_name_taken'
      USING ERRCODE = '23505',
            HINT = 'A club with this name is already on myK9Show. Ask its admin to add you, or email us.';
  END IF;

  SELECT count(*) INTO v_pending_count
  FROM public.club_access_requests
  WHERE requester_auth_user_id = v_uid AND status = 'pending';

  IF v_pending_count >= 3 THEN
    RAISE EXCEPTION 'Too many pending club requests (max 3). Wait for review before submitting more.'
      USING ERRCODE = '53400';
  END IF;

  -- Unauthorized (authorized_at NULL) is the column default. The AFTER INSERT
  -- triggers grant the creator club_admin and tell the site admins; a site admin
  -- caller gets an authorized club (MYK9-1310), which is the owner's own call.
  BEGIN
    INSERT INTO public.clubs (name, website)
    VALUES (v_name, v_website)
    RETURNING id INTO v_club_id;
  EXCEPTION WHEN unique_violation THEN
    -- clubs_live_normalized_name_unique: a name another request took a moment ago.
    RAISE EXCEPTION 'club_name_taken'
      USING ERRCODE = '23505',
            HINT = 'A club with this name is already on myK9Show. Ask its admin to add you, or email us.';
  END;

  IF NOT public.is_club_admin(v_club_id) THEN
    RAISE EXCEPTION 'Could not make you the club admin' USING ERRCODE = 'XX000';
  END IF;

  INSERT INTO public.club_members (club_id, person_id, membership_status)
  VALUES (v_club_id, v_person_id, 'active')
  ON CONFLICT (club_id, person_id) DO UPDATE SET membership_status = 'active';

  -- Not grant_club_secretary(): it demands a password confirmed in the last five
  -- minutes (MYK9-1208), which a caller signed in earlier cannot show, and she is
  -- giving herself a role on a club that does not exist yet and is not public. The
  -- row and audit entry are the ones grant_club_secretary writes (copied from
  -- 20261017163700_myk9_1208_step_up_reauth.sql, the latest definition).
  SELECT id INTO v_secretary_role_id FROM public.roles WHERE name = 'secretary';
  IF v_secretary_role_id IS NULL THEN
    RAISE EXCEPTION 'secretary role is missing' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.user_roles (user_id, role_id, club_id, granted_by, is_active)
  VALUES (v_person_id, v_secretary_role_id, v_club_id, v_person_id, true)
  RETURNING id INTO v_secretary_assignment_id;

  INSERT INTO public.permission_audit_log (user_id, action, target_type, target_id, new_value)
  VALUES (
    v_person_id,
    'club_secretary_granted',
    'user_role',
    v_secretary_assignment_id,
    jsonb_build_object('person_id', v_person_id, 'club_id', v_club_id, 'role', 'secretary')
  );

  -- She may already have a pending request for this name from an older path (the
  -- signup trigger, submit_club_access_request). A second row would hit
  -- club_access_requests_pending_person_club_unique, so that row is upgraded to point
  -- at the new club instead; her note and numbers fill in only where it has none.
  UPDATE public.club_access_requests r
  SET created_club_id = v_club_id,
      request_note = coalesce(nullif(btrim(r.request_note), ''), v_note),
      requested_club_website = coalesce(r.requested_club_website, v_website),
      club_numbers = CASE WHEN r.club_numbers = '{}'::jsonb THEN v_numbers ELSE r.club_numbers END,
      updated_at = now()
  WHERE r.requester_person_id = v_person_id
    AND r.status = 'pending'
    AND r.created_club_id IS NULL
    AND lower(r.requested_club_name) = lower(v_name)
  RETURNING r.id INTO v_request_id;

  IF v_request_id IS NULL THEN
    INSERT INTO public.club_access_requests (
      requester_person_id,
      requester_auth_user_id,
      requested_club_name,
      requested_club_website,
      request_note,
      club_numbers,
      created_club_id
    ) VALUES (
      v_person_id, v_uid, v_name, v_website, v_note, v_numbers, v_club_id
    )
    RETURNING id INTO v_request_id;
  END IF;

  -- MYK9-3584: the one place a new club gets its numbers. An older request's
  -- numbers fill what the form left blank; the form wins. Approval copies nothing
  -- for this club, so a number deleted afterwards stays deleted.
  INSERT INTO public.club_registry_numbers (club_id, organization, number)
  SELECT v_club_id, kv.key, kv.value
  FROM public.club_access_requests r, jsonb_each_text(r.club_numbers || v_numbers) AS kv
  WHERE r.id = v_request_id
  ON CONFLICT (club_id, organization) DO NOTHING;

  INSERT INTO public.permission_audit_log (user_id, action, target_type, target_id, new_value)
  VALUES (
    v_person_id,
    'club_requested',
    'club_access_request',
    v_request_id,
    jsonb_build_object('club_id', v_club_id, 'club_name', v_name)
  );

  RETURN jsonb_build_object(
    'club_id', v_club_id,
    'request_id', v_request_id,
    'already_requested', false
  );
END;
$$;

COMMENT ON FUNCTION public.request_new_club(text, jsonb, text, text) IS
  'MYK9-2046: the home page club form. For the signed-in caller, in one transaction: refuses a taken name (23505 club_name_taken), creates the club unauthorized, makes the caller club admin, secretary and active member, stores any registry numbers given (all optional, MYK9-3584), and files a pending club_access_requests row (created_club_id) for the owner. A repeat of the same pending request returns the same club.';

REVOKE ALL ON FUNCTION public.request_new_club(text, jsonb, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.request_new_club(text, jsonb, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.request_new_club(text, jsonb, text, text) TO authenticated;

-- Approval is about to stop copying numbers for these clubs, so refuse to apply
-- while a waiting one still depends on that copy (an older request upgraded by the
-- previous function). Nothing is filled in here: a missing number may have been
-- deleted on purpose, which a person decides.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.club_access_requests r
    JOIN public.clubs c ON c.id = r.created_club_id AND c.deleted_at IS NULL
    CROSS JOIN LATERAL jsonb_each_text(r.club_numbers) AS kv
    WHERE r.status = 'pending'
      AND NOT EXISTS (
        SELECT 1 FROM public.club_registry_numbers n
        WHERE n.club_id = r.created_club_id AND n.organization = kv.key
      )
  ) THEN
    RAISE EXCEPTION 'MYK9-3584: a waiting club request holds a number its club lacks. Settle it before pushing.';
  END IF;
END;
$$;

-- A club request_new_club() made already holds its numbers, and its secretary may
-- change or delete them while it waits. Copying the request's snapshot on approval
-- would put a deleted number back, so only requests that name no club copy theirs.
-- Trigger copied from 20261017171300_myk9_1235_club_registry_numbers.sql with the
-- created_club_id condition added.
DROP TRIGGER IF EXISTS trg_copy_request_club_numbers_on_approval ON public.club_access_requests;
CREATE TRIGGER trg_copy_request_club_numbers_on_approval
  AFTER UPDATE OF status ON public.club_access_requests
  FOR EACH ROW
  WHEN (OLD.status = 'pending' AND NEW.status = 'approved' AND NEW.approved_club_id IS NOT NULL
        AND NEW.created_club_id IS NULL)
  EXECUTE FUNCTION public.copy_request_club_numbers_on_approval();

NOTIFY pgrst, 'reload schema';

COMMIT;
