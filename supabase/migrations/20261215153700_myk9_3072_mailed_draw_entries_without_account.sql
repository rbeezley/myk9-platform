-- MYK9-3072 item 3: the secretary can key a mailed draw entry for an owner who has no myK9 account.
--
-- Richard chose "Desk keeps it" (2026-12-15): such a request has no exhibitor profile. If the draw lets it
-- in, it becomes a mail-in offer: an entry waiting for payment that the secretary marks paid from the mailed
-- check. If not, it waits on the wait list as a mail-in row. Mail-in rows already get no emails, no payment
-- link and no expiry (MYK9-1001, MYK9-1021), so the existing mail-in handling applies unchanged.
--
-- 1. entry_draw_requests.exhibitor_id and waitlist_entries.exhibitor_id may be NULL, only for mail_in rows.
-- 2. request_entry_draw accepts a NULL exhibitor only from the show's secretary (or a site admin) keying a
--    mailed entry for a dog with an owner on record.
-- 3. The draw compares exhibitors with IS DISTINCT FROM, so a mailed request cannot claim another
--    exhibitor's wait-list row for the same dog (or the reverse).
-- 4. Waivers (Codex PR 5293 r1): request_entry_draw asks for the club's waivers as entries do, and the draw
--    voids a request whose dog lacks one instead of letting the wait-list trigger undo the whole draw.

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.entry_draw_requests ALTER COLUMN exhibitor_id DROP NOT NULL;
ALTER TABLE public.entry_draw_requests
  ADD CONSTRAINT entry_draw_requests_exhibitor_or_mail_in
  CHECK (exhibitor_id IS NOT NULL OR joined_via = 'mail_in');
COMMENT ON COLUMN public.entry_draw_requests.exhibitor_id IS
  'The exhibitor profile that asked. NULL only for a mailed entry the secretary keyed for an owner with no myK9 account (MYK9-3072); the owner is the dog''s owner.';

ALTER TABLE public.waitlist_entries ALTER COLUMN exhibitor_id DROP NOT NULL;
ALTER TABLE public.waitlist_entries
  ADD CONSTRAINT waitlist_entries_exhibitor_or_mail_in
  CHECK (exhibitor_id IS NOT NULL OR joined_via = 'mail_in');
COMMENT ON COLUMN public.waitlist_entries.exhibitor_id IS
  'The exhibitor profile on the wait list. NULL only for a mail-in row from the random draw for an owner with no myK9 account (MYK9-3072); the secretary handles it by hand like every mail-in row.';

CREATE OR REPLACE FUNCTION public.request_entry_draw(
  p_class_id uuid,
  p_exhibitor_id uuid,
  p_dog_id uuid,
  p_handler_id uuid DEFAULT NULL,
  p_handler_name text DEFAULT NULL,
  p_joined_via text DEFAULT 'online'
)
RETURNS public.entry_draw_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_id uuid;
  v_show_status text;
  v_method text;
  v_online boolean;
  v_open timestamptz;
  v_close timestamptz;
  v_open_time time;
  v_close_time time;
  v_opens timestamptz;
  v_closes timestamptz;
  v_is_manager boolean;
  v_row public.entry_draw_requests;
