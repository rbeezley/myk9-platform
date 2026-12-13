-- MYK9-3030: get_shows_judges answers every show in one set-based query.
--
-- It was a SECURITY INVOKER plpgsql wrapper that CROSS JOIN LATERAL'd get_show_judges once per
-- show id, so each show repeated its own plan, its own status gate and its own role-helper calls
-- (17-20 ms a call, 2,587 calls in a 10-minute Medium load window).
--
-- Now one statement: the show gate runs once per show row (and only reaches the role helpers
-- for shows that are not already public), then judge_assignments and people are joined once.
--
-- Same rows for the same caller and show ids. get_show_judges is SECURITY DEFINER, so the old
-- wrapper returned what its definer body admitted; this function is SECURITY DEFINER with that
-- body's gate, columns and filters copied, so the visible set is unchanged for anon,
-- authenticated and service_role. The old output shape is kept (no city, state). The 200-id cap
-- and DISTINCT/NULL handling are unchanged. search_path is empty and every name is qualified.
--
-- CREATE OR REPLACE keeps the grants; they are restated to match 20261027213700.

CREATE OR REPLACE FUNCTION public.get_shows_judges(p_show_ids uuid[])
RETURNS TABLE(
  show_id uuid,
  assignment_id uuid,
  person_id uuid,
  first_name text,
  last_name text,
  trial_id uuid,
  class_id uuid,
  status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(cardinality(p_show_ids), 0) > 200 THEN
    RAISE EXCEPTION 'get_shows_judges: at most 200 show ids per call (got %)',
      cardinality(p_show_ids)
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    s.id,
    ja.id,
    ja.person_id,
    pe.first_name,
    pe.last_name,
    ja.trial_id,
    ja.class_id,
    ja.status
  FROM (SELECT DISTINCT u.id FROM unnest(p_show_ids) AS u(id) WHERE u.id IS NOT NULL) AS ids
  JOIN public.shows s ON s.id = ids.id
  JOIN public.judge_assignments ja ON ja.show_id = s.id
  JOIN public.people pe ON pe.id = ja.person_id
  WHERE s.deleted_at IS NULL
    -- Same gate as get_show_judges. Cheapest test first; the site-admin check does not depend
    -- on the row, so it is evaluated once per call.
    AND (
      s.status IN ('published', 'upcoming', 'in_progress', 'completed')
      OR (SELECT public.is_site_admin())
      OR (SELECT public.is_club_admin(s.club_id))
      OR (SELECT public.is_show_secretary(s.id))
    )
    AND pe.deleted_at IS NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.get_shows_judges(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_shows_judges(uuid[]) TO anon, authenticated, service_role;
