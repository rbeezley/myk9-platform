-- MYK9-3045 (PR 2a): the no-charge intake for a random-draw show.
--
-- 1. public.request_entry_draw: an exhibitor (or the secretary, on a mailed entry) asks for a place
--    in a class. Nothing is charged and no entry or wait-list row is written; the request waits in
--    entry_draw_requests until the secretary runs the draw (run_entry_draw).
-- 2. public.withdraw_entry_draw_request: take a request back before the draw.
-- 3. An exhibitor reads their own requests (they could not before; only managers could).
-- 4. shows.entry_method cannot change once the show has entries, wait-list rows or draw requests,
--    or after a draw, so a show never changes how it is entered halfway through.

-- 3. Own requests.
CREATE POLICY entry_draw_requests_own_select ON public.entry_draw_requests
  FOR SELECT TO authenticated
  USING (
    exhibitor_id IN (
      SELECT ep.id FROM public.exhibitor_profiles ep WHERE ep.auth_user_id = (SELECT auth.uid())
    )
  );

-- 4. Method-change guard.
CREATE OR REPLACE FUNCTION private.guard_entry_method_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.entry_method IS NOT DISTINCT FROM OLD.entry_method THEN
    RETURN NEW;
  END IF;

  -- The lock request_entry_draw takes, so a method change and an intake never interleave.
  PERFORM pg_advisory_xact_lock(hashtext('entry_draw:' || NEW.id::text));

  IF EXISTS (SELECT 1 FROM public.draw_runs d WHERE d.show_id = NEW.id)
     OR EXISTS (SELECT 1 FROM public.entry_draw_requests r WHERE r.show_id = NEW.id)
     OR EXISTS (
       SELECT 1 FROM public.entries e WHERE e.show_id = NEW.id AND e.deleted_at IS NULL
     )
     OR EXISTS (
       SELECT 1
       FROM public.entries e
       JOIN public.classes c ON c.id = e.class_id
       JOIN public.trials t ON t.id = c.trial_id
       WHERE t.show_id = NEW.id AND e.deleted_at IS NULL
     )
     OR EXISTS (
       SELECT 1
       FROM public.waitlist_entries w
       JOIN public.classes c ON c.id = w.class_id
       JOIN public.trials t ON t.id = c.trial_id
       WHERE t.show_id = NEW.id
     ) THEN
    RAISE EXCEPTION 'The entry method cannot be changed once this show has entries, a wait list or draw requests'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_entry_method_change() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.guard_entry_method_change() TO service_role;

CREATE TRIGGER shows_guard_entry_method_change
  BEFORE UPDATE OF entry_method ON public.shows
  FOR EACH ROW EXECUTE FUNCTION private.guard_entry_method_change();

-- 1. Intake.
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

  IF NOT EXISTS (SELECT 1 FROM public.exhibitor_profiles ep WHERE ep.id = p_exhibitor_id) THEN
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
    IF v_row.exhibitor_id = p_exhibitor_id THEN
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
  'MYK9-3045: ask for a place in a random-draw class. No charge, no entry, no wait-list row until the secretary runs the draw. Exhibitors need an open window and online entries; the secretary may key mailed entries until the draw has run.';

-- 2. Withdraw.
CREATE OR REPLACE FUNCTION public.withdraw_entry_draw_request(p_request_id uuid)
RETURNS public.entry_draw_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.entry_draw_requests;
BEGIN
  SELECT * INTO v_row FROM public.entry_draw_requests WHERE id = p_request_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'draw request % not found', p_request_id USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    public.is_show_secretary(v_row.show_id)
    OR public.is_site_admin()
    OR EXISTS (
      SELECT 1 FROM public.exhibitor_profiles ep
      WHERE ep.id = v_row.exhibitor_id AND ep.auth_user_id = (SELECT auth.uid())
    )
  ) THEN
    RAISE EXCEPTION 'draw request % not found', p_request_id USING ERRCODE = 'P0002';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('entry_draw:' || v_row.show_id::text));

  UPDATE public.entry_draw_requests
  SET status = 'void'
  WHERE id = p_request_id AND status = 'requested'
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This draw request can no longer be withdrawn' USING ERRCODE = '55000';
  END IF;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.withdraw_entry_draw_request(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.withdraw_entry_draw_request(uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.withdraw_entry_draw_request(uuid) IS
  'MYK9-3045: take a draw request back before the draw runs. The exhibitor who made it, the show secretary or a site admin.';
