-- MYK9-3091: a random-draw show gets its own "draw period ends" moment.
--
-- Owner decision (Richard, 2026-12-15): a separate end date for the draw period. AKC Scent Work s.26 allows
-- a draw period followed by first received until entries close; ASCA draws before close.
--
--   1. shows.draw_close_date and draw_close_time, the same shape as entry_close_date / entry_close_time
--      (a calendar day stored as midnight UTC and a clock time, read in the show's zone by
--      private.show_entry_window; NULL time = 23:59). NULL date = no separate draw period: it ends when
--      entries close, which is the behaviour until now.
--   2. private.show_draw_closes_at(show) is the one rule: the earlier of the draw period end and the entry
--      close (the draw period can never outlive entries, as the wait-list close is held, MYK9-3059).
--   3. request_entry_draw: an exhibitor's online request is refused once the draw period has ended. A
--      mailed entry keyed by the secretary still skips the window until the draw runs (paper arrives late;
--      the secretary judges when it was received). Copied from its latest definition, 20261215153700.
--   4. run_entry_draw_seeded_inner: the draw may run once the draw period has ended, even while entries are
--      still open. Copied from its latest definition, 20261215171700 (MYK9-3073), with only the timing check
--      and one stale comment changed.
--   5. public.show_draw_period_ended(show): true between the draw period end and the draw, so the exhibitor
--      wizard says so before class selection instead of refusing at submit (Codex PR 5303 r1).
--   6. The draw records the effective draw period end on the show just before it runs
--      (run_entry_draw_seeded), and once it has run the draw period end cannot change (trigger on shows),
--      so a regenerated premium never states a draw period the draw did not run under (Codex r1, r2).
--
-- Unchanged: after the draw has run, draw_runs has a row and the show takes entries first received for the
-- rest of its entry window (20261215031700: the admission triggers and public.show_entry_phase). A full
-- class sends new entries to the end of the wait list, behind the drawn leftovers. Between the draw period
-- end and the draw, the show takes neither draw requests nor entries online.
--
-- Grants: shows has table-level grants and no column ACLs (MYK9-1019), so the new columns read and write
-- like their neighbours, under the shows UPDATE policy. The private helpers are service_role only, like
-- private.show_entry_window; public.show_draw_period_ended is for authenticated, like show_entry_phase.
--
-- Deploy order: 20261215171700 (MYK9-3073) first, then this migration, then generate-premium, then the site.

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.shows
  ADD COLUMN IF NOT EXISTS draw_close_date timestamptz,
  ADD COLUMN IF NOT EXISTS draw_close_time time;

COMMENT ON COLUMN public.shows.draw_close_date IS
  'MYK9-3091: the day a random-draw show''s draw period ends, stored like entry_close_date (midnight UTC of the intended day). NULL = the draw period ends when entries close. Read through private.show_draw_closes_at.';
COMMENT ON COLUMN public.shows.draw_close_time IS
  'MYK9-3091: the clock time the draw period ends on draw_close_date, in the show''s zone. NULL = 23:59.';

