-- MYK9-2571: the fee difference a class change leaves, quoted by the server
-- (owner decision, option C). Display only: this function reads, it never
-- charges, refunds or writes a refund_requests row.
--
--   public.quote_class_change_fees(p_entry_id uuid, p_to_class_ids uuid[])
--     RETURNS TABLE (to_class_id uuid, from_fee numeric, to_fee numeric)
--
-- Both fees price the SAME entry in two classes: its current class (from_fee)
-- and each asked-for class (to_fee). The entry's tier comes from its money root
-- (the entry a move-up chain started from, walked along moved_from_entry_id the
-- way resolveMoneyRoot does, MYK9-639), because a move copies is_day_of_show but
-- not the junior declaration or the desk override:
--
--   day-of = root.is_day_of_show (NULL reads false, as the entry triggers price it)
--   junior = root.junior_fee_declared OR root.junior_fee_override_by IS NOT NULL
--            (storedEntryJuniorFlag, supabase/functions/_shared/cartItemPricing.ts)
--
-- Pricing is private.price_entry_fee, the ONE pricing function (MYK9-878 /
-- MYK9-1931). It refuses p_junior_override = true from anyone but the show's
-- secretary, which exists to stop a caller ASKING for the junior price. Here the
-- junior flag is a stored fact, not a request, so the function prices the
-- regular fee with p_junior_override = false and applies price_entry_fee's own
-- last step to it: LEAST(shows.junior_handler_fee, fee) when the show has a
-- junior tier above 0. myk9_2571_quote_class_change_fees_test.sql pins that the
-- result equals price_entry_fee(..., true) run as the secretary, so the two
-- cannot drift apart silently.
--
-- The answer: one row per asked-for class that is in the entry's own show (any
-- other id is dropped). A fee of 0 or NULL is returned as NULL (unpriced is
-- unknown, never free). A chain that cannot reach its root (a missing link, a
-- cycle, more than 16 hops) or a removed entry returns no rows. No identity is
-- returned (junior_fee_override_by is read, never output).
--
-- Authorization: the entry's owner tier, exactly as request_own_entry_class_change
-- decides it (listed handler, dog owner or co-owner), or anyone
-- public.can_manage_show(show) admits, as move_up_entry and reverse_move_up_entry
-- decide it for the secretary. Anyone else is refused with 42501.
--
-- Grants: authenticated only; PUBLIC and anon are revoked.

BEGIN;

CREATE OR REPLACE FUNCTION public.quote_class_change_fees(
  p_entry_id uuid,
  p_to_class_ids uuid[]
)
RETURNS TABLE (to_class_id uuid, from_fee numeric, to_fee numeric)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_id uuid;
  v_class_id uuid;
  v_dog_id uuid;
  v_handler_id uuid;
  v_deleted_at timestamptz;
  v_caller_person_id uuid;
  v_allowed boolean;
  v_root_moved_from uuid;
  v_day_of boolean;
  v_junior boolean;
  v_junior_fee numeric;
  v_from numeric;
  v_target uuid;
  v_to numeric;
