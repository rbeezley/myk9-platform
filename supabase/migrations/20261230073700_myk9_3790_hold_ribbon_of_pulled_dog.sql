-- MYK9-3790: hold the ribbon of a dog pulled after it was scored.
--
-- A stale or offline pull can land on a scored dog (MYK9-2010 keeps both). The
-- dog keeps its place in the ranking, so the dogs behind it do not move up, but
-- final_placement is NULL while it is pulled or withdrawn. Putting it back
-- changes check_in_status / entry_status, which already re-runs the ranking
-- (entries_refresh_class_scoring_state).
--
-- recalculate_class_placements is 20261114231900 with the `held` column.

CREATE OR REPLACE FUNCTION public.recalculate_class_placements(
  p_class_ids uuid[],
  p_is_nationals boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_class_id uuid;
  v_timed boolean;
BEGIN
  FOREACH v_class_id IN ARRAY p_class_ids
  LOOP
    -- MYK9-2005: whether this class's discipline is timed (no time, no rank only there).
    SELECT private.trial_type_is_timed(t.trial_type) INTO v_timed
      FROM public.classes c JOIN public.trials t ON t.id = c.trial_id
     WHERE c.id = v_class_id;
    v_timed := coalesce(v_timed, false);

    WITH keyed AS (
      SELECT
        e2.id,
        e2.placement_tiebreak,
        -- MYK9-3790: a pulled or withdrawn dog that holds a score keeps its
        -- place in the order but gets no placement until it is put back.
        coalesce(
          e2.check_in_status = 'pulled' OR e2.entry_status IN ('scratched', 'withdrawn'),
          false
        ) AS held,
        coalesce(
          e2.is_scored = true
            AND e2.result_status = 'qualified'
            -- MYK9-2005: in a timed discipline a null or zero time is never ranked (0 sorts
            -- ahead of every real time). Obedience and Rally have no time.
            AND (NOT v_timed OR e2.search_time_seconds > 0)
            AND e2.deleted_at IS NULL,
          false
        ) AS eligible,
        -- Nationals: most points first. Otherwise (NULL included, as the old
        -- IF/ELSE did): fewest faults first. The other key is NULL for every
        -- row, so it never reorders anything.
        CASE WHEN p_is_nationals THEN e2.points_earned END AS points_key,
        CASE WHEN p_is_nationals IS NOT TRUE THEN e2.total_faults END AS faults_key,
        e2.search_time_seconds AS time_key
      FROM public.entries e2
      WHERE e2.class_id = v_class_id
    ),
    ranked AS (
      SELECT
        k.*,
        CASE WHEN k.eligible THEN
          ROW_NUMBER() OVER (
            PARTITION BY k.eligible
            ORDER BY
              k.points_key DESC NULLS LAST,
              k.faults_key ASC NULLS LAST,
              k.time_key ASC NULLS LAST,
              k.placement_tiebreak ASC NULLS LAST,
              k.id ASC
          )
        END AS row_place,
        CASE WHEN k.eligible THEN
          RANK() OVER (
            PARTITION BY k.eligible
            ORDER BY
              k.points_key DESC NULLS LAST,
              k.faults_key ASC NULLS LAST,
              k.time_key ASC NULLS LAST
          )
        END AS competition_rank,
        count(*) OVER tie_group AS tie_size,
        count(k.placement_tiebreak) OVER tie_group AS tiebreaks_set,
        count(*) OVER (
          PARTITION BY k.eligible, k.points_key, k.faults_key, k.time_key, k.placement_tiebreak
        ) AS same_tiebreak
      FROM keyed k
      WINDOW tie_group AS (PARTITION BY k.eligible, k.points_key, k.faults_key, k.time_key)
    ),
    placed AS (
      SELECT
        r.id,
        -- Ribbon range: the recorded flip order. Below it: the shared rank.
        CASE
          WHEN r.held THEN NULL
          WHEN r.competition_rank <= 4 THEN r.row_place
          ELSE r.competition_rank
        END AS placement,
        CASE
          WHEN NOT r.eligible OR r.tie_size < 2 THEN NULL
          WHEN r.competition_rank > 4 THEN 'shared'
          WHEN r.tiebreaks_set < r.tie_size
               OR bool_or(r.placement_tiebreak IS NOT NULL AND r.same_tiebreak > 1)
                    OVER (PARTITION BY r.eligible, r.points_key, r.faults_key, r.time_key)
            THEN 'unresolved'
        END AS tie
      FROM ranked r
    )
    UPDATE public.entries e
       SET final_placement = p.placement,
           placement_tie = p.tie
      FROM placed p
     WHERE e.id = p.id
       AND (e.final_placement IS DISTINCT FROM p.placement
            OR e.placement_tie IS DISTINCT FROM p.tie);
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.recalculate_class_placements(uuid[], boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recalculate_class_placements(uuid[], boolean) TO service_role;

-- MYK9-3790: a manager may now clear the flag on a SCORED dog too: that is what
-- releases its held ribbon. A scored dog comes back `completed`, whatever the
-- flag overwrote. Otherwise 20261107224700.
CREATE OR REPLACE FUNCTION public.clear_flagged_pull(p_entry_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_club_id uuid;
  v_status text;
BEGIN
  SELECT s.club_id
    INTO v_club_id
    FROM public.entries e
    JOIN public.shows s ON s.id = e.show_id
   WHERE e.id = p_entry_id;

  IF v_club_id IS NULL
     OR NOT (
       public.is_site_admin()
       OR public.is_trial_secretary(v_club_id)
       OR public.is_club_admin(v_club_id)
     ) THEN
    RAISE EXCEPTION 'Not authorized to clear a pull on entry %', p_entry_id
      USING errcode = '42501';
  END IF;

  UPDATE public.entries e
     SET check_in_status = CASE
           WHEN e.is_scored THEN 'completed'
           WHEN e.check_in_status_before_pull IN ('at-gate', 'come-to-gate', 'in-ring')
             THEN 'checked-in'
           WHEN e.check_in_status_before_pull IS NULL
             OR e.check_in_status_before_pull = 'pulled'
             THEN 'no-status'
           ELSE e.check_in_status_before_pull
         END,
         updated_at = now()
   WHERE e.id = p_entry_id
     AND e.check_in_status = 'pulled'
     AND e.entry_status IS DISTINCT FROM 'scratched'
     AND e.deleted_at IS NULL
  RETURNING e.check_in_status INTO v_status;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entry % is no longer flagged pulled', p_entry_id
      USING errcode = 'P0001';
  END IF;

  RETURN v_status;
END;
$$;

COMMENT ON FUNCTION public.clear_flagged_pull(uuid) IS
  'MYK9-1753: a show manager clears a still-entered pulled flag back to the check-in it overwrote (ring states as checked-in; nothing remembered = no-status; a scored dog = completed, MYK9-3790). Returns the restored status.';

REVOKE ALL ON FUNCTION public.clear_flagged_pull(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clear_flagged_pull(uuid) TO authenticated;

-- refresh_class_scoring_state does not rank a class the secretary completed by
-- hand while a dog is still to run, so pulling or putting back a scored dog
-- ranks it here. The recalculation stays the only writer of placements, in both
-- directions.
CREATE OR REPLACE FUNCTION private.entries_rank_on_held_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Only a class that is completed or already shows placements: an unfinished
  -- class is placed when it completes.
  IF EXISTS (
    SELECT 1 FROM public.classes c WHERE c.id = NEW.class_id AND c.status = 'completed'
  ) OR EXISTS (
    SELECT 1 FROM public.entries e
     WHERE e.class_id = NEW.class_id AND e.final_placement IS NOT NULL
  ) THEN
    PERFORM public.recalculate_class_placements(
      ARRAY[NEW.class_id],
      coalesce((SELECT s.is_nationals
                  FROM public.classes c
                  JOIN public.trials t ON t.id = c.trial_id
                  JOIN public.shows s ON s.id = t.show_id
                 WHERE c.id = NEW.class_id), false)
    );
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.entries_rank_on_held_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_entries_rank_on_held_change ON public.entries;
CREATE TRIGGER trg_entries_rank_on_held_change
  AFTER UPDATE OF check_in_status, entry_status ON public.entries
  FOR EACH ROW
  WHEN (NEW.is_scored IS TRUE
        AND NEW.class_id IS NOT NULL
        AND coalesce(OLD.check_in_status = 'pulled' OR OLD.entry_status IN ('scratched', 'withdrawn'), false)
            IS DISTINCT FROM
            coalesce(NEW.check_in_status = 'pulled' OR NEW.entry_status IN ('scratched', 'withdrawn'), false))
  EXECUTE FUNCTION private.entries_rank_on_held_change();

-- A held dog has no placement and can still be in an unresolved tie: the coin
-- flip takes every dog of the tie (set_class_tie_order, MK016). Everything else
-- that loses its placement loses the marker, as before.
DROP TRIGGER IF EXISTS trg_zz_entries_unplaced_clears_tie_marker ON public.entries;
CREATE TRIGGER trg_zz_entries_unplaced_clears_tie_marker
  BEFORE UPDATE ON public.entries
  FOR EACH ROW
  WHEN (NEW.final_placement IS NULL AND NEW.placement_tie IS NOT NULL
        AND NOT coalesce(
          NEW.deleted_at IS NULL
            AND (NEW.check_in_status = 'pulled' OR NEW.entry_status IN ('scratched', 'withdrawn')),
          false
        ))
  EXECUTE FUNCTION private.entries_unplaced_clears_tie_marker();

-- When scoring reopens a class (a late entry, a reset score) the rollup clears
-- placements, which takes the marker off every dog except a held one, so it is
-- dropped here and the next recalculation writes it again. A secretary's own
-- reopen (status_source 'manual') writes no entry, so every marker stays.
CREATE OR REPLACE FUNCTION private.classes_reopened_by_scoring_clears_held_tie()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.entries
     SET placement_tie = NULL
   WHERE class_id = NEW.id
     AND placement_tie IS NOT NULL
     AND final_placement IS NULL;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.classes_reopened_by_scoring_clears_held_tie() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_classes_reopened_by_scoring_clears_held_tie ON public.classes;
CREATE TRIGGER trg_classes_reopened_by_scoring_clears_held_tie
  AFTER UPDATE OF status ON public.classes
  FOR EACH ROW
  WHEN (OLD.status = 'completed'
        AND NEW.status IS DISTINCT FROM 'completed'
        AND NEW.status_source IS DISTINCT FROM 'manual')
  EXECUTE FUNCTION private.classes_reopened_by_scoring_clears_held_tie();

-- Rows placed before this rule: exactly what the next recalculation would write.
UPDATE public.entries
   SET final_placement = NULL
 WHERE final_placement IS NOT NULL
   AND deleted_at IS NULL
   AND (check_in_status = 'pulled' OR entry_status IN ('scratched', 'withdrawn'));
