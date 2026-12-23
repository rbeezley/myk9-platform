-- MYK9-3165: a handler change saved offline does not overwrite one made meanwhile.
--
-- The device sends the handler name it was changing from (p_expected_handler). If the entry's
-- handler is now neither that name nor the new one, another device changed it and the call is
-- refused with 22023, which the replication layer parks at once for Discard. The entry's version
-- column is not used: a check-in or score also moves it and would refuse a change nobody made.
--
-- A change that also moves the person link (clear, or a chosen person) is refused too when the
-- link is neither the one it was changing from (p_expected_handler_id, NULL for none) nor the one
-- it asks for: another official can relink the person without touching the name.
--
-- p_expected_handler defaults to NULL (neither check), so online calls and writes already saved
-- by older app versions behave as before. A blank entry handler is sent as ''. New arguments need
-- the old signature dropped, so the grants are made again.

BEGIN;

DROP FUNCTION IF EXISTS public.update_entry_handler_for_entry_management(uuid, text, uuid, boolean);

CREATE FUNCTION public.update_entry_handler_for_entry_management(
  p_entry_id uuid,
  p_handler text,
  p_handler_id uuid DEFAULT NULL,
  p_clear_handler_id boolean DEFAULT FALSE,
  p_expected_handler text DEFAULT NULL,
  p_expected_handler_id uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_person_id uuid;
  v_show_id uuid;
  v_existing_handler_id uuid;
  v_resolved_handler_id uuid;
  v_is_official boolean;
  v_version integer;
BEGIN
  SELECT p.id
    INTO v_person_id
    FROM public.people p
   WHERE p.auth_user_id = (SELECT auth.uid())
   LIMIT 1;

  IF v_person_id IS NULL THEN
    RAISE EXCEPTION 'Not authorized: caller is not linked to a person record'
      USING ERRCODE = '42501';
  END IF;

  SELECT e.show_id, e.handler_id
    INTO v_show_id, v_existing_handler_id
    FROM public.entries e
   WHERE e.id = p_entry_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'entry % not found', p_entry_id
      USING ERRCODE = '22023';
  END IF;

  v_is_official := public.can_manage_show(v_show_id)
    OR public.is_show_secretary(v_show_id);
  IF v_is_official THEN
    IF p_handler_id IS NOT NULL THEN
      IF NOT EXISTS (SELECT 1 FROM public.people WHERE id = p_handler_id) THEN
        RAISE EXCEPTION 'handler % not found', p_handler_id
          USING ERRCODE = '22023';
      END IF;
      v_resolved_handler_id := p_handler_id;
    END IF;

    UPDATE public.entries
       SET handler = p_handler,
           handler_id = CASE
             WHEN v_resolved_handler_id IS NOT NULL THEN v_resolved_handler_id
             WHEN p_clear_handler_id THEN NULL
             ELSE v_existing_handler_id
           END,
           updated_at = now()
     WHERE id = p_entry_id
       AND (
         p_expected_handler IS NULL
         OR (
           COALESCE(handler, '') IN (p_expected_handler, p_handler)
           AND (
             (v_resolved_handler_id IS NULL AND NOT COALESCE(p_clear_handler_id, FALSE))
             OR handler_id IS NOT DISTINCT FROM p_expected_handler_id
             OR handler_id IS NOT DISTINCT FROM v_resolved_handler_id
           )
         )
       )
    RETURNING version INTO v_version;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'handler of entry % was changed since this change was made', p_entry_id
        USING ERRCODE = '22023';
    END IF;

    RETURN v_version;
  END IF;

  IF p_handler_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
     FROM public.entries e
      JOIN public.dogs d ON d.id = e.dog_id
     WHERE e.id = p_entry_id
       AND (
         p_handler_id IN (v_person_id, d.owner_id, d.co_owner_id)
         OR p_handler_id = v_existing_handler_id
       )
  ) THEN
    RAISE EXCEPTION 'Not authorized: caller cannot assign handler %', p_handler_id
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.entries e
   SET handler = p_handler,
         handler_id = CASE
           WHEN p_handler_id IS NOT NULL THEN p_handler_id
           ELSE v_existing_handler_id
         END,
         updated_at = now()
    FROM public.dogs d
   WHERE e.id = p_entry_id
     AND d.id = e.dog_id
     AND (
       e.handler_id = v_person_id
       OR d.owner_id = v_person_id
       OR d.co_owner_id = v_person_id
     )
     AND (
       p_expected_handler IS NULL
       OR (
         COALESCE(e.handler, '') IN (p_expected_handler, p_handler)
         AND (
           p_handler_id IS NULL
           OR e.handler_id IS NOT DISTINCT FROM p_expected_handler_id
           OR e.handler_id IS NOT DISTINCT FROM p_handler_id
         )
       )
     )
  RETURNING e.version INTO v_version;

  IF NOT FOUND THEN
    IF EXISTS (
      SELECT 1
        FROM public.entries e
        JOIN public.dogs d ON d.id = e.dog_id
       WHERE e.id = p_entry_id
         AND (
           e.handler_id = v_person_id
           OR d.owner_id = v_person_id
           OR d.co_owner_id = v_person_id
         )
    ) THEN
      RAISE EXCEPTION 'handler of entry % was changed since this change was made', p_entry_id
        USING ERRCODE = '22023';
    END IF;
    RAISE EXCEPTION 'Not authorized: caller does not own entry %', p_entry_id
      USING ERRCODE = '42501';
  END IF;

  RETURN v_version;
END;
$$;

REVOKE ALL ON FUNCTION public.update_entry_handler_for_entry_management(uuid, text, uuid, boolean, text, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_entry_handler_for_entry_management(uuid, text, uuid, boolean, text, uuid)
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
