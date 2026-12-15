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

-- A wait-list request is a promise of an entry, and checkout files it before (or instead of) any Stripe session,
-- so it is held to the same rule as an entry (Codex PR 5286, P1). A new request, or one moved to another dog or
-- class, needs every waiver the show requires on file for the dog. Who is checked: the show's managers, the dog's
-- owner and its co-owner (add_to_waitlist lets a co-owner join). Anyone else is left to RLS and add_to_waitlist,
-- so a stranger never learns from this error whether a dog has a waiver on file. The service role and background
-- jobs (no auth.uid()) are not checked, the same as the entries trigger.
--
-- Rollback: DROP TRIGGER waitlist_entries_enforce_waivers ON public.waitlist_entries;
--           DROP FUNCTION private.enforce_waitlist_waivers();
CREATE FUNCTION private.enforce_waitlist_waivers()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_id uuid;
  v_missing text;
BEGIN
  IF auth.uid() IS NULL OR NEW.dog_id IS NULL OR NEW.class_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.dog_id IS NOT DISTINCT FROM OLD.dog_id AND NEW.class_id IS NOT DISTINCT FROM OLD.class_id THEN
    RETURN NEW;
  END IF;

  SELECT t.show_id INTO v_show_id
  FROM public.classes c JOIN public.trials t ON t.id = c.trial_id
  WHERE c.id = NEW.class_id;
  IF v_show_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.show_waivers sw WHERE sw.show_id = v_show_id) THEN
    RETURN NEW;
  END IF;

  IF NOT (
       (SELECT public.can_manage_show(v_show_id))
       OR EXISTS (SELECT 1 FROM public.dogs d JOIN public.people p ON p.id IN (d.owner_id, d.co_owner_id)
                  WHERE d.id = NEW.dog_id AND p.auth_user_id = auth.uid())
     ) THEN
    RETURN NEW;
  END IF;

  v_missing := private.entry_waivers_missing(v_show_id, NEW.dog_id);
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'Accept the club''s waivers for this show before joining the wait list: %', v_missing
      USING ERRCODE = '23514', HINT = 'waiver_required';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.enforce_waitlist_waivers() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER waitlist_entries_enforce_waivers
  BEFORE INSERT OR UPDATE OF dog_id, class_id ON public.waitlist_entries
  FOR EACH ROW EXECUTE FUNCTION private.enforce_waitlist_waivers();
