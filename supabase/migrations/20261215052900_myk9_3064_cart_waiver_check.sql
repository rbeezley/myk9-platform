-- MYK9-3064 (PR 2 of 3): the card checkout's waiver check.
--
-- Card fulfilment files entries as the service role after Stripe takes the money, and the entries waiver
-- trigger (20261215042300) deliberately skips the service role. So a card cart is checked BEFORE its Stripe
-- session: stripe-checkout asks this function which dogs on the cart's new lines still lack an acceptance of a
-- waiver the show requires, and refuses the cart when any do. One rule: the answer comes from
-- private.entry_waivers_missing, the same function the entries trigger uses.
--
-- Lines that already carry an entry (Finish Payment for a submitted entry) are not asked again: that entry was
-- filed under the rule when it was created, and an earlier entrant keeps the version she accepted.
--
-- Service role only. An exhibitor never calls it: the wizard asks get_show_waivers and records her acceptance
-- itself, and a stranger must not learn whether someone else's dog has a waiver on file.
--
-- Rollback: DROP FUNCTION public.cart_waivers_missing(uuid);

CREATE FUNCTION public.cart_waivers_missing(p_cart_id uuid)
RETURNS TABLE (dog_id uuid, call_name text, waiver_titles text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT d.id, d.call_name, m.titles
  FROM public.entry_carts c
  JOIN (
    SELECT DISTINCT i.dog_id
    FROM public.entry_cart_items i
    WHERE i.cart_id = p_cart_id AND i.entry_id IS NULL AND i.dog_id IS NOT NULL
  ) li ON true
  JOIN public.dogs d ON d.id = li.dog_id
  CROSS JOIN LATERAL (SELECT private.entry_waivers_missing(c.show_id, d.id) AS titles) m
  WHERE c.id = p_cart_id
    AND m.titles IS NOT NULL
  ORDER BY d.call_name, d.id;
$$;
REVOKE ALL ON FUNCTION public.cart_waivers_missing(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cart_waivers_missing(uuid) TO service_role;
