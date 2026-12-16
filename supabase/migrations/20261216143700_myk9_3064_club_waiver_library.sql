-- MYK9-3064 (part 3b-2): the club waiver library as the show's settings card reads it.
--
-- Owner decision 2026-12-15 (thread "Add a club waiver library"): a show's club waivers are picked in a "Club
-- waivers" card among the show's existing settings cards, saved right away, and a cloned show copies its picks.
-- The card needs, for each of the club's waivers, its current text and the facts the approved edit warning states
-- ("Saving changes what new entrants see at both open shows that require this waiver (...). 41 existing entries
-- will continue to have only version 3 on file. They will not be asked to accept version 4.").
--
-- Read-only. Counts only: no acceptance, signer or dog is returned, so a club admin who manages the library learns
-- how many entries an edit leaves on the older version, never who they are (acceptances stay secretary-only).
--
-- Behavioral test: supabase/tests/myk9_3064_club_waivers_test.sql (W16, W17).
-- Also the secretary's read of the copies on file: get_show_waiver_acceptances and get_waiver_acceptance_text
-- (W17).
-- Rollback: DROP FUNCTION public.get_club_waiver_library(uuid), public.get_show_waiver_acceptances(uuid),
-- public.get_waiver_acceptance_text(uuid).

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE FUNCTION public.get_club_waiver_library(p_show_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_club_id uuid;
BEGIN
  SELECT s.club_id INTO v_club_id FROM public.shows s WHERE s.id = p_show_id AND s.deleted_at IS NULL;
  IF NOT FOUND OR NOT (SELECT public.can_manage_show(p_show_id)) THEN
    RAISE EXCEPTION 'Only the show''s secretary or a club admin can see its waivers.' USING ERRCODE = '42501';
  END IF;

  RETURN jsonb_build_object(
    'available', private.club_waivers_available(),
    'club_id', v_club_id,
    'can_edit_library', v_club_id IS NOT NULL AND private.can_manage_club_waivers(v_club_id),
    'waivers', COALESCE((
      SELECT jsonb_agg(row ORDER BY row->>'title', row->>'waiver_id')
      FROM (
        SELECT jsonb_build_object(
                 'waiver_id', w.id,
                 'retired', w.retired_at IS NOT NULL,
                 'required_here', EXISTS (SELECT 1 FROM public.show_waivers sw
                                          WHERE sw.show_id = p_show_id AND sw.waiver_id = w.id),
                 'version_id', v.id,
                 'version', v.version,
                 'title', v.title,
                 'body', v.body,
                 'changed_at', v.created_at,
                 'changed_by_name', (SELECT NULLIF(btrim(concat_ws(' ', p.first_name, p.last_name)), '')
                                     FROM public.people p WHERE p.auth_user_id = v.created_by LIMIT 1),
                 -- Shows not yet over that require this waiver: they show its current text to new entrants.
                 'open_shows', COALESCE((
                   SELECT jsonb_agg(s.name ORDER BY s.start_date, s.name)
                   FROM public.show_waivers sw
                   JOIN public.shows s ON s.id = sw.show_id
                   WHERE sw.waiver_id = w.id AND s.deleted_at IS NULL
                     AND (s.end_date IS NULL OR s.end_date >= current_date)
                 ), '[]'::jsonb),
                 -- Live entries at those shows whose dog has the CURRENT version on file: an edit leaves them on it.
                 'entries_on_current_version', (
                   SELECT count(*)
                   FROM public.show_waivers sw
                   JOIN public.shows s ON s.id = sw.show_id
                   JOIN public.entries e ON e.show_id = s.id AND e.deleted_at IS NULL
                   WHERE sw.waiver_id = w.id AND s.deleted_at IS NULL
                     AND (s.end_date IS NULL OR s.end_date >= current_date)
                     AND EXISTS (SELECT 1 FROM public.waiver_acceptances a
                                 WHERE a.show_id = s.id AND a.dog_id = e.dog_id AND a.waiver_version_id = v.id)
                 )
               ) AS row
        FROM public.club_waivers w
        JOIN LATERAL (
          SELECT cv.* FROM public.club_waiver_versions cv
          WHERE cv.waiver_id = w.id ORDER BY cv.version DESC LIMIT 1
        ) v ON true
        WHERE w.club_id = v_club_id
      ) AS rows
    ), '[]'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_club_waiver_library(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_club_waiver_library(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- The secretary's view of the copies on file (Entry Management, each exhibitor's entry card). Same
-- permission as reading waiver_acceptances: the show's secretary only, never other club admins or staff.
-- The list carries no waiver text; the exact accepted text is read one acceptance at a time.
-- Scoped to one entry's dogs, so a large show never runs into the API's row cap and reports
-- copies past it as missing.
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.get_show_waiver_acceptances(p_show_id uuid, p_dog_ids uuid[])
RETURNS TABLE (
  acceptance_id uuid,
  dog_id uuid,
  waiver_id uuid,
  waiver_version_id uuid,
  title text,
  version integer,
  current_version integer,
  method text,
  signer_person_id uuid,
  signer_name text,
  signed_name text,
  recorded_by_name text,
  accepted_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT public.is_show_secretary(p_show_id)) THEN
    RAISE EXCEPTION 'Only the show''s secretary can see accepted waivers.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT a.id, a.dog_id, a.waiver_id, a.waiver_version_id, v.title, v.version,
         (SELECT max(cv.version) FROM public.club_waiver_versions cv WHERE cv.waiver_id = a.waiver_id),
         a.method, a.signer_person_id,
         (SELECT NULLIF(btrim(concat_ws(' ', p.first_name, p.last_name)), '')
          FROM public.people p WHERE p.id = a.signer_person_id),
         a.signed_name,
         (SELECT NULLIF(btrim(concat_ws(' ', p.first_name, p.last_name)), '')
          FROM public.people p WHERE p.auth_user_id = a.recorded_by LIMIT 1),
         a.created_at
  FROM public.waiver_acceptances a
  JOIN public.club_waiver_versions v ON v.id = a.waiver_version_id
  WHERE a.show_id = p_show_id
    AND a.dog_id = ANY (COALESCE(p_dog_ids, '{}'::uuid[]))
  ORDER BY a.dog_id, v.title, a.created_at, a.id;
END;
$$;
REVOKE ALL ON FUNCTION public.get_show_waiver_acceptances(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_show_waiver_acceptances(uuid, uuid[]) TO authenticated, service_role;

-- The exact text behind one acceptance ("View accepted text"), even after the club moved the waiver on.
CREATE FUNCTION public.get_waiver_acceptance_text(p_acceptance_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_result jsonb;
  v_show_id uuid;
BEGIN
  SELECT a.show_id INTO v_show_id FROM public.waiver_acceptances a WHERE a.id = p_acceptance_id;
  IF NOT FOUND OR NOT (SELECT public.is_show_secretary(v_show_id)) THEN
    RAISE EXCEPTION 'Only the show''s secretary can see accepted waivers.' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object('title', v.title, 'version', v.version, 'body', v.body)
    INTO v_result
  FROM public.waiver_acceptances a
  JOIN public.club_waiver_versions v ON v.id = a.waiver_version_id
  WHERE a.id = p_acceptance_id;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.get_waiver_acceptance_text(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_waiver_acceptance_text(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- save_club_waiver: an edit now names the version it was written from (p_base_version_id), and is
-- refused when another manager saved a newer version in the meantime. Copied from
-- 20261215042300 (its only definition) with that one check added. Adding a parameter makes a new
-- signature, so the old one is dropped first.
-- ---------------------------------------------------------------------------
DROP FUNCTION public.save_club_waiver(uuid, uuid, text, text);

CREATE FUNCTION public.save_club_waiver(
  p_club_id uuid,
  p_waiver_id uuid,
  p_title text,
  p_body text,
  p_base_version_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_title text := btrim(COALESCE(p_title, ''));
  v_body text := btrim(COALESCE(p_body, ''));
  v_waiver public.club_waivers;
  v_latest public.club_waiver_versions;
  v_version_id uuid;
  v_next integer;
BEGIN
  IF NOT (SELECT private.can_manage_club_waivers(p_club_id)) THEN
    RAISE EXCEPTION 'Only the club''s secretary or a club admin can change its waivers.'
      USING ERRCODE = '42501';
  END IF;

  IF char_length(v_title) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Give the waiver a name of up to 120 characters.' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_body) NOT BETWEEN 1 AND 20000 THEN
    RAISE EXCEPTION 'Enter the waiver text (up to 20,000 characters).' USING ERRCODE = '22023';
  END IF;

  IF p_waiver_id IS NULL THEN
    INSERT INTO public.club_waivers (club_id, created_by)
    VALUES (p_club_id, auth.uid())
    RETURNING * INTO v_waiver;

    INSERT INTO public.club_waiver_versions (waiver_id, version, title, body, created_by)
    VALUES (v_waiver.id, 1, v_title, v_body, auth.uid())
    RETURNING id INTO v_version_id;

    RETURN jsonb_build_object('waiver_id', v_waiver.id, 'version_id', v_version_id, 'version', 1,
                              'created_new_version', true);
  END IF;

  -- Lock the waiver so two saves cannot both take the same next version number.
  SELECT * INTO v_waiver FROM public.club_waivers w WHERE w.id = p_waiver_id FOR UPDATE;
  IF NOT FOUND OR v_waiver.club_id IS DISTINCT FROM p_club_id THEN
    RAISE EXCEPTION 'That waiver is not in this club''s library.' USING ERRCODE = '22023';
  END IF;
  IF v_waiver.retired_at IS NOT NULL THEN
    RAISE EXCEPTION 'That waiver is retired, so it can no longer be edited.' USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_latest
  FROM public.club_waiver_versions v
  WHERE v.waiver_id = p_waiver_id
  ORDER BY v.version DESC
  LIMIT 1;

  -- An edit names the version it was written from. If someone else saved a newer one since, this
  -- edit would silently replace their text, so it is refused (Codex, PR 5333).
  IF p_base_version_id IS NULL OR v_latest.id IS DISTINCT FROM p_base_version_id THEN
    RAISE EXCEPTION 'Someone else changed this waiver after you opened it. Cancel, then open it again to see the latest text.'
      USING ERRCODE = '40001', HINT = 'club_waiver_changed';
  END IF;

  IF v_latest.title = v_title AND v_latest.body = v_body THEN
    RETURN jsonb_build_object('waiver_id', p_waiver_id, 'version_id', v_latest.id, 'version', v_latest.version,
                              'created_new_version', false);
  END IF;

  v_next := COALESCE(v_latest.version, 0) + 1;
  INSERT INTO public.club_waiver_versions (waiver_id, version, title, body, created_by)
  VALUES (p_waiver_id, v_next, v_title, v_body, auth.uid())
  RETURNING id INTO v_version_id;

  RETURN jsonb_build_object('waiver_id', p_waiver_id, 'version_id', v_version_id, 'version', v_next,
                            'created_new_version', true);
END;
$$;
REVOKE ALL ON FUNCTION public.save_club_waiver(uuid, uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_club_waiver(uuid, uuid, text, text, uuid) TO authenticated, service_role;

COMMIT;
