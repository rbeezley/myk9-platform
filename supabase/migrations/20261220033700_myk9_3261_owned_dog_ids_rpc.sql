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

CREATE OR REPLACE FUNCTION public.get_my_owned_dog_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT d.id
  FROM public.dogs AS d
  WHERE d.owner_id = (
    SELECT p.id
    FROM public.people AS p
    WHERE p.auth_user_id = auth.uid()
    LIMIT 1
  );
$$;

COMMENT ON FUNCTION public.get_my_owned_dog_ids() IS
  'MYK9-3261: ids of every dog the caller owns, soft-deleted included (the same set is_own_entry matches). Used to narrow the My Entries read.';

REVOKE ALL ON FUNCTION public.get_my_owned_dog_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_my_owned_dog_ids() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_my_owned_dog_ids() TO authenticated;

commit;
