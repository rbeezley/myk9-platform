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
-- Pricing. private.price_entry_fee (MYK9-878 / MYK9-1931) is the ONE pricing
-- rule, but it refuses p_junior_override = true from anyone but the show's
-- secretary: that guard stops a caller ASKING for the junior price. Here the
-- junior flag is a stored fact, not a request. So this migration splits the
-- function in two, with no change to any price:
--
--   private.price_entry_fee_core(show, class, day-of, charge junior): the body of
--     price_entry_fee from 20261115072007 (the newest definition), verbatim,
--     minus the secretary guard. SECURITY INVOKER, STABLE, no API role may run it.
--   private.price_entry_fee(...): same signature, OUT columns, security mode and
--     grants; it checks the show, keeps the guard, then returns the core's answer.
--
-- quote_class_change_fees calls the core with the root's junior flag, so the
-- junior LEAST lives in one place. myk9_2571_quote_class_change_fees_test.sql pins
-- the quote against price_entry_fee(..., true) run as the secretary, and the 1931
-- matrix still prices every case through price_entry_fee.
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
-- Grants: the quote is authenticated only (PUBLIC, anon and service_role
-- revoked); the core, like price_entry_fee, is revoked from every API role.

BEGIN;

CREATE OR REPLACE FUNCTION private.price_entry_fee_core(
  p_show_id         uuid,
  p_class_id        uuid,
  p_is_day_of_show  boolean,
  p_charge_junior   boolean,
  OUT fee                numeric,
  OUT junior_fee_applied boolean
)
RETURNS record
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_junior_fee numeric;
  v_pre_fee    numeric;
  v_dos_fee    numeric;
  v_class_fee  numeric;
  v_own_fee    numeric;
  v_day_of     boolean;
  v_normal     numeric;
BEGIN
  SELECT s.junior_handler_fee, s.pre_entry_fee, s.day_of_show_fee
    INTO v_junior_fee, v_pre_fee, v_dos_fee
    FROM public.shows s
   WHERE s.id = p_show_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'show % not found', p_show_id USING ERRCODE = '22023';
  END IF;

  SELECT c.entry_fee
    INTO v_class_fee
    FROM public.classes c
    JOIN public.trials t ON t.id = c.trial_id
   WHERE c.id = p_class_id
     AND t.show_id = p_show_id;

  -- A class's own fee: set and above 0. NULL or 0 = follow the show's fee.
  v_own_fee := CASE WHEN v_class_fee > 0 THEN v_class_fee END;

  -- A blank Day-of-Show Fee persists as 0.00, not NULL: zero means "no day-of
  -- tier", not "free" (MYK9-642). Must agree with getShowEntryFee on the client.
  v_day_of := p_is_day_of_show AND v_dos_fee IS NOT NULL AND v_dos_fee > 0;

  IF v_own_fee IS NOT NULL THEN
    -- The class's own fee, plus the show's day-of surcharge on a day-of entry.
    v_normal := v_own_fee + CASE
      WHEN v_day_of AND v_pre_fee IS NOT NULL AND v_dos_fee > v_pre_fee THEN v_dos_fee - v_pre_fee
      ELSE 0
    END;
  ELSE
    v_normal := COALESCE(
      CASE WHEN v_day_of THEN v_dos_fee ELSE v_pre_fee END,
      0
    );
  END IF;

  fee := v_normal;
  junior_fee_applied := false;

  -- The junior fee on a show that HAS a junior tier (NULL or 0 = none). LEAST: a
  -- junior tier configured above the regular fee never produces a fee above what the
  -- client can quote. Never reads a date of birth.
  IF p_charge_junior AND v_junior_fee IS NOT NULL AND v_junior_fee > 0 THEN
    fee := LEAST(v_junior_fee, v_normal);
    junior_fee_applied := true;
  END IF;
END;
$$;

COMMENT ON FUNCTION private.price_entry_fee_core(uuid, uuid, boolean, boolean) IS
  'MYK9-2571: the body of private.price_entry_fee (MYK9-878 / MYK9-1931) without its secretary guard. A class''s own fee (> 0) wins, plus the show''s day-of surcharge on a day-of entry; otherwise the show''s fee (day-of when > 0, else pre-entry), else 0. Junior when p_charge_junior, LEAST(junior, normal). Callers decide who may charge the junior fee: price_entry_fee keeps the guard, quote_class_change_fees passes a stored flag. No API role may execute it.';

