-- MYK9-3045 (PR 1 of 3): the random draw for over-subscribed shows (AKC Scent Work "Entry Method: Random Draw").
--
-- Owner decisions 2026-12-14: the secretary clicks "Run the draw" (never automatic); version 1 stores the seed and
-- the full drawn order (commit-reveal comes later); a show is first-received OR random draw, never both.
-- Plan: docs/plan-entry-draw-lottery.md ("Design lock").
--
-- What this adds:
--   * shows.entry_method: 'first_received' (default, today's behaviour) or 'random_draw'.
--   * public.entry_draw_requests: one row per dog and class an exhibitor asked for during a draw show's entry
--     window. Its own table on purpose: the live wait list and its automatic offers (MYK9-1003) never see a
--     request, so nobody can be offered a spot before the draw. Nothing writes it yet (the intake is PR 2); the
--     draw reads it.
--   * public.draw_runs: the audit record of the one draw a show gets: seed, who ran it, when, counts, and every
--     request id in drawn order. Anyone holding the seed can recompute the order:
--     sha256(seed || ':' || request id), ascending, ties broken by request id.
--   * public.run_entry_draw(p_show_id): show secretaries and site admins only, once entries have closed. The seed is
--     ALWAYS generated on the server: a caller-supplied seed would let a secretary try seeds offline and keep the one
--     that favours chosen entrants. Tests seed through private.run_entry_draw_seeded, which clients cannot reach.
--     It orders ALL the show's requests with one seeded permutation, files each as a wait-list row in that order
--     (so the wait list is in drawn order), then offers the spot with the existing
--     promote_waitlist_entry_internal. That function already refuses a full class ('Class is full') or a full
--     judge-day ('Judge-day capacity is full'); the draw treats those two refusals as "not drawn in" and keeps the
--     row waiting. The draw therefore has NO capacity rule of its own. One permutation for the whole show keeps
--     classes that share a judge-day limit fair to each other. A winner gets a pending-payment entry and the
--     normal payment-link offer; everyone else stays on the wait list in drawn order.
--
-- No foreign keys to shows or classes on purpose: hard_delete_show's reviewed FK manifest refuses (MK615) any
-- unclassified edge into shows/trials/classes, and the draw record must outlive what it describes.
--
-- Access: no client write on either table. Show managers read through manageable_show_ids(). anon is revoked
-- explicitly: this project's default privileges grant anon full CRUD on every new table (MYK9-93).
--
-- Shared-system change: `supabase db push` needs the owner's typed approval naming this migration.
-- Behavioral test: supabase/tests/myk9_3045_entry_draw_test.sql.
-- Rollback: a follow-up migration that drops the function, the two tables and the column.

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.shows
  ADD COLUMN IF NOT EXISTS entry_method text NOT NULL DEFAULT 'first_received';
ALTER TABLE public.shows
  DROP CONSTRAINT IF EXISTS shows_entry_method_check;
ALTER TABLE public.shows
  ADD CONSTRAINT shows_entry_method_check
  CHECK (entry_method IN ('first_received', 'random_draw'));

-- A draw show has no mail-in reservation: mailed requests join the same draw, and a reservation would hold seats back
-- from it (get_judge_day_capacity_live subtracts it). Per-show pick-one, owner decision 2026-06-20 and 2026-12-14.
ALTER TABLE public.shows
  DROP CONSTRAINT IF EXISTS shows_draw_has_no_mail_in_reservation;
ALTER TABLE public.shows
  ADD CONSTRAINT shows_draw_has_no_mail_in_reservation
  CHECK (entry_method = 'first_received' OR COALESCE(mail_in_strategy, 'none') = 'none');

COMMENT ON COLUMN public.shows.entry_method IS
  'MYK9-3045: how entries are accepted. first_received = spots go in the order entries arrive (default). random_draw = entries are collected without a charge and the secretary runs one seeded draw after entries close.';

CREATE TABLE public.entry_draw_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  show_id uuid NOT NULL,
  class_id uuid NOT NULL,
  exhibitor_id uuid NOT NULL REFERENCES public.exhibitor_profiles (id) ON DELETE CASCADE,
  dog_id uuid NOT NULL REFERENCES public.dogs (id),
  handler_id uuid REFERENCES public.people (id),
  handler_name text,
  joined_via text NOT NULL DEFAULT 'online',
  status text NOT NULL DEFAULT 'requested',
  draw_run_id uuid,
  draw_position integer,
  waitlist_entry_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entry_draw_requests_handler_name_length
    CHECK (handler_name IS NULL OR char_length(handler_name) <= 200),
  CONSTRAINT entry_draw_requests_joined_via_check
    CHECK (joined_via IN ('online', 'mail_in')),
  CONSTRAINT entry_draw_requests_status_check
    CHECK (status IN ('requested', 'drawn_in', 'waitlisted', 'void'))
);

COMMENT ON TABLE public.entry_draw_requests IS
  'MYK9-3045: a request to be entered in a random-draw show, one per dog and class. requested until the draw runs; then drawn_in (offered a spot), waitlisted (on the wait list in drawn order) or void (class cancelled or dog deleted).';
COMMENT ON COLUMN public.entry_draw_requests.draw_position IS
  'Place in the drawn order (1 = first). Set by run_entry_draw for every request it processes.';
COMMENT ON COLUMN public.entry_draw_requests.waitlist_entry_id IS
  'The wait-list row the draw filed for this request. No foreign key, as with waitlist_entries.refilled_by_offer_id: it is history.';

