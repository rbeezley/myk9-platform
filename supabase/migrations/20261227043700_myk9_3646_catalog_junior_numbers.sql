-- MYK9-3646: the AKC results catalog prints the handler's JH #.
--
-- Owner decision (Richard, 2026-12-26): a show's managers may read the AKC
-- junior handler number for the handlers entered in their show, so the printed
-- catalog carries it. This narrows MYK9-664 decision (b) for that one value;
-- the date of birth stays unreadable, and people_private keeps its RLS.
--
-- What the function gives out, and no more:
--   * only the AKC number (never UKC / ASCA, never the date of birth);
--   * only for live entries at an AKC trial in a show the caller manages
--     (or any, for a site admin);
--   * only when the entry itself RECORDED its handler as a junior. A substituted
--     handler clears that record, so an unknown answer gives nothing;
--   * only when the entry's printed handler name is that person's name. An
--     edited name can leave the previous person's handler_id behind.

BEGIN;

CREATE FUNCTION public.catalog_junior_handler_numbers(p_entry_ids uuid[])
RETURNS TABLE (entry_id uuid, handler_id uuid, junior_handler_number text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- handler_id says whose number it is: a device that has not yet received a
  -- handler substitution must not print it beside the previous handler's name.
  SELECT e.id, e.handler_id, btrim(pp.junior_handler_numbers ->> 'AKC')
  FROM public.entries e
  -- The class's trial first, as private.entry_handler_is_junior resolves it: an
  -- older entry can have a class and no trial_id of its own.
  LEFT JOIN public.classes c ON c.id = e.class_id
  JOIN public.trials t ON t.id = coalesce(c.trial_id, e.trial_id)
  JOIN public.people p ON p.id = e.handler_id AND p.deleted_at IS NULL
  JOIN public.people_private pp ON pp.person_id = p.id
  WHERE e.id = ANY (p_entry_ids)
    AND e.deleted_at IS NULL
    AND e.handler_is_junior IS TRUE
    AND regexp_replace(lower(btrim(e.handler)), '\s+', ' ', 'g') IN (
      regexp_replace(lower(btrim(p.first_name) || ' ' || btrim(p.last_name)), '\s+', ' ', 'g'),
      regexp_replace(lower(btrim(p.last_name) || ', ' || btrim(p.first_name)), '\s+', ' ', 'g')
    )
    AND coalesce(t.registry_id, 'AKC') = 'AKC'
    AND coalesce(btrim(pp.junior_handler_numbers ->> 'AKC'), '') <> ''
    AND (SELECT auth.uid()) IS NOT NULL
    AND ((SELECT public.is_site_admin()) OR public.can_manage_show(e.show_id));
$$;

COMMENT ON FUNCTION public.catalog_junior_handler_numbers(uuid[]) IS
  'MYK9-3646: the AKC junior handler number for entries at AKC trials in shows the '
  'caller manages (or site admin), for the printed results catalog. Never the date '
  'of birth.';

REVOKE ALL ON FUNCTION public.catalog_junior_handler_numbers(uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.catalog_junior_handler_numbers(uuid[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.catalog_junior_handler_numbers(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.catalog_junior_handler_numbers(uuid[]) TO service_role;

COMMIT;
