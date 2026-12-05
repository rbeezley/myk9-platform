-- MYK9-2650: save a show's Event Committee in one server call.
--
-- Edit Show > Personnel holds the committee as a draft (MYK9-2642). Save Changes used to bring
-- the server to the draft with many separate writes from the browser (a club copy, removes,
-- reorders, then each add followed by a re-read to learn its row id). A failure midway left the
-- show printing a partial committee, and a concurrent add could be mistaken for our own.
--
-- replace_show_committee does the whole Save in one transaction, so a failure leaves the show's
-- list exactly as it was:
--   * p_members NULL: "use the club's committee". The show's own rows go, so get_show_committee
--     falls back to the club's list.
--   * p_members a JSON array: the show's own list, in order. Each element is one of
--       {"id": <uuid>}                              a row the show already has (kept, re-numbered)
--       {"club_position": <n>, "name": <text>}      the club's nth member, as get_show_committee
--                                                   listed it (only with p_from_club)
--       {"person_id": <uuid>}                       a new member with an account
--       {"display_name": <text>}                    a new member typed by name
--     Rows of the show not named by an "id" element are removed. sort_order becomes 0..n-1.
--   * p_from_club: the draft started from "Change for this show". Refused with P0001 when the
--     show already has its own list (another tab saved first), as copy_club_committee_to_show
--     refuses a second copy.
--
-- Refusals (nothing is written):
--   42501 the caller cannot manage the show (can_manage_show, the committee tables' own rule)
--   P0001 p_from_club, but the show already has its own list
--   P0002 the show or its club is gone, a kept row is no longer the show's (someone removed it),
--         or the club's list no longer has that name at that position (someone changed it)
--   22023 a malformed list
--   23505 the same person or typed name twice (the tables' unique indexes)
--
-- The show row is locked FOR UPDATE, so two Saves of one show (or a Save and a copy) run one
-- after the other. The last Save wins: a row another manager added after this editor loaded is
-- removed, the same as any other row the draft does not name.
--
-- No table changes, so no new table grants. EXECUTE is authenticated and service_role only.

BEGIN;

CREATE OR REPLACE FUNCTION public.replace_show_committee(
  p_show_id uuid,
  p_members jsonb,
  p_from_club boolean DEFAULT false
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_club_id uuid;
  v_kept uuid[];
  v_elem jsonb;
  v_pos bigint;
  v_kinds integer;
  v_club_member record;
  v_count integer;
BEGIN
  IF NOT (SELECT public.can_manage_show(p_show_id)) THEN
    RAISE EXCEPTION 'not allowed to manage this show' USING ERRCODE = '42501';
  END IF;

  -- Serialize Saves (and copy_club_committee_to_show) of this show.
  SELECT s.club_id INTO v_club_id
  FROM public.shows s
  JOIN public.clubs c ON c.id = s.club_id AND c.deleted_at IS NULL
  WHERE s.id = p_show_id
    AND s.deleted_at IS NULL
  FOR UPDATE OF s;

  IF v_club_id IS NULL THEN
    RAISE EXCEPTION 'show or club not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_members IS NULL THEN
    DELETE FROM public.show_committee_members m WHERE m.show_id = p_show_id;
    RETURN 0;
  END IF;

  IF jsonb_typeof(p_members) <> 'array' THEN
    RAISE EXCEPTION 'committee members must be a list' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_members) > 200 THEN
    RAISE EXCEPTION 'committee list is too long' USING ERRCODE = '22023';
  END IF;

  IF COALESCE(p_from_club, false)
     AND EXISTS (SELECT 1 FROM public.show_committee_members m WHERE m.show_id = p_show_id) THEN
    RAISE EXCEPTION 'show already has its own committee' USING ERRCODE = 'P0001';
  END IF;

  -- Every element is an object naming exactly one kind of member.
  FOR v_elem IN SELECT e.value FROM jsonb_array_elements(p_members) e LOOP
    IF jsonb_typeof(v_elem) <> 'object' THEN
      RAISE EXCEPTION 'committee member must be an object' USING ERRCODE = '22023';
    END IF;
    v_kinds := (v_elem ? 'id')::integer + (v_elem ? 'club_position')::integer
             + (v_elem ? 'person_id')::integer + (v_elem ? 'display_name')::integer;
    IF v_kinds <> 1 THEN
      RAISE EXCEPTION 'committee member must name exactly one of id, club_position, person_id, display_name'
        USING ERRCODE = '22023';
    END IF;
    IF v_elem ? 'club_position' AND NOT COALESCE(p_from_club, false) THEN
      RAISE EXCEPTION 'club_position is only valid when copying the club''s committee'
        USING ERRCODE = '22023';
    END IF;
  END LOOP;

  SELECT COALESCE(array_agg((e.value ->> 'id')::uuid), '{}'::uuid[]) INTO v_kept
  FROM jsonb_array_elements(p_members) e
  WHERE e.value ? 'id';

  IF cardinality(v_kept) <> (SELECT count(DISTINCT k) FROM unnest(v_kept) k) THEN
    RAISE EXCEPTION 'a committee member is listed twice' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM unnest(v_kept) k
    WHERE NOT EXISTS (
      SELECT 1 FROM public.show_committee_members m WHERE m.id = k AND m.show_id = p_show_id
    )
  ) THEN
    RAISE EXCEPTION 'the committee was changed by someone else' USING ERRCODE = 'P0002';
  END IF;

  DELETE FROM public.show_committee_members m
  WHERE m.show_id = p_show_id
    AND m.id <> ALL (v_kept);

  FOR v_elem, v_pos IN
    SELECT e.value, e.ordinality - 1 FROM jsonb_array_elements(p_members) WITH ORDINALITY e
  LOOP
    IF v_elem ? 'id' THEN
      UPDATE public.show_committee_members m
      SET sort_order = v_pos
      WHERE m.id = (v_elem ->> 'id')::uuid
        AND m.sort_order IS DISTINCT FROM v_pos::integer;
    ELSIF v_elem ? 'club_position' THEN
      -- The club's list exactly as get_show_committee lists it, so position n is the nth name
      -- the editor showed. The name must still match, or the club's list changed meanwhile.
      SELECT n.person_id, n.display_name, n.member_name INTO v_club_member
      FROM (
        SELECT
          m.person_id,
          m.display_name,
          COALESCE(
            NULLIF(btrim(concat_ws(' ', pe.first_name, pe.last_name)), ''),
            btrim(m.display_name)
          ) AS member_name,
          m.sort_order,
          m.created_at,
          m.id
        FROM public.club_committee_members m
        LEFT JOIN public.people pe ON pe.id = m.person_id AND pe.deleted_at IS NULL
        WHERE m.club_id = v_club_id
      ) n
      WHERE n.member_name IS NOT NULL
      ORDER BY n.sort_order, n.created_at, n.id
      OFFSET (v_elem ->> 'club_position')::integer
      LIMIT 1;

      IF NOT FOUND OR v_club_member.member_name IS DISTINCT FROM btrim(v_elem ->> 'name') THEN
        RAISE EXCEPTION 'the club''s committee was changed by someone else' USING ERRCODE = 'P0002';
      END IF;

      INSERT INTO public.show_committee_members (show_id, person_id, display_name, sort_order)
      VALUES (p_show_id, v_club_member.person_id, v_club_member.display_name, v_pos);
    ELSIF v_elem ? 'person_id' THEN
      INSERT INTO public.show_committee_members (show_id, person_id, sort_order)
      VALUES (p_show_id, (v_elem ->> 'person_id')::uuid, v_pos);
    ELSE
      INSERT INTO public.show_committee_members (show_id, display_name, sort_order)
      VALUES (p_show_id, btrim(v_elem ->> 'display_name'), v_pos);
    END IF;
  END LOOP;

  SELECT count(*) INTO v_count FROM public.show_committee_members m WHERE m.show_id = p_show_id;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_show_committee(uuid, jsonb, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_show_committee(uuid, jsonb, boolean)
  TO authenticated, service_role;

COMMENT ON FUNCTION public.replace_show_committee(uuid, jsonb, boolean) IS
  'MYK9-2650: replaces one show''s own Event Committee in one transaction (NULL members: use the club''s). can_manage_show gate; locks the show row; P0001 when p_from_club and the show already has its own list; P0002 when a kept row or a club position no longer matches. Returns the number of rows the show now has.';

COMMIT;
