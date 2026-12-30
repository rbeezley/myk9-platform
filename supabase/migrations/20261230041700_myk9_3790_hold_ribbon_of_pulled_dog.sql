-- MYK9-3790: hold the ribbon of a dog pulled after it was scored.
--
-- A stale or offline pull can land on a scored dog (MYK9-2010 keeps both). The
-- dog keeps its place in the ranking, so the dogs behind it do not move up, but
-- final_placement is NULL while it is pulled or withdrawn. Putting it back
-- changes check_in_status / entry_status, which already re-runs the ranking
-- (entries_refresh_class_scoring_state), so no trigger changes here.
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

-- Rows placed before this rule: exactly what the next recalculation would write.
UPDATE public.entries
   SET final_placement = NULL
 WHERE final_placement IS NOT NULL
   AND deleted_at IS NULL
   AND (check_in_status = 'pulled' OR entry_status IN ('scratched', 'withdrawn'));
