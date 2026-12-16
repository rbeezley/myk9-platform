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
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.get_show_waiver_acceptances(p_show_id uuid)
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
  ORDER BY a.dog_id, v.title, a.created_at;
END;
$$;
REVOKE ALL ON FUNCTION public.get_show_waiver_acceptances(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_show_waiver_acceptances(uuid) TO authenticated, service_role;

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

COMMIT;
