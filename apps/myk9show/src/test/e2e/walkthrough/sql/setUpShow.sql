-- Walkthrough clip 1 (set up a show): removes the show the clip creates, with its trials,
-- classes and every row that points at it, so the clip can run again on the same database.
-- Idempotent. Throwaway databases only (the runner refuses any non-local database URL).
BEGIN;
SET LOCAL session_replication_role = replica;
CREATE TEMP TABLE _clip_shows ON COMMIT DROP AS
  SELECT id FROM public.shows WHERE name = 'Prairie Winds Scent Work Trial';
CREATE TEMP TABLE _clip_trials ON COMMIT DROP AS
  SELECT id FROM public.trials WHERE show_id IN (SELECT id FROM _clip_shows);
DELETE FROM public.classes WHERE trial_id IN (SELECT id FROM _clip_trials);
DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.table_name
    FROM information_schema.columns c
    JOIN information_schema.tables tb
      ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name
    WHERE c.table_schema = 'public' AND c.column_name = 'show_id' AND c.data_type = 'uuid'
      AND tb.table_type = 'BASE TABLE' AND c.table_name <> 'trials'
  LOOP
    EXECUTE format('DELETE FROM public.%I WHERE show_id IN (SELECT id FROM _clip_shows)', t.table_name);
  END LOOP;
END $$;
DELETE FROM public.trials WHERE id IN (SELECT id FROM _clip_trials);
DELETE FROM public.shows WHERE id IN (SELECT id FROM _clip_shows);
COMMIT;
