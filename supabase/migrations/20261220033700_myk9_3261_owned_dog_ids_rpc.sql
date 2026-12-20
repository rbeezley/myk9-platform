-- MYK9-3261: the My Entries read narrows view_authenticated_entry_results to the caller's own
-- entries with `handler_id = me OR dog_id IN (dogs I own)`. The view's own is_own_entry reads
-- public.dogs past RLS, so it counts a soft-deleted dog the caller owns; the dogs_select policy
-- hides soft-deleted dogs from a plain read. This function returns the caller's owned dog ids,
-- soft-deleted ones included, so the narrowed read returns exactly the rows is_own_entry does.
-- Ids only, for the caller only; no other column, no other person's dogs.
--
-- Person id is resolved the way private.entry_results_caller_context() does (people.auth_user_id =
-- auth.uid()), and the owner arm mirrors is_own_entry (owner_id only, not co_owner_id).

begin;

-- One row per owned dog, carrying the caller's person id beside it, so the client builds the
-- handler arm from the same server-resolved identity as the dog arm (a cached person id can lag
-- a person merge). A caller who owns no dog gets one row with a NULL dog_id; a caller with no
-- people row gets no rows.
CREATE OR REPLACE FUNCTION public.get_my_owned_dog_ids()
RETURNS TABLE (person_id uuid, dog_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH me AS (
    SELECT p.id
    FROM public.people AS p
    WHERE p.auth_user_id = auth.uid()
    LIMIT 1
  )
  SELECT me.id AS person_id, d.id AS dog_id
  FROM me
  LEFT JOIN public.dogs AS d ON d.owner_id = me.id;
$$;

COMMENT ON FUNCTION public.get_my_owned_dog_ids() IS
  'MYK9-3261: the caller''s person id and the ids of every dog they own, soft-deleted included (the same set is_own_entry matches). Used to narrow the My Entries read.';

REVOKE ALL ON FUNCTION public.get_my_owned_dog_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_my_owned_dog_ids() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_my_owned_dog_ids() TO authenticated;

commit;