REVOKE ALL ON FUNCTION private.price_entry_fee_core(uuid, uuid, boolean, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.price_entry_fee_core(uuid, uuid, boolean, boolean) FROM anon;
REVOKE ALL ON FUNCTION private.price_entry_fee_core(uuid, uuid, boolean, boolean) FROM authenticated;
REVOKE ALL ON FUNCTION private.price_entry_fee_core(uuid, uuid, boolean, boolean) FROM service_role;

-- The ONE pricing function, unchanged to every caller: same signature, OUT
-- columns, SECURITY INVOKER, the show check, then the secretary guard, BEFORE
-- anything is priced, so a probe still cannot learn the show's tier.
CREATE OR REPLACE FUNCTION private.price_entry_fee(
  p_show_id         uuid,
  p_class_id        uuid,
  p_is_day_of_show  boolean,
  p_junior_override boolean,
  OUT fee                numeric,
  OUT junior_fee_applied boolean
)
RETURNS record
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM public.shows s WHERE s.id = p_show_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'show % not found', p_show_id USING ERRCODE = '22023';
  END IF;

  -- The override is a secretary's choice; anyone else asking for it is refused
  -- BEFORE anything is priced, whether or not this show has a junior fee, so a
  -- probe cannot learn the show's tier from the answer.
  IF p_junior_override AND NOT public.is_show_secretary(p_show_id) THEN
    RAISE EXCEPTION 'only the show secretary or a site admin can charge the junior handler fee'
      USING ERRCODE = '42501';
  END IF;

  SELECT core.fee, core.junior_fee_applied
    INTO fee, junior_fee_applied
    FROM private.price_entry_fee_core(p_show_id, p_class_id, p_is_day_of_show, p_junior_override) core;
END;
$$;

COMMENT ON FUNCTION private.price_entry_fee(uuid, uuid, boolean, boolean) IS
  'MYK9-878 / MYK9-1931: the ONE place an entry is priced. A class''s own fee (> 0) wins, plus the show''s day-of surcharge on a day-of entry; otherwise the show''s fee (day-of when > 0, else pre-entry), else 0. Junior ONLY on an explicit secretary / site-admin override, LEAST(junior, normal). Prices through private.price_entry_fee_core (MYK9-2571). No API role may execute it; callers are SECURITY DEFINER.';

REVOKE ALL ON FUNCTION private.price_entry_fee(uuid, uuid, boolean, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.price_entry_fee(uuid, uuid, boolean, boolean) FROM anon;
REVOKE ALL ON FUNCTION private.price_entry_fee(uuid, uuid, boolean, boolean) FROM authenticated;
REVOKE ALL ON FUNCTION private.price_entry_fee(uuid, uuid, boolean, boolean) FROM service_role;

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

  SELECT priced.fee INTO v_from
    FROM private.price_entry_fee_core(v_show_id, v_class_id, v_day_of, v_junior) priced;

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
      FROM private.price_entry_fee_core(v_show_id, v_target, v_day_of, v_junior) priced;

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
REVOKE ALL ON FUNCTION public.quote_class_change_fees(uuid, uuid[]) FROM service_role;
GRANT EXECUTE ON FUNCTION public.quote_class_change_fees(uuid, uuid[]) TO authenticated;

-- The secretary's Class changes list quotes every waiting request in one call.
-- Each pair goes through quote_class_change_fees itself, so there is still one
-- authorization rule and one pricing rule: a pair the caller may not quote fails
-- the whole call with that function's 42501.
CREATE OR REPLACE FUNCTION public.quote_class_change_fees_batch(
  p_entry_ids uuid[],
  p_to_class_ids uuid[]
)
RETURNS TABLE (entry_id uuid, to_class_id uuid, from_fee numeric, to_fee numeric)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(cardinality(p_entry_ids), 0) <> coalesce(cardinality(p_to_class_ids), 0) THEN
    RAISE EXCEPTION 'quote_class_change_fees_batch: p_entry_ids and p_to_class_ids must be the same length'
      USING errcode = '22023';
  END IF;
  IF coalesce(cardinality(p_entry_ids), 0) > 200 THEN
    RAISE EXCEPTION 'quote_class_change_fees_batch: at most 200 pairs' USING errcode = '22023';
  END IF;

  RETURN QUERY
  SELECT pair.asked_entry_id, q.to_class_id, q.from_fee, q.to_fee
    FROM unnest(coalesce(p_entry_ids, ARRAY[]::uuid[]), coalesce(p_to_class_ids, ARRAY[]::uuid[]))
         AS pair(asked_entry_id, asked_class_id)
   CROSS JOIN LATERAL public.quote_class_change_fees(pair.asked_entry_id, ARRAY[pair.asked_class_id]) q;
END;
$$;

COMMENT ON FUNCTION public.quote_class_change_fees_batch(uuid[], uuid[]) IS
  'MYK9-2571: quote_class_change_fees for many (entry, class) pairs at once, through the single-entry function (one authorization rule, one pricing rule). Arrays of equal length, at most 200 pairs, else 22023. Display only.';

REVOKE ALL ON FUNCTION public.quote_class_change_fees_batch(uuid[], uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.quote_class_change_fees_batch(uuid[], uuid[]) FROM anon;
REVOKE ALL ON FUNCTION public.quote_class_change_fees_batch(uuid[], uuid[]) FROM service_role;
GRANT EXECUTE ON FUNCTION public.quote_class_change_fees_batch(uuid[], uuid[]) TO authenticated;

COMMIT;