CREATE UNIQUE INDEX entry_draw_requests_open_class_dog_key
  ON public.entry_draw_requests (class_id, dog_id)
  WHERE status = 'requested';
CREATE INDEX entry_draw_requests_show_idx ON public.entry_draw_requests (show_id, status);
CREATE INDEX entry_draw_requests_exhibitor_idx ON public.entry_draw_requests (exhibitor_id);
CREATE INDEX entry_draw_requests_dog_idx ON public.entry_draw_requests (dog_id);
CREATE INDEX entry_draw_requests_handler_idx ON public.entry_draw_requests (handler_id) WHERE handler_id IS NOT NULL;

CREATE TABLE public.draw_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  show_id uuid NOT NULL,
  seed text NOT NULL,
  run_by uuid,
  run_at timestamptz NOT NULL DEFAULT now(),
  request_count integer NOT NULL,
  drawn_in_count integer NOT NULL,
  waitlisted_count integer NOT NULL,
  void_count integer NOT NULL,
  ordered_request_ids jsonb NOT NULL,
  CONSTRAINT draw_runs_one_per_show UNIQUE (show_id)
);

COMMENT ON TABLE public.draw_runs IS
  'MYK9-3045: the audit record of a show''s one random draw. ordered_request_ids is every request id in drawn order; the order is sha256(seed || '':'' || request id) ascending, ties by id. Kept for the life of the show''s records.';

ALTER TABLE public.entry_draw_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entry_draw_requests FORCE ROW LEVEL SECURITY;
ALTER TABLE public.draw_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.draw_runs FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.entry_draw_requests FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.draw_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.entry_draw_requests TO authenticated;
GRANT SELECT ON public.draw_runs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.entry_draw_requests TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.draw_runs TO service_role;

CREATE POLICY entry_draw_requests_manager_select ON public.entry_draw_requests
  FOR SELECT TO authenticated
  USING (show_id IN (SELECT public.manageable_show_ids()));
CREATE POLICY draw_runs_manager_select ON public.draw_runs
  FOR SELECT TO authenticated
  USING (show_id IN (SELECT public.manageable_show_ids()));

-- The person-merge column map (MYK9-2883) must name every column that points at a person, sign-in or exhibitor profile.
INSERT INTO private.person_merge_column_map (table_name, column_name, refers_to, rule, note) VALUES
  ('entry_draw_requests', 'handler_id', 'person', 'moves', ''),
  ('entry_draw_requests', 'exhibitor_id', 'exhibitor_profile', 'moves', 'to the kept exhibitor profile'),
  ('draw_runs', 'run_by', 'sign_in', 'stays', 'history')
ON CONFLICT (table_name, column_name) DO NOTHING;

-- The ONE rule for "this class can still take a drawn-in entry", kept in one place so the draw never grows a second,
-- slightly different eligibility test. Mirrors add_to_waitlist's refusals (MYK9-2692): the class and its trial are live,
-- belong to this show, have not been cancelled, started or finished (a class in setup has not started), and no dog in the class is in the ring or scored
-- (classes.status lags, so a dog in the ring or a score means the class has started).
CREATE OR REPLACE FUNCTION private.entry_draw_class_enterable(p_class_id uuid, p_show_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.classes c
    JOIN public.trials t ON t.id = c.trial_id
    WHERE c.id = p_class_id
      AND t.show_id = p_show_id
      AND t.deleted_at IS NULL
      AND t.status = 'upcoming'
      AND c.deleted_at IS NULL
      AND c.status IN ('upcoming', 'setup')
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.entries e
    WHERE e.class_id = p_class_id
      AND e.deleted_at IS NULL
      AND (e.is_in_ring IS TRUE OR e.is_scored IS TRUE)
  );
$$;

COMMENT ON FUNCTION private.entry_draw_class_enterable(uuid, uuid) IS
  'MYK9-3045: true when the class (and its trial) belong to the show and are live and not cancelled, started or finished, with no dog in the ring or scored. The draw''s only eligibility rule.';

REVOKE ALL ON FUNCTION private.entry_draw_class_enterable(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.entry_draw_class_enterable(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION private.run_entry_draw_seeded(p_show_id uuid, p_seed text DEFAULT NULL)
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
    IF NOT private.entry_draw_class_enterable(v_req.class_id, p_show_id)
       OR NOT EXISTS (
         SELECT 1 FROM public.dogs d WHERE d.id = v_req.dog_id AND d.deleted_at IS NULL
       ) THEN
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
    IF FOUND AND v_wl.exhibitor_id <> v_req.exhibitor_id THEN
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

COMMENT ON FUNCTION private.run_entry_draw_seeded(uuid, text) IS
  'MYK9-3045: the draw itself. Show secretaries and site admins only, after entries close, once per show. p_seed exists for tests and audits; clients reach it only through public.run_entry_draw, which always generates the seed on the server.';

REVOKE ALL ON FUNCTION private.run_entry_draw_seeded(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.run_entry_draw_seeded(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.run_entry_draw(p_show_id uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.run_entry_draw_seeded(p_show_id, NULL);
$$;

COMMENT ON FUNCTION public.run_entry_draw(uuid) IS
  'MYK9-3045: runs the show''s one random draw, after entries close. Show secretaries and site admins only. The seed is always generated on the server and stored in draw_runs. Orders every request with a seeded permutation, files each as a wait-list row in that order, and offers a spot where promote_waitlist_entry_internal allows it (it refuses a full class or judge-day).';

REVOKE ALL ON FUNCTION public.run_entry_draw(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.run_entry_draw(uuid) TO authenticated, service_role;

COMMIT;