CREATE OR REPLACE FUNCTION private.show_draw_closes_at(p_show_id uuid)
RETURNS timestamptz
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- The earlier of the draw period end and the entry close; the entry close when the draw period has no
  -- end of its own, or one at or before entries open (Codex PR 5303 r1: entries opening postponed past it
  -- must not let the irreversible draw run before anyone could enter); NULL when neither is set.
  SELECT CASE
    WHEN s.draw_close_date IS NULL THEN e.closes_at
    -- Compare the configured minute (closes_at carries show_entry_window's +1 minute), as the premium and the
    -- settings field compare it (Codex PR 5303 r2): an end at the opening minute is ignored too.
    WHEN o.opens_at IS NOT NULL AND d.closes_at - INTERVAL '1 minute' <= o.opens_at THEN e.closes_at
    WHEN e.closes_at IS NULL THEN d.closes_at
    ELSE LEAST(d.closes_at, e.closes_at)
  END
  FROM public.shows s
  CROSS JOIN LATERAL private.show_entry_window(s.id, NULL, NULL, s.draw_close_date, s.draw_close_time) d
  CROSS JOIN LATERAL private.show_entry_window(s.id, NULL, NULL, s.entry_close_date, s.entry_close_time) e
  CROSS JOIN LATERAL private.show_entry_window(s.id, s.entry_open_date, s.entry_open_time, NULL, NULL) o
  WHERE s.id = p_show_id;
$$;

COMMENT ON FUNCTION private.show_draw_closes_at(uuid) IS
  'MYK9-3091: when a random-draw show''s draw period ends: the earlier of draw_close_date/time and the entry close, in the show''s zone (+1 minute, as show_entry_window closes); the entry close when draw_close_date is unset or not after entries open. Online draw requests stop then; the draw may run from then on.';

REVOKE ALL ON FUNCTION private.show_draw_closes_at(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.show_draw_closes_at(uuid) TO service_role;

-- What the exhibitor's wizard asks before class selection (Codex PR 5303 r1): has this draw show's draw
-- period ended while its draw has not run yet? Then it takes neither draw requests nor entries online.
-- Exhibitors cannot read draw_runs, so the answer comes from here, by the same rule the server applies.
CREATE OR REPLACE FUNCTION public.show_draw_period_ended(p_show_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.shows s WHERE s.id = p_show_id AND s.entry_method = 'random_draw')
    AND NOT EXISTS (SELECT 1 FROM public.draw_runs d WHERE d.show_id = p_show_id)
    AND COALESCE(pg_catalog.now() >= private.show_draw_closes_at(p_show_id), false);
$$;

COMMENT ON FUNCTION public.show_draw_period_ended(uuid) IS
  'MYK9-3091: true while a random-draw show is between the end of its draw period and its draw (no draw requests, no entries online). False otherwise.';

REVOKE ALL ON FUNCTION public.show_draw_period_ended(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.show_draw_period_ended(uuid) TO authenticated, service_role;

-- The draw period end of a show whose draw has run is a record of the rules it ran under (Codex PR 5303
-- r1): a changed or cleared date would print a different draw period on a regenerated premium. It takes
-- the show's draw lock, so a change racing the draw waits for it and then sees draw_runs.
CREATE OR REPLACE FUNCTION private.lock_draw_period_after_draw()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.draw_close_date IS NOT DISTINCT FROM OLD.draw_close_date
     AND NEW.draw_close_time IS NOT DISTINCT FROM OLD.draw_close_time THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(pg_catalog.hashtext('entry_draw:' || NEW.id::text));

  IF EXISTS (SELECT 1 FROM public.draw_runs d WHERE d.show_id = NEW.id) THEN
    RAISE EXCEPTION 'The draw for this show has run, so its draw period end can no longer change'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.lock_draw_period_after_draw() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.lock_draw_period_after_draw() TO service_role;

CREATE TRIGGER shows_lock_draw_period_after_draw
  BEFORE UPDATE OF draw_close_date, draw_close_time ON public.shows
  FOR EACH ROW EXECUTE FUNCTION private.lock_draw_period_after_draw();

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
  v_draw_closes timestamptz;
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
    -- MYK9-3091: online draw requests stop when the draw period ends (the earlier of the show's own
    -- draw period end and the entry close). Worded for the exhibitor (55000 is shown as written).
    v_draw_closes := private.show_draw_closes_at(v_show_id);
    IF v_draw_closes IS NOT NULL AND now() >= v_draw_closes THEN
      RAISE EXCEPTION 'The draw period for this show has ended. The secretary runs the draw next; any places left after it are taken in the order received until entries close.'
        USING ERRCODE = '55000';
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
  'MYK9-3045: ask for a place in a random-draw class. No charge, no entry, no wait-list row until the secretary runs the draw. Exhibitors need an open window, an open draw period (MYK9-3091) and online entries; the secretary may key mailed entries until the draw has run, with no exhibitor when the owner has no myK9 account (MYK9-3072).';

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
  v_unplaced integer := 0;
  v_limit integer;
  v_inserted boolean;
  v_waiting_rows integer;
  v_filed uuid[] := ARRAY[]::uuid[];
  v_excess integer;
  v_cut record;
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

  -- MYK9-3073: the show's wait-list size. NULL = no cap. The closing time is not read: drawn leftovers
  -- are the draw period's entries and always get their place in line (MYK9-3091: the draw may now run
  -- before entries close), so it is the size that limits leftovers.
  SELECT s.waitlist_limit INTO v_limit FROM public.shows s WHERE s.id = p_show_id;

  IF v_method <> 'random_draw' THEN
    RAISE EXCEPTION 'This show does not use a random draw' USING ERRCODE = '55000';
  END IF;

  -- Not a draft, cancelled or finished show: offers there would charge for a show that is not happening.
  IF v_show_status IS NULL OR v_show_status NOT IN ('published', 'upcoming') THEN
    RAISE EXCEPTION 'The draw can only run for a published show that has not started' USING ERRCODE = '55000';
  END IF;

  -- MYK9-3091: the draw may run once the draw period has ended (the earlier of the show's draw period end
  -- and the entry close), even while entries are still open; later entries are first received.
  v_closes := private.show_draw_closes_at(p_show_id);
  IF v_closes IS NULL OR pg_catalog.now() < v_closes THEN
    RAISE EXCEPTION 'The draw period is still open: run the draw after it ends' USING ERRCODE = '55000';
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

    v_inserted := NOT FOUND;

    IF v_inserted THEN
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

    IF v_status = 'waitlisted' AND v_inserted THEN
      v_filed := v_filed || v_wl.id;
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

  -- MYK9-3073: the wait-list size, applied AFTER every promotion has been decided, so a dog that wins one
  -- class does not leave a slot taken by its own row. The leftovers this run filed are kept in drawn order and
  -- the last-drawn ones past the size are not filed. Offered rows are winners waiting to pay, not leftovers, so
  -- only 'waiting' rows count. A row that was on the list before the draw stays.
  IF v_limit IS NOT NULL THEN
    SELECT COUNT(*)::integer
    INTO v_waiting_rows
    FROM public.waitlist_entries w
    JOIN public.classes c ON c.id = w.class_id AND c.deleted_at IS NULL
    JOIN public.trials t ON t.id = c.trial_id AND t.deleted_at IS NULL
    WHERE t.show_id = p_show_id
      AND w.status = 'waiting';
    v_excess := v_waiting_rows - v_limit;
    IF v_excess > 0 THEN
      FOR v_cut IN
        SELECT r.id AS request_id, r.waitlist_entry_id
        FROM public.entry_draw_requests r
        WHERE r.draw_run_id = v_run_id
          AND r.status = 'waitlisted'
          AND r.waitlist_entry_id = ANY (v_filed)
        ORDER BY r.draw_position DESC
        LIMIT v_excess
      LOOP
        UPDATE public.entry_draw_requests
        SET status = 'unplaced', waitlist_entry_id = NULL
        WHERE id = v_cut.request_id;
        DELETE FROM public.waitlist_entries WHERE id = v_cut.waitlist_entry_id;
        v_waiting := v_waiting - 1;
        v_unplaced := v_unplaced + 1;
      END LOOP;
    END IF;
  END IF;

  INSERT INTO public.draw_runs (
    id, show_id, seed, run_by, request_count, drawn_in_count, waitlisted_count, void_count, unplaced_count, ordered_request_ids
  )
  VALUES (
    v_run_id, p_show_id, v_seed, (SELECT auth.uid()), v_i, v_drawn, v_waiting, v_void, v_unplaced, v_order
  );

  RETURN pg_catalog.jsonb_build_object(
    'run_id', v_run_id,
    'seed', v_seed,
    'requests', v_i,
    'drawn_in', v_drawn,
    'waitlisted', v_waiting,
    'void', v_void,
    'unplaced', v_unplaced
  );
END;
$$;

COMMENT ON FUNCTION private.run_entry_draw_seeded_inner(uuid, text) IS
  'MYK9-3045, MYK9-3073: the draw body (the wrapper private.run_entry_draw_seeded raises myk9.entry_draw_running around it). MYK9-3072: exhibitors compare with IS DISTINCT FROM (mailed requests may have none). A leftover that the show''s full wait list cannot hold is marked unplaced and not filed. MYK9-3091: runs once the draw period ends (private.show_draw_closes_at), which may be before entries close.';

REVOKE ALL ON FUNCTION private.run_entry_draw_seeded_inner(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.run_entry_draw_seeded_inner(uuid, text) TO service_role;

-- The draw records the draw period it ran under (Codex PR 5303 r2). Just before the draw, the effective end
-- (private.show_draw_closes_at, which may be the entry close) is written into draw_close_date/time, in the
-- show's zone, so a later change to the entry close cannot move the draw period a regenerated premium states;
-- the trigger above then keeps it. The wrapper is otherwise unchanged from 20261215031700. The inner function
-- still checks the caller, the method, the status and the timing, and any refusal rolls this write back.
CREATE OR REPLACE FUNCTION private.run_entry_draw_seeded(p_show_id uuid, p_seed text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_result jsonb;
  v_closes timestamptz;
  v_tz text;
  v_local timestamp;
BEGIN
  -- The show's draw lock first (Codex PR 5303 r3): a draw period change takes it in its trigger, so one
  -- racing the draw either commits before this reads the deadline or waits and is then refused. Held to the
  -- end of the transaction; the draw takes it again (re-entrant).
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('entry_draw:' || p_show_id::text));
  v_closes := private.show_draw_closes_at(p_show_id);
  IF v_closes IS NOT NULL
     AND pg_catalog.now() >= v_closes
     AND NOT EXISTS (SELECT 1 FROM public.draw_runs d WHERE d.show_id = p_show_id) THEN
    SELECT w.tz INTO v_tz FROM private.show_entry_window(p_show_id, NULL, NULL, NULL, NULL) w;
    -- closes_at is the configured minute + 1 (show_entry_window), so the configured minute is one earlier.
    v_local := (v_closes - INTERVAL '1 minute') AT TIME ZONE v_tz;
    UPDATE public.shows s
    SET draw_close_date = (v_local::date)::timestamp AT TIME ZONE 'UTC',
        draw_close_time = v_local::time
    WHERE s.id = p_show_id
      AND (s.draw_close_date IS DISTINCT FROM (v_local::date)::timestamp AT TIME ZONE 'UTC'
           OR s.draw_close_time IS DISTINCT FROM v_local::time);
  END IF;

  PERFORM pg_catalog.set_config('myk9.entry_draw_running', 'on', true);
  v_result := private.run_entry_draw_seeded_inner(p_show_id, p_seed);
  PERFORM pg_catalog.set_config('myk9.entry_draw_running', '', true);
  RETURN v_result;
END;
$$;

COMMENT ON FUNCTION private.run_entry_draw_seeded(uuid, text) IS
  'MYK9-3045: the draw itself (wrapper). Raises myk9.entry_draw_running for the transaction so winners can be promoted into entries before draw_runs is written, then calls the draw. MYK9-3091: first records the effective draw period end on the show, so it stays the one the draw ran under.';

REVOKE ALL ON FUNCTION private.run_entry_draw_seeded(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.run_entry_draw_seeded(uuid, text) TO service_role;

COMMIT;
