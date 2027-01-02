-- MYK9-3915: optional search details on a training session (hides, finds,
-- false alerts, conditions). The shape is per sport and owned by the app, so it
-- is one JSON object. Table grants and the owner-only RLS policies from 041 and
-- 20260724120000 cover the new column.

ALTER TABLE public.training_journal_entries
  ADD COLUMN details jsonb;

ALTER TABLE public.training_journal_entries
  ADD CONSTRAINT training_journal_entries_details_object
  CHECK (details IS NULL OR (jsonb_typeof(details) = 'object' AND pg_column_size(details) <= 4096));