BEGIN
  IF p_joined_via NOT IN ('online', 'mail_in') THEN
    RAISE EXCEPTION 'Invalid draw request channel';
  END IF;

  -- Take the show's draw lock before reading the method, so a concurrent method change
  -- (which takes the same lock in its trigger) cannot slip between the check and the insert.
  SELECT t.show_id INTO v_show_id
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  WHERE c.id = p_class_id AND c.deleted_at IS NULL AND t.deleted_at IS NULL;

  IF FOUND THEN
    PERFORM pg_advisory_xact_lock(hashtext('entry_draw:' || v_show_id::text));
  END IF;

  SELECT t.show_id, s.status, s.entry_method, s.online_entries_enabled,
         s.entry_open_date, s.entry_close_date, s.entry_open_time, s.entry_close_time
  INTO v_show_id, v_show_status, v_method, v_online, v_open, v_close, v_open_time, v_close_time
  FROM public.classes c
  JOIN public.trials t ON t.id = c.trial_id
  JOIN public.shows s ON s.id = t.show_id
  WHERE c.id = p_class_id
    AND c.deleted_at IS NULL
    AND t.deleted_at IS NULL
    AND s.deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'class % not found', p_class_id USING ERRCODE = 'P0002';
  END IF;

  v_is_manager := public.is_show_secretary(v_show_id) OR public.is_site_admin();

  IF NOT v_is_manager
     AND COALESCE(v_show_status <> ALL (ARRAY['published', 'upcoming']), true) THEN
    RAISE EXCEPTION 'class % not found', p_class_id USING ERRCODE = 'P0002';
  END IF;

  IF v_method <> 'random_draw' THEN
    RAISE EXCEPTION 'This show does not use a random draw' USING ERRCODE = '55000';
  END IF;

  IF COALESCE(v_show_status, '') NOT IN ('draft', 'published', 'upcoming') THEN
    RAISE EXCEPTION 'This show is not taking draw entries' USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.dogs d WHERE d.id = p_dog_id AND d.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'dog % not found', p_dog_id USING ERRCODE = 'P0002';
  END IF;

  IF p_joined_via = 'mail_in' AND NOT v_is_manager THEN
    RAISE EXCEPTION 'Only show secretaries may key mailed entries';
  END IF;

  -- MYK9-3072: a mailed entry for an owner with no myK9 account has no exhibitor profile. Only the secretary
  -- keys it, and the dog must have an owner on record, so the desk knows whose entry it is.
  IF p_exhibitor_id IS NULL THEN
    IF p_joined_via <> 'mail_in' OR NOT v_is_manager THEN
      RAISE EXCEPTION 'An exhibitor is required unless the secretary keys a mailed entry'
        USING ERRCODE = '22004';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.dogs d WHERE d.id = p_dog_id AND d.owner_id IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'Add the dog''s owner before keying a mailed entry for an owner with no account'
        USING ERRCODE = '22004';
    END IF;
  END IF;

  IF NOT v_is_manager
     AND NOT (
       EXISTS (
         SELECT 1 FROM public.exhibitor_profiles ep
         WHERE ep.id = p_exhibitor_id AND ep.auth_user_id = (SELECT auth.uid())
       )
       AND EXISTS (
         SELECT 1 FROM public.dogs d
         WHERE d.id = p_dog_id
           AND (d.owner_id = public.get_my_person_id() OR d.co_owner_id = public.get_my_person_id())
       )
     ) THEN
    RAISE EXCEPTION 'Caller cannot enter this dog';
  END IF;

  IF p_exhibitor_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles ep WHERE ep.id = p_exhibitor_id) THEN
    RAISE EXCEPTION 'exhibitor % not found', p_exhibitor_id USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (SELECT 1 FROM public.draw_runs d WHERE d.show_id = v_show_id) THEN
    RAISE EXCEPTION 'The draw for this show has already run, so draw entries are closed'
      USING ERRCODE = '55000';
  END IF;

  -- A retry by the same exhibitor is a no-op.
  SELECT * INTO v_row
  FROM public.entry_draw_requests r
  WHERE r.class_id = p_class_id AND r.dog_id = p_dog_id AND r.status = 'requested';

  IF FOUND THEN
    IF v_row.exhibitor_id IS NOT DISTINCT FROM p_exhibitor_id THEN
      RETURN v_row;
    END IF;
    RAISE EXCEPTION 'This dog already has a draw entry in this class under another exhibitor. Contact the show secretary'
      USING ERRCODE = '42501';
  END IF;

  -- Only a mailed entry keyed by the secretary skips the window; a secretary's own online
  -- request follows the same rules as every exhibitor.
  IF p_joined_via <> 'mail_in' THEN
    SELECT w.opens_at, w.closes_at INTO v_opens, v_closes
    FROM private.show_entry_window(v_show_id, v_open, v_open_time, v_close, v_close_time) w;

    IF v_opens IS NOT NULL AND now() < v_opens THEN
      RAISE EXCEPTION 'entry period has not opened for show %', v_show_id USING ERRCODE = '42501';
    END IF;
    IF v_closes IS NOT NULL AND now() >= v_closes THEN
      RAISE EXCEPTION 'entry period has closed for show %', v_show_id USING ERRCODE = '42501';
    END IF;
    IF v_online IS NOT TRUE THEN
      RAISE EXCEPTION 'online entries are not open for show %', v_show_id USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NOT private.entry_draw_class_enterable(p_class_id, v_show_id) THEN
    RAISE EXCEPTION 'This class cannot be entered: it was cancelled, has started or has finished'
      USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.entries e
    WHERE e.class_id = p_class_id AND e.dog_id = p_dog_id AND e.deleted_at IS NULL
      AND e.entry_status <> ALL (ARRAY['withdrawn', 'scratched'])  -- entries_dog_class_unique_idx's predicate
  ) THEN
    RAISE EXCEPTION 'This dog already has an entry in this class' USING ERRCODE = '23505';
  END IF;

  -- MYK9-3072 (Codex PR 5293 r1): a request the draw could not file blocks every other request, since the
  -- wait-list waiver trigger raises inside the draw. Ask for the club's waivers here, as entries do.
  PERFORM private.check_entry_waivers(v_show_id, p_dog_id);

  INSERT INTO public.entry_draw_requests (
    show_id, class_id, exhibitor_id, dog_id, handler_id, handler_name, joined_via
  )
  VALUES (
    v_show_id, p_class_id, p_exhibitor_id, p_dog_id, p_handler_id,
    NULLIF(btrim(COALESCE(p_handler_name, '')), ''), p_joined_via
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.request_entry_draw(uuid, uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_entry_draw(uuid, uuid, uuid, uuid, text, text) TO authenticated, service_role;

COMMENT ON FUNCTION public.request_entry_draw(uuid, uuid, uuid, uuid, text, text) IS
  'MYK9-3045: ask for a place in a random-draw class. No charge, no entry, no wait-list row until the secretary runs the draw. Exhibitors need an open window and online entries; the secretary may key mailed entries until the draw has run, with no exhibitor when the owner has no myK9 account (MYK9-3072).';

CREATE OR REPLACE FUNCTION private.run_entry_draw_seeded_inner(p_show_id uuid, p_seed text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_method text;
  v_closes timestamptz;
  v_show_status text;
  v_seed text;
  v_run_id uuid := pg_catalog.gen_random_uuid();
  v_req public.entry_draw_requests;
  v_wl public.waitlist_entries;
  v_pos integer;
  v_status text;
  v_i integer := 0;
  v_drawn integer := 0;
  v_waiting integer := 0;
  v_void integer := 0;
  v_order jsonb := '[]'::jsonb;
BEGIN
  SELECT s.entry_method, w.closes_at, s.status
  INTO v_method, v_closes, v_show_status
  FROM public.shows s
  CROSS JOIN LATERAL private.show_entry_window(
    s.id, s.entry_open_date, s.entry_open_time, s.entry_close_date, s.entry_close_time
  ) w
  WHERE s.id = p_show_id
    AND s.deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'show % not found', p_show_id USING ERRCODE = 'P0002';
  END IF;

  IF NOT (public.is_show_secretary(p_show_id) OR public.is_site_admin()) THEN
    RAISE EXCEPTION 'Only the show secretary can run the draw' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(pg_catalog.hashtext('entry_draw:' || p_show_id::text));

  IF v_method <> 'random_draw' THEN
    RAISE EXCEPTION 'This show does not use a random draw' USING ERRCODE = '55000';
  END IF;

  -- Not a draft, cancelled or finished show: offers there would charge for a show that is not happening.
  IF v_show_status IS NULL OR v_show_status NOT IN ('published', 'upcoming') THEN
    RAISE EXCEPTION 'The draw can only run for a published show that has not started' USING ERRCODE = '55000';
  END IF;

  IF v_closes IS NULL OR pg_catalog.now() < v_closes THEN
    RAISE EXCEPTION 'Entries are still open: run the draw after they close' USING ERRCODE = '55000';
  END IF;

  IF EXISTS (SELECT 1 FROM public.draw_runs d WHERE d.show_id = p_show_id) THEN
    RAISE EXCEPTION 'The draw for this show has already been run' USING ERRCODE = '55000';
  END IF;

  v_seed := COALESCE(
    NULLIF(pg_catalog.btrim(p_seed), ''),
    pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text
  );

  FOR v_req IN
    SELECT r.*
    FROM public.entry_draw_requests r
    WHERE r.show_id = p_show_id
      AND r.status = 'requested'
    ORDER BY pg_catalog.sha256(pg_catalog.convert_to(v_seed || ':' || r.id::text, 'UTF8')), r.id
  LOOP
    v_i := v_i + 1;
    v_order := v_order || pg_catalog.to_jsonb(v_req.id);

    -- A class that was cancelled or removed, or a dog that was deleted, cannot be entered.
    -- A class that cannot take an entry (see private.entry_draw_class_enterable), or a deleted dog, cannot be entered.
    -- MYK9-3072: so is a dog with no acceptance of a waiver the show requires (the show may have added one
    -- after the request): filing it would raise in the wait-list waiver trigger and undo the whole draw.
    IF NOT private.entry_draw_class_enterable(v_req.class_id, p_show_id)
       OR NOT EXISTS (
         SELECT 1 FROM public.dogs d WHERE d.id = v_req.dog_id AND d.deleted_at IS NULL
       )
       OR private.entry_waivers_missing(p_show_id, v_req.dog_id) IS NOT NULL THEN
      UPDATE public.entry_draw_requests
      SET status = 'void', draw_run_id = v_run_id, draw_position = v_i
      WHERE id = v_req.id;
      v_void := v_void + 1;
      CONTINUE;
    END IF;

    PERFORM pg_advisory_xact_lock(pg_catalog.hashtext(v_req.class_id::text));

    SELECT w.*
    INTO v_wl
    FROM public.waitlist_entries w
    WHERE w.class_id = v_req.class_id
      AND w.dog_id = v_req.dog_id
      AND w.status IN ('waiting', 'offered')
    ORDER BY w.position NULLS LAST, w.created_at
    LIMIT 1;

    -- The dog already waits for a DIFFERENT exhibitor (a co-owner): that row is not this request's to claim,
    -- and an offer would go to the wrong person. The request is void; the secretary sees it in the run.
    -- MYK9-3072: a mailed request for an owner with no account has no exhibitor; it may claim only a row that
    -- has none either (IS DISTINCT FROM, so NULL against a profile counts as different).
    IF FOUND AND v_wl.exhibitor_id IS DISTINCT FROM v_req.exhibitor_id THEN
      UPDATE public.entry_draw_requests
      SET status = 'void', draw_run_id = v_run_id, draw_position = v_i
      WHERE id = v_req.id;
      v_void := v_void + 1;
      CONTINUE;
    END IF;

    IF NOT FOUND THEN
      SELECT COALESCE(MAX(w.position), 0) + 1
      INTO v_pos
      FROM public.waitlist_entries w
      WHERE w.class_id = v_req.class_id
        AND w.status = 'waiting';

      INSERT INTO public.waitlist_entries (
        class_id, exhibitor_id, dog_id, handler_id, handler_name, position, joined_via
      )
      VALUES (
        v_req.class_id, v_req.exhibitor_id, v_req.dog_id, v_req.handler_id, v_req.handler_name,
        v_pos, v_req.joined_via
      )
      RETURNING * INTO v_wl;
    END IF;

    v_status := 'waitlisted';
    IF v_wl.status = 'offered' THEN
      v_status := 'drawn_in';
    ELSE
      BEGIN
        PERFORM public.promote_waitlist_entry_internal(v_wl.id);
        v_status := 'drawn_in';
      EXCEPTION WHEN OTHERS THEN
        -- Only a full class or a full judge-day means "not drawn in"; anything else is a real failure.
        IF SQLERRM NOT IN ('Class is full', 'Judge-day capacity is full') THEN
          RAISE;
        END IF;
      END;
    END IF;

    UPDATE public.entry_draw_requests
    SET status = v_status, draw_run_id = v_run_id, draw_position = v_i, waitlist_entry_id = v_wl.id
    WHERE id = v_req.id;

    IF v_status = 'drawn_in' THEN
      v_drawn := v_drawn + 1;
    ELSE
      v_waiting := v_waiting + 1;
    END IF;
  END LOOP;

  INSERT INTO public.draw_runs (
    id, show_id, seed, run_by, request_count, drawn_in_count, waitlisted_count, void_count, ordered_request_ids
  )
  VALUES (
    v_run_id, p_show_id, v_seed, (SELECT auth.uid()), v_i, v_drawn, v_waiting, v_void, v_order
  );

  RETURN pg_catalog.jsonb_build_object(
    'run_id', v_run_id,
    'seed', v_seed,
    'requests', v_i,
    'drawn_in', v_drawn,
    'waitlisted', v_waiting,
    'void', v_void
  );
END;
$$;
COMMENT ON FUNCTION private.run_entry_draw_seeded_inner(uuid, text) IS
  'MYK9-3045: the draw itself, called only through private.run_entry_draw_seeded. Show secretaries and site admins only, after entries close, once per show. MYK9-3072: exhibitors are compared with IS DISTINCT FROM, since mailed requests may have none.';

REVOKE ALL ON FUNCTION private.run_entry_draw_seeded_inner(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.run_entry_draw_seeded_inner(uuid, text) TO service_role;

COMMIT;