BEGIN
  SELECT e.show_id, e.class_id, e.dog_id, e.handler_id, e.deleted_at
    INTO v_show_id, v_class_id, v_dog_id, v_handler_id, v_deleted_at
    FROM public.entries e
   WHERE e.id = p_entry_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entry % not found', p_entry_id USING errcode = 'P0002';
  END IF;

  -- The owner tier of request_own_entry_class_change, unchanged.
  SELECT p.id
    INTO v_caller_person_id
    FROM public.people p
   WHERE p.auth_user_id = (SELECT auth.uid())
   LIMIT 1;

  v_allowed := (
    v_caller_person_id IS NOT NULL AND (
      coalesce(v_handler_id = v_caller_person_id, false)
      OR EXISTS (
        SELECT 1 FROM public.dogs d
         WHERE d.id = v_dog_id
           AND (d.owner_id = v_caller_person_id OR d.co_owner_id = v_caller_person_id)
      )
    )
  ) OR (v_show_id IS NOT NULL AND public.can_manage_show(v_show_id));

  IF v_allowed IS NOT TRUE THEN
    RAISE EXCEPTION 'Not authorized to quote a class change for entry %', p_entry_id
      USING errcode = '42501';
  END IF;

  IF v_deleted_at IS NOT NULL OR v_show_id IS NULL OR v_class_id IS NULL THEN
    RETURN;
  END IF;

  -- The money root: follow moved_from_entry_id, at most 16 hops, never through
  -- an entry already on the path. The deepest row reached is the root only if
  -- it has no parent of its own; otherwise the chain broke and nothing is quoted.
  WITH RECURSIVE chain AS (
    SELECT e.id, e.moved_from_entry_id, e.is_day_of_show,
           (e.junior_fee_declared OR e.junior_fee_override_by IS NOT NULL) AS junior,
           0 AS depth, ARRAY[e.id] AS path
      FROM public.entries e
     WHERE e.id = p_entry_id
    UNION ALL
    SELECT parent.id, parent.moved_from_entry_id, parent.is_day_of_show,
           (parent.junior_fee_declared OR parent.junior_fee_override_by IS NOT NULL),
           chain.depth + 1, chain.path || parent.id
      FROM chain
      JOIN public.entries parent ON parent.id = chain.moved_from_entry_id
     WHERE chain.depth < 16
       AND NOT parent.id = ANY (chain.path)
  )
  SELECT chain.moved_from_entry_id, coalesce(chain.is_day_of_show, false), chain.junior
    INTO v_root_moved_from, v_day_of, v_junior
    FROM chain
   ORDER BY chain.depth DESC
   LIMIT 1;

  IF v_root_moved_from IS NOT NULL THEN
    RETURN;
  END IF;

  SELECT s.junior_handler_fee INTO v_junior_fee FROM public.shows s WHERE s.id = v_show_id;

  SELECT priced.fee INTO v_from
    FROM private.price_entry_fee(v_show_id, v_class_id, v_day_of, false) priced;
  IF v_junior AND v_junior_fee IS NOT NULL AND v_junior_fee > 0 THEN
    v_from := LEAST(v_junior_fee, v_from);
  END IF;

  FOR v_target IN
    SELECT DISTINCT c.id
      FROM unnest(coalesce(p_to_class_ids, ARRAY[]::uuid[])) AS asked(class_id)
      JOIN public.classes c ON c.id = asked.class_id
      JOIN public.trials t ON t.id = c.trial_id
     WHERE t.show_id = v_show_id
       AND c.deleted_at IS NULL
       AND t.deleted_at IS NULL
  LOOP
    SELECT priced.fee INTO v_to
      FROM private.price_entry_fee(v_show_id, v_target, v_day_of, false) priced;
    IF v_junior AND v_junior_fee IS NOT NULL AND v_junior_fee > 0 THEN
      v_to := LEAST(v_junior_fee, v_to);
    END IF;

    to_class_id := v_target;
    from_fee := CASE WHEN v_from > 0 THEN v_from END;
    to_fee := CASE WHEN v_to > 0 THEN v_to END;
    RETURN NEXT;
  END LOOP;
END;
$$;

COMMENT ON FUNCTION public.quote_class_change_fees(uuid, uuid[]) IS
  'MYK9-2571: what an entry would be charged in its current class (from_fee) and in each asked-for class of the same show (to_fee), '
  'priced by private.price_entry_fee with the tier of the entry''s money root (day-of; junior = declared or desk override). '
  'A 0 or unpriced fee is NULL; a broken move chain or a removed entry returns no rows; other shows'' classes are dropped. '
  'Display only: reads, never charges or refunds. The entry''s owner tier or can_manage_show(show); anyone else 42501.';

REVOKE ALL ON FUNCTION public.quote_class_change_fees(uuid, uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.quote_class_change_fees(uuid, uuid[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.quote_class_change_fees(uuid, uuid[]) TO authenticated;

COMMIT;
