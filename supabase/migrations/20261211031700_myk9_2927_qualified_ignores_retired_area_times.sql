-- MYK9-2927: a Qualified correction is not refused for a retired area's time.
--
-- entries_refuse_invalid_qualified checked area 1..3 against the class's limits. A saved run keeps
-- its area 2 time when the class later drops from two areas to one (the sheet carries it through a
-- correction), so a correction to area 1 was refused for a time that was valid when it was run.
-- A retired area's time (area N above num_areas) is exempt only while it is unchanged from the saved
-- row, so a new or changed retired time (a stale sheet's first score) is still checked. The one-area
-- "total follows area 1" mirror is skipped when the row keeps a retired time, so a total-only edit
-- from an older device cannot move the whole run into area 1 beside a retained area 2.
-- The total and the active areas are validated as before.
-- Replaces the function of 20261114231900_myk9_2005_qualified_needs_a_valid_time.sql; the
-- trigger and grants are unchanged.

CREATE OR REPLACE FUNCTION private.entries_refuse_invalid_qualified()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_class public.classes%ROWTYPE;
  v_times numeric[];
  v_limits numeric[];
  v_area integer;
  v_limit numeric;
  v_areas integer;
  v_trial_type text;
BEGIN
  IF NEW.result_status IS DISTINCT FROM 'qualified'
     OR coalesce((SELECT auth.jwt()) ->> 'role', '') NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.result_status IS NOT DISTINCT FROM NEW.result_status
     AND OLD.class_id IS NOT DISTINCT FROM NEW.class_id
     AND OLD.search_time_seconds IS NOT DISTINCT FROM NEW.search_time_seconds
     AND OLD.area1_time_seconds IS NOT DISTINCT FROM NEW.area1_time_seconds
     AND OLD.area2_time_seconds IS NOT DISTINCT FROM NEW.area2_time_seconds
     AND OLD.area3_time_seconds IS NOT DISTINCT FROM NEW.area3_time_seconds THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_class FROM public.classes c WHERE c.id = NEW.class_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  -- Untimed disciplines (Obedience, Rally) never carry a time.
  SELECT t.trial_type INTO v_trial_type FROM public.trials t WHERE t.id = v_class.trial_id;
  IF NOT private.trial_type_is_timed(v_trial_type) THEN
    RETURN NEW;
  END IF;

  IF coalesce(NEW.search_time_seconds, 0) <= 0 THEN
    RAISE EXCEPTION 'A Qualified needs a time. Add the time, or change the result to NQ.'
      USING ERRCODE = '23514', HINT = 'qualified_needs_time';
  END IF;

  v_areas := greatest(1, least(coalesce(v_class.num_areas, 1), 3));
  -- The area columns default to 0, so 0 reads as blank, like null.
  -- An area with no limit of its own uses area 1's; 0 means no limit.
  v_limits := ARRAY[
    nullif(v_class.time_limit_seconds, 0),
    coalesce(nullif(v_class.time_limit_area2_seconds, 0), nullif(v_class.time_limit_seconds, 0)),
    coalesce(nullif(v_class.time_limit_area3_seconds, 0), nullif(v_class.time_limit_seconds, 0))
  ];

  -- A one-area class has one time: the total and area 1 are the same value. When the total is
  -- written and area 1 is blank or was left as it was (a paper correction, an older device),
  -- area 1 follows it, so a stale area time is never stored or checked. The check below then
  -- reads that one value. A multi-area class is left alone.
  IF v_areas = 1
     AND nullif(NEW.area2_time_seconds, 0) IS NULL
     AND nullif(NEW.area3_time_seconds, 0) IS NULL
     AND (nullif(NEW.area1_time_seconds, 0) IS NULL
          OR (TG_OP = 'UPDATE'
              AND NEW.search_time_seconds IS DISTINCT FROM OLD.search_time_seconds
              AND NEW.area1_time_seconds IS NOT DISTINCT FROM OLD.area1_time_seconds)) THEN
    NEW.area1_time_seconds := NEW.search_time_seconds;
  END IF;
  v_times := ARRAY[
    nullif(NEW.area1_time_seconds, 0), nullif(NEW.area2_time_seconds, 0), nullif(NEW.area3_time_seconds, 0)
  ];

  -- MYK9-2927: an area the class no longer has (a flexible class changed from 2 areas to 1 after the
  -- dog ran) keeps its saved time without a check, but only while that time is unchanged from the
  -- saved row. A new or changed time there is still held to the limit.
  FOR v_area IN 1 .. 3 LOOP
    IF v_area > v_areas AND TG_OP = 'UPDATE' AND nullif(v_times[v_area], 0) IS NOT NULL AND
       v_times[v_area] IS NOT DISTINCT FROM nullif(
         CASE v_area WHEN 2 THEN OLD.area2_time_seconds ELSE OLD.area3_time_seconds END, 0) THEN
      CONTINUE;
    END IF;
    v_limit := v_limits[v_area];
    IF v_times[v_area] IS NOT NULL AND v_limit IS NOT NULL AND v_times[v_area] > v_limit THEN
      RAISE EXCEPTION '% is over the % limit. Fix the time, or change the result to NQ.',
        CASE WHEN v_areas > 1 THEN 'Area ' || v_area || ' time ' ELSE '' END
          || private.qualified_time_label(v_times[v_area]),
        private.qualified_time_label(v_limit)
        USING ERRCODE = '23514', HINT = 'qualified_over_time_limit';
    END IF;
  END LOOP;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.entries_refuse_invalid_qualified() FROM PUBLIC, anon, authenticated, service_role;
