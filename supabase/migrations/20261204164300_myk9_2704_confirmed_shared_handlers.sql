-- =============================================================================
-- MYK9-2704: "These dogs share a handler" confirmation for the Finish list's handler line.
-- One person may handle two dogs in a class, so the secretary needs a way to say "that is right"
-- and clear the line for those dogs. The answer is stored with the show's other staff-only close
-- notes (show_close_notes, MYK9-1945): one jsonb array of text signatures per show, each the class,
-- the handler and the sorted entry ids of one confirmed group. A group that changes (a dog added, a handler changed) has a new
-- signature, so it is counted again until the secretary confirms the new group.
--
-- No new table, policy or grant: show_close_notes already grants SELECT, INSERT, UPDATE to
-- authenticated and its RLS limits every row to the show's staff; a new column inherits both.
-- Online-only like the rest of the table.
--
-- Rollback: DROP FUNCTION public.confirm_shared_handler_group(uuid, text);
--           ALTER TABLE public.show_close_notes DROP COLUMN confirmed_shared_handlers;
-- =============================================================================

BEGIN;

ALTER TABLE public.show_close_notes
  ADD COLUMN confirmed_shared_handlers jsonb,
  ADD CONSTRAINT show_close_notes_confirmed_shared_handlers_array_check
    CHECK (confirmed_shared_handlers IS NULL OR jsonb_typeof(confirmed_shared_handlers) = 'array');

COMMENT ON COLUMN public.show_close_notes.confirmed_shared_handlers IS
  'MYK9-2704: a jsonb array of text signatures (sorted entry ids joined by a comma), one per group of dogs the secretary confirmed share one handler. NULL when nothing was confirmed.';

-- Two staff confirming different groups at once must both survive, so the append is ONE statement:
-- the row is created if missing, and the signature is added only when it is not already there.
-- SECURITY INVOKER: the show_close_notes policies decide who may confirm (the show's staff);
-- anyone else is refused by the insert policy's WITH CHECK.
CREATE FUNCTION public.confirm_shared_handler_group(p_show_id uuid, p_signature text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_list jsonb;
BEGIN
  IF p_show_id IS NULL OR p_signature IS NULL OR pg_catalog.btrim(p_signature) = '' THEN
    RAISE EXCEPTION 'A show and a group are required' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.show_close_notes AS n (show_id, confirmed_shared_handlers, updated_at)
  VALUES (p_show_id, pg_catalog.jsonb_build_array(p_signature), pg_catalog.now())
  ON CONFLICT (show_id) DO UPDATE
  SET confirmed_shared_handlers = CASE
        WHEN COALESCE(n.confirmed_shared_handlers, '[]'::jsonb) @> pg_catalog.jsonb_build_array(p_signature)
          THEN COALESCE(n.confirmed_shared_handlers, '[]'::jsonb)
        ELSE COALESCE(n.confirmed_shared_handlers, '[]'::jsonb) || pg_catalog.jsonb_build_array(p_signature)
      END,
      updated_at = pg_catalog.now()
  RETURNING n.confirmed_shared_handlers INTO v_list;

  RETURN v_list;
END;
$$;

COMMENT ON FUNCTION public.confirm_shared_handler_group(uuid, text) IS
  'MYK9-2704: atomically adds one confirmed shared-handler signature to the show''s show_close_notes row (created if missing; a duplicate is not added twice). SECURITY INVOKER: show staff only, by the table''s RLS. Returns the full list.';

REVOKE ALL ON FUNCTION public.confirm_shared_handler_group(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_shared_handler_group(uuid, text) TO authenticated;

COMMIT;
