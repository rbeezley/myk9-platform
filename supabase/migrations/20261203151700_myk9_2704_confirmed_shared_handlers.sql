-- =============================================================================
-- MYK9-2704: "These dogs share a handler" confirmation for the Finish list's handler line.
-- One person may handle two dogs in a class, so the secretary needs a way to say "that is right"
-- and clear the line for those dogs. The answer is stored with the show's other staff-only close
-- notes (show_close_notes, MYK9-1945): one jsonb array of text signatures per show, each the sorted
-- entry ids of one confirmed group. A group that changes (a dog added, a handler changed) has a new
-- signature, so it is counted again until the secretary confirms the new group.
--
-- No new table, policy or grant: show_close_notes already grants SELECT, INSERT, UPDATE to
-- authenticated and its RLS limits every row to the show's staff; a new column inherits both.
-- Online-only like the rest of the table.
--
-- Rollback: ALTER TABLE public.show_close_notes DROP COLUMN confirmed_shared_handlers;
-- =============================================================================

BEGIN;

ALTER TABLE public.show_close_notes
  ADD COLUMN confirmed_shared_handlers jsonb,
  ADD CONSTRAINT show_close_notes_confirmed_shared_handlers_array_check
    CHECK (confirmed_shared_handlers IS NULL OR jsonb_typeof(confirmed_shared_handlers) = 'array');

COMMENT ON COLUMN public.show_close_notes.confirmed_shared_handlers IS
  'MYK9-2704: a jsonb array of text signatures (sorted entry ids joined by a comma), one per group of dogs the secretary confirmed share one handler. NULL when nothing was confirmed.';

COMMIT;
