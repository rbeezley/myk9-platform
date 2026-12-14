-- MYK9-3017: one "what changed?" request per sync pass.
--
-- Plan: docs/plan-one-request-sync.md. A steady sync pass sends one delta read per replicated
-- table, and on a quiet pass almost all of them return nothing. This function answers, for each
-- table the device names, whether any row THE CALLER CAN READ has moved after the device's
-- watermark. The device then reads only the tables that moved.
--
-- SECURITY INVOKER on purpose: every EXISTS runs under the table's own RLS policy, the same policy
-- the delta read uses. The answer is "a row you can already read has updated_at after T", which the
-- caller could learn by running the delta read. No ids, no counts, nothing about rows the caller
-- cannot see, and no access rule restated here that could drift from the policies.
--
-- Input:  {"dogs": "<timestamptz>", "classes": "<timestamptz>", ...}
-- Output: {"server_now": "<now()>", "changed": {"dogs": false, "classes": true, ...}}
--   * Only the ten known table names below are answered; any other key is left out, and the
--     client treats a missing key as "changed".
--   * A watermark that is not a string, or does not parse as a timestamptz, answers true.
--   * Watermarks are compared at millisecond resolution, rounded up, as in
--     entry_results_changed_since (MYK9-1369): a JS client carries them as epoch milliseconds, so
--     the row that set the watermark (microseconds truncated) must not read as newer forever.
--
-- Rollback: DROP FUNCTION public.replication_changes_since(jsonb); (new function, no previous
-- definition). The client falls back to per-table reads when the call fails.

CREATE OR REPLACE FUNCTION public.replication_changes_since(p_watermarks jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_changed jsonb := '{}'::jsonb;
  v_key text;
  v_value jsonb;
  v_text text;
  v_since timestamptz;
  v_hit boolean;
BEGIN
  IF p_watermarks IS NULL OR pg_catalog.jsonb_typeof(p_watermarks) <> 'object' THEN
    RETURN pg_catalog.jsonb_build_object('server_now', pg_catalog.now(), 'changed', v_changed);
  END IF;

  FOR v_key, v_value IN SELECT e.key, e.value FROM pg_catalog.jsonb_each(p_watermarks) AS e LOOP
    CONTINUE WHEN v_key NOT IN (
      'shows', 'trials', 'classes', 'dogs', 'dog_registrations', 'clubs',
      'judge_assignments', 'armbands', 'waitlist_entries', 'paperwork_prints'
    );

    v_since := NULL;
    IF pg_catalog.jsonb_typeof(v_value) = 'string' THEN
      v_text := v_value #>> '{}';
      IF pg_catalog.pg_input_is_valid(v_text, 'timestamptz') THEN
        v_since := pg_catalog.date_trunc('milliseconds', v_text::timestamptz)
          + interval '1 millisecond';
      END IF;
    END IF;

    IF v_since IS NULL OR NOT pg_catalog.isfinite(v_since) THEN
      v_hit := true;
    ELSE
      -- One fixed query per table (no dynamic SQL), each under the caller's RLS.
      v_hit := CASE v_key
        WHEN 'shows' THEN EXISTS (SELECT 1 FROM public.shows t WHERE t.updated_at >= v_since)
        WHEN 'trials' THEN EXISTS (SELECT 1 FROM public.trials t WHERE t.updated_at >= v_since)
        WHEN 'classes' THEN EXISTS (SELECT 1 FROM public.classes t WHERE t.updated_at >= v_since)
        WHEN 'dogs' THEN EXISTS (SELECT 1 FROM public.dogs t WHERE t.updated_at >= v_since)
        WHEN 'dog_registrations' THEN
          EXISTS (SELECT 1 FROM public.dog_registrations t WHERE t.updated_at >= v_since)
        WHEN 'clubs' THEN EXISTS (SELECT 1 FROM public.clubs t WHERE t.updated_at >= v_since)
        WHEN 'judge_assignments' THEN
          EXISTS (SELECT 1 FROM public.judge_assignments t WHERE t.updated_at >= v_since)
        WHEN 'armbands' THEN EXISTS (SELECT 1 FROM public.armbands t WHERE t.updated_at >= v_since)
        WHEN 'waitlist_entries' THEN
          EXISTS (SELECT 1 FROM public.waitlist_entries t WHERE t.updated_at >= v_since)
        WHEN 'paperwork_prints' THEN
          EXISTS (SELECT 1 FROM public.paperwork_prints t WHERE t.updated_at >= v_since)
        ELSE true
      END;
    END IF;

    v_changed := v_changed || pg_catalog.jsonb_build_object(v_key, v_hit);
  END LOOP;

  RETURN pg_catalog.jsonb_build_object('server_now', pg_catalog.now(), 'changed', v_changed);
END;
$$;

COMMENT ON FUNCTION public.replication_changes_since(jsonb) IS
  'MYK9-3017: per replicated table, whether a row the caller can read (RLS applies: SECURITY '
  'INVOKER) moved after the device''s watermark. A boolean per table, never ids or counts.';

REVOKE ALL ON FUNCTION public.replication_changes_since(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replication_changes_since(jsonb) TO authenticated, service_role;
