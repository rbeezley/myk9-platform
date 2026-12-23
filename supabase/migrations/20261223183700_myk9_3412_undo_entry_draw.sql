-- MYK9-3412 (PR 2 of 2): undo a random draw once, and run the draw only against the list the secretary checked.
--
-- Owner decision 2026-12-23: the draw can be undone ONCE, within 48 hours after it was run, only when it held no
-- online entry, no money is recorded for the show and nothing has changed since, with a written reason. The first
-- draw stays on record. Undo puts the entries back to waiting so the secretary can fix the list and run again.
--
--   * public.draw_run_undos: the undone run, copied whole from draw_runs, with who undid it, when and why.
--     The run row then leaves draw_runs, so every existing "has the draw run?" rule (entry admission, the draw
--     period lock, the intake, the draw itself) answers "no" without being rewritten. UNIQUE (show_id) is the
--     "once". No foreign keys to shows: hard_delete_show's reviewed FK manifest refuses unclassified edges.
--   * private.entry_draw_undo_blocker(show): the ONE rule for whether a draw can be undone, as the sentence the
--     secretary reads; NULL means it can. Both the status read and the undo use it.
--   * public.show_entry_phase(show): also says when "first received" could still be undone.
--   * public.entry_draw_undo_status(show), public.undo_entry_draw(show, reason): show secretaries and site admins.
--   * public.run_entry_draw(show, expected request ids): refuses when the waiting entries differ from the list the
--     secretary ticked. NULL (the default) skips the check, so a client that predates this migration still works.
--
-- The draw sends nothing for a mailed entry, and neither does undo: offers leave as deleted entries
-- ('promotion-expired', which queues no email) and their wait-list rows are removed.
--
-- Shared-system change: `supabase db push` needs the owner's typed approval naming this migration.
-- Behavioral test: supabase/tests/myk9_3412_undo_entry_draw_test.sql.

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TABLE public.draw_run_undos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  show_id uuid NOT NULL,
  run_id uuid NOT NULL,
  seed text NOT NULL,
  run_by uuid,
  run_at timestamptz NOT NULL,
  request_count integer NOT NULL,
  drawn_in_count integer NOT NULL,
  waitlisted_count integer NOT NULL,
  void_count integer NOT NULL,
  unplaced_count integer NOT NULL,
  ordered_request_ids jsonb NOT NULL,
  undone_by uuid,
  undone_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL,
  CONSTRAINT draw_run_undos_one_per_show UNIQUE (show_id),
  CONSTRAINT draw_run_undos_reason_length CHECK (char_length(btrim(reason)) BETWEEN 1 AND 500)
);

COMMENT ON TABLE public.draw_run_undos IS
  'MYK9-3412: a random draw that was undone: the run as draw_runs held it, plus who undid it, when and why. At most one per show.';

ALTER TABLE public.draw_run_undos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.draw_run_undos FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.draw_run_undos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.draw_run_undos TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.draw_run_undos TO service_role;

CREATE POLICY draw_run_undos_manager_select ON public.draw_run_undos
  FOR SELECT TO authenticated
  USING (show_id IN (SELECT public.manageable_show_ids()));

INSERT INTO private.person_merge_column_map (table_name, column_name, refers_to, rule, note) VALUES
  ('draw_run_undos', 'run_by', 'sign_in', 'stays', 'history'),
  ('draw_run_undos', 'undone_by', 'sign_in', 'stays', 'history')
ON CONFLICT (table_name, column_name) DO NOTHING;

