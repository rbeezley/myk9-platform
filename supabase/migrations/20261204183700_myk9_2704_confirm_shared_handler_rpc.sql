-- =============================================================================
-- MYK9-2704: confirm a shared-handler group in one atomic statement. The column itself came in
-- 20261204164300; this is a separate migration because that one may already be applied.
-- Two staff confirming different groups from two devices must never overwrite each other's
-- decision, so the append happens inside the database, not as a client read-then-write.
--
-- SECURITY INVOKER: the show_close_notes RLS policies (show staff only) decide who may write.
--
-- Rollback: DROP FUNCTION public.confirm_shared_handler_group(uuid, text);
-- =============================================================================

BEGIN;

CREATE FUNCTION public.confirm_shared_handler_group(p_show_id uuid, p_signature text)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  INSERT INTO public.show_close_notes AS n (show_id, confirmed_shared_handlers, updated_at)
  VALUES (p_show_id, pg_catalog.jsonb_build_array(p_signature), pg_catalog.now())
  ON CONFLICT (show_id) DO UPDATE
    SET confirmed_shared_handlers = CASE
          WHEN COALESCE(n.confirmed_shared_handlers, '[]'::pg_catalog.jsonb) OPERATOR(pg_catalog.?) p_signature
            THEN n.confirmed_shared_handlers
          ELSE COALESCE(n.confirmed_shared_handlers, '[]'::pg_catalog.jsonb)
               OPERATOR(pg_catalog.||) pg_catalog.jsonb_build_array(p_signature)
        END,
        updated_at = pg_catalog.now()
  RETURNING confirmed_shared_handlers;
$$;

REVOKE ALL ON FUNCTION public.confirm_shared_handler_group(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_shared_handler_group(uuid, text) TO authenticated;

COMMIT;