-- "Nothing has changed since the draw" is judged against what the draw itself leaves behind: each drawn-in
-- request has its offered wait-list row and that row's unpaid pending entry, each waiting request its waiting
-- row, and the show has no other live entry and no other wait-list row made since. Rows the draw made share its
-- transaction time (created_at = run_at); a row that was on the list before the draw cannot be put back, so it
-- also refuses. A mailed wait-list offer is never expired or auto-offered, so a paper-only show does not change
-- on its own.
CREATE FUNCTION private.entry_draw_undo_blocker(p_show_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_run public.draw_runs%ROWTYPE;
  v_status text;
  c_changed constant text := 'Entries have changed since the draw, so it cannot be undone.';
BEGIN
  SELECT * INTO v_run FROM public.draw_runs d WHERE d.show_id = p_show_id;
  IF NOT FOUND THEN
    RETURN 'The draw for this show has not been run.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.draw_run_undos u WHERE u.show_id = p_show_id) THEN
    RETURN 'A draw can be undone only once, and this show has already undone one.';
  END IF;
  IF pg_catalog.now() > v_run.run_at + INTERVAL '48 hours' THEN
    RETURN 'A draw can be undone only within 48 hours of running it.';
  END IF;

  SELECT s.status INTO v_status FROM public.shows s WHERE s.id = p_show_id AND s.deleted_at IS NULL;
  IF v_status IS NULL OR v_status NOT IN ('published', 'upcoming') THEN
    RETURN 'The draw can only be undone for a published show that has not started.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.entry_draw_requests r
    WHERE r.draw_run_id = v_run.id AND r.joined_via = 'online'
  ) THEN
    RETURN 'This draw included online entries, so it cannot be undone.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.enrollments en
    WHERE en.show_id = p_show_id
      AND (COALESCE(en.paid_amount, 0) <> 0
        OR COALESCE(en.refund_amount, 0) <> 0
        OR COALESCE(en.card_covered_cents, 0) <> 0)
  ) THEN
    RETURN 'Money has been recorded for this show, so the draw cannot be undone.';
  END IF;

  -- A live cart could be paid after the undo closed admission again, and fulfilment would refuse the entry
  -- after the money was taken. The rule guard_entry_method_change already applies.
  IF EXISTS (
    SELECT 1 FROM public.entry_carts k WHERE k.show_id = p_show_id AND k.status IN ('active', 'fulfilling')
  ) THEN
    RETURN 'An exhibitor has an open cart for this show, so the draw cannot be undone.';
  END IF;

  -- Every placed request is still as the draw left it.
  IF EXISTS (
    SELECT 1
    FROM public.entry_draw_requests r
    LEFT JOIN public.waitlist_entries w ON w.id = r.waitlist_entry_id
    LEFT JOIN public.entries e ON e.id = w.promoted_entry_id
    WHERE r.draw_run_id = v_run.id
      AND r.status IN ('drawn_in', 'waitlisted')
      AND (w.id IS NULL
        OR w.created_at IS DISTINCT FROM v_run.run_at
        OR w.status <> CASE r.status WHEN 'drawn_in' THEN 'offered' ELSE 'waiting' END
        OR (r.status = 'drawn_in' AND (
              e.id IS NULL
              OR e.deleted_at IS NOT NULL
              OR e.entry_status <> 'pending-payment'
              OR e.payment_status = 'paid'
              OR e.is_scored IS TRUE
              OR e.is_in_ring IS TRUE)))
  ) THEN
    RETURN c_changed;
  END IF;

  -- No live entry but the draw's own.
  IF EXISTS (
    SELECT 1
    FROM public.entries e
    LEFT JOIN public.classes c ON c.id = e.class_id
    LEFT JOIN public.trials t ON t.id = c.trial_id
    WHERE COALESCE(e.show_id, t.show_id) = p_show_id
      AND e.deleted_at IS NULL
      AND NOT EXISTS (
        SELECT 1
        FROM public.entry_draw_requests r
        JOIN public.waitlist_entries w ON w.id = r.waitlist_entry_id
        WHERE r.draw_run_id = v_run.id AND w.promoted_entry_id = e.id
      )
  ) THEN
    RETURN c_changed;
  END IF;

  -- No wait-list row made since the draw.
  IF EXISTS (
    SELECT 1
    FROM public.waitlist_entries w
    JOIN public.classes c ON c.id = w.class_id
    JOIN public.trials t ON t.id = c.trial_id
    WHERE t.show_id = p_show_id
      AND w.created_at >= v_run.run_at
      AND NOT EXISTS (
        SELECT 1 FROM public.entry_draw_requests r
        WHERE r.draw_run_id = v_run.id AND r.waitlist_entry_id = w.id
      )
  ) THEN
    RETURN c_changed;
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.entry_draw_undo_blocker(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.entry_draw_undo_blocker(uuid) TO service_role;

CREATE FUNCTION public.entry_draw_undo_status(p_show_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (public.is_show_secretary(p_show_id) OR public.is_site_admin()) THEN
    RAISE EXCEPTION 'Only the show secretary can undo the draw' USING ERRCODE = '42501';
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'blocker', private.entry_draw_undo_blocker(p_show_id),
    'until', (SELECT d.run_at + INTERVAL '48 hours' FROM public.draw_runs d WHERE d.show_id = p_show_id),
    'undone', (
      SELECT pg_catalog.jsonb_build_object('run_at', u.run_at, 'undone_at', u.undone_at, 'reason', u.reason)
      FROM public.draw_run_undos u WHERE u.show_id = p_show_id
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.entry_draw_undo_status(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.entry_draw_undo_status(uuid) TO authenticated, service_role;

-- A desk device remembers "first received" so it can key entries offline. A draw that can still be undone
-- makes that answer temporary, so the phase says so in the same read: 'first_received_reversible'. A client that
-- predates this treats it as first received, as before. A draw with an online entry is never undone, so it is
-- plain 'first_received' at once. Money or a cart can block an undo for now, so they do not change the answer.
CREATE OR REPLACE FUNCTION public.show_entry_phase(p_show_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM public.shows s WHERE s.id = p_show_id AND s.entry_method = 'random_draw')
         AND NOT EXISTS (SELECT 1 FROM public.draw_runs d WHERE d.show_id = p_show_id)
      THEN 'random_draw'
    WHEN EXISTS (
           SELECT 1 FROM public.draw_runs d
           WHERE d.show_id = p_show_id
             AND pg_catalog.now() <= d.run_at + INTERVAL '48 hours'
             AND NOT EXISTS (SELECT 1 FROM public.draw_run_undos u WHERE u.show_id = d.show_id)
             AND NOT EXISTS (
               SELECT 1 FROM public.entry_draw_requests r
               WHERE r.draw_run_id = d.id AND r.joined_via = 'online'
             )
         )
      THEN 'first_received_reversible'
    ELSE 'first_received'
  END;
$$;

COMMENT ON FUNCTION public.show_entry_phase(uuid) IS
  'MYK9-3045: random_draw while a draw show has not run its draw, first_received otherwise. MYK9-3412: first_received_reversible while that draw could still be undone.';

REVOKE ALL ON FUNCTION public.show_entry_phase(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.show_entry_phase(uuid) TO authenticated, service_role;

CREATE FUNCTION public.undo_entry_draw(p_show_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_run public.draw_runs%ROWTYPE;
  v_reason text := pg_catalog.btrim(COALESCE(p_reason, ''));
  v_blocker text;
  v_entry_ids uuid[];
  v_row_ids uuid[];
  v_restored integer;
BEGIN
  IF NOT (public.is_show_secretary(p_show_id) OR public.is_site_admin()) THEN
    RAISE EXCEPTION 'Only the show secretary can undo the draw' USING ERRCODE = '42501';
  END IF;
  IF pg_catalog.char_length(v_reason) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Say why the draw is being undone, in 500 characters or fewer.' USING ERRCODE = '22023';
  END IF;

  -- The draw's locks, in the draw's order.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('entry_draw:' || p_show_id::text));
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('showcapacity:' || p_show_id::text));

  -- Then the rows, in the order a withdrawal takes them (wait-list row, entry, form), so a check recorded or
  -- an offer closed at the same moment is seen by the rule below.
  PERFORM 1 FROM public.waitlist_entries w
  WHERE w.id IN (SELECT r.waitlist_entry_id FROM public.entry_draw_requests r
                  WHERE r.show_id = p_show_id AND r.draw_run_id IS NOT NULL)
  FOR UPDATE;
  PERFORM 1 FROM public.entries e WHERE e.show_id = p_show_id FOR UPDATE;
  PERFORM 1 FROM public.enrollments en WHERE en.show_id = p_show_id FOR UPDATE;

  v_blocker := private.entry_draw_undo_blocker(p_show_id);
  IF v_blocker IS NOT NULL THEN
    RAISE EXCEPTION '%', v_blocker USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_run FROM public.draw_runs d WHERE d.show_id = p_show_id FOR UPDATE;

  SELECT COALESCE(pg_catalog.array_agg(w.id), ARRAY[]::uuid[]),
         COALESCE(pg_catalog.array_agg(w.promoted_entry_id) FILTER (WHERE w.promoted_entry_id IS NOT NULL), ARRAY[]::uuid[])
  INTO v_row_ids, v_entry_ids
  FROM public.entry_draw_requests r
  JOIN public.waitlist_entries w ON w.id = r.waitlist_entry_id
  WHERE r.draw_run_id = v_run.id;

  INSERT INTO public.draw_run_undos (
    show_id, run_id, seed, run_by, run_at, request_count, drawn_in_count, waitlisted_count, void_count,
    unplaced_count, ordered_request_ids, undone_by, reason
  )
  VALUES (
    v_run.show_id, v_run.id, v_run.seed, v_run.run_by, v_run.run_at, v_run.request_count, v_run.drawn_in_count,
    v_run.waitlisted_count, v_run.void_count, v_run.unplaced_count, v_run.ordered_request_ids,
    (SELECT auth.uid()), v_reason
  );

  UPDATE public.entry_draw_requests
  SET status = 'requested', draw_run_id = NULL, draw_position = NULL, waitlist_entry_id = NULL
  WHERE draw_run_id = v_run.id;
  GET DIAGNOSTICS v_restored = ROW_COUNT;

  DELETE FROM public.waitlist_entries WHERE id = ANY (v_row_ids);

  -- As a withdrawn mailed offer ends (MYK9-3406), and deleted, so the dog can be drawn into the class again.
  UPDATE public.entries
  SET entry_status = 'promotion-expired',
      entry_fee = NULL,
      registration_id = NULL,
      deleted_at = pg_catalog.now(),
      deleted_by = (SELECT auth.uid()),
      updated_at = pg_catalog.now()
  WHERE id = ANY (v_entry_ids);

  DELETE FROM public.draw_runs WHERE id = v_run.id;

  RETURN pg_catalog.jsonb_build_object('restored', v_restored);
END;
$$;

COMMENT ON FUNCTION public.undo_entry_draw(uuid, text) IS
  'MYK9-3412: undoes a show''s random draw once, within 48 hours, for a paper-only draw with no money and no later change (private.entry_draw_undo_blocker). Keeps the run in draw_run_undos.';

REVOKE ALL ON FUNCTION public.undo_entry_draw(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.undo_entry_draw(uuid, text) TO authenticated, service_role;

-- A second parameter needs a new function: a defaulted overload beside the old one would be ambiguous.
DROP FUNCTION public.run_entry_draw(uuid);

CREATE FUNCTION public.run_entry_draw(p_show_id uuid, p_expected_request_ids uuid[] DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_expected_request_ids IS NOT NULL
     AND (public.is_show_secretary(p_show_id) OR public.is_site_admin()) THEN
    -- The draw lock first, which a new request also takes, so the list cannot grow before the draw reads it.
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('entry_draw:' || p_show_id::text));
    PERFORM 1 FROM public.entry_draw_requests r
    WHERE r.show_id = p_show_id AND r.status = 'requested'
    FOR UPDATE;
    IF NOT EXISTS (SELECT 1 FROM public.draw_runs d WHERE d.show_id = p_show_id)
       AND ARRAY(SELECT r.id FROM public.entry_draw_requests r
                  WHERE r.show_id = p_show_id AND r.status = 'requested' ORDER BY r.id)
           IS DISTINCT FROM ARRAY(SELECT DISTINCT x FROM pg_catalog.unnest(p_expected_request_ids) x ORDER BY x) THEN
      RAISE EXCEPTION 'The entries changed since you checked the list. Check it again.' USING ERRCODE = '55000';
    END IF;
  END IF;
  RETURN private.run_entry_draw_seeded(p_show_id, NULL);
END;
$$;

COMMENT ON FUNCTION public.run_entry_draw(uuid, uuid[]) IS
  'MYK9-3045: runs the show''s random draw, after the draw period ends. Show secretaries and site admins only. The seed is always generated on the server and stored in draw_runs. MYK9-3412: with p_expected_request_ids, refuses when the waiting entries differ from that list.';

REVOKE ALL ON FUNCTION public.run_entry_draw(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_entry_draw(uuid, uuid[]) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
