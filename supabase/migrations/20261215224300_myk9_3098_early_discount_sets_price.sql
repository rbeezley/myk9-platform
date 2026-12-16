-- MYK9-3098: the early-entry discount end date sets the price (owner decision, Richard,
-- 2026-12-15, decision card: "yes, the date sets the price"). This replaces the
-- "statement only" choice MYK9-3085 shipped with.
--
-- AKC Regulations for Scent Work, Ch. 3 s.10: a club "shall not accept an entry fee other
-- than that published in the premium list". s.11: a club that takes day-of entries may
-- discount early entries and states when the discount ends. MYK9-3085 prints that date on
-- the premium; until now the app kept charging the early price until the show began, so
-- the premium and the charge disagreed.
--
-- The rule (one place per layer, the same in all three):
--
--   An entry is charged the show's day-of price when it is a day-of entry (unchanged), OR
--   when shows.early_discount_ends_on is set, today in the show's zone is AFTER that date,
--   and the show's day-of fee is above its pre-entry fee (a discount needs a higher price
--   to end into; with no pre-entry fee or a day-of fee at or below it, the date changes
--   nothing).
--
--   "Today" is the calendar day in private.show_time_zone (first trial's zone, validated,
--   default America/New_York), the zone submit_show_entries uses for the day-of rule.
--   The discount is still on the end date itself; the higher price starts the next day.
--
-- What is NOT changed:
--   - entries.is_day_of_show. That is the REGISTRY's pre-entry / day-of bucket (MYK9-642,
--     certified to UKC/ASCA). An entry made after the discount ends but before entries
--     close is still a pre-entry; it only pays the later price. So the date is applied
--     where the price is decided, never where the flag is.
--   - private.price_entry_fee_core. It prices with the flag it is given; quote_class_change_fees
--     passes an EXISTING entry's stored flag, and the date must not re-price an entry made
--     before it (its fee was fixed at creation). The class-change difference is the same in
--     either tier anyway (the surcharge is added to both sides).
--   - Any stored fee. Prices are fixed at sale (entries.entry_fee frozen, the cart price
--     snapshot, MYK9-2036); withdrawal refunds return what was paid.
--
-- What changes: private.price_entry_fee, the ONE place a NEW entry is priced (its callers,
-- submit_show_entries and the entries junior-fee trigger, run when the entry is created).
-- It passes `p_is_day_of_show OR private.show_early_discount_over(p_show_id)` to the core.
-- Same signature, OUT columns, SECURITY INVOKER, show check and secretary guard, in the
-- same order. Rebuilt from 20261128225300_myk9_2571_quote_class_change_fees.sql, the newest
-- definition (`grep -l "FUNCTION private.price_entry_fee(" supabase/migrations | sort | tail -1`).
--
-- The client (getShowEntryFee, PaymentStep/utils.ts) and checkout (authoritativeEntryFeeCents,
-- _shared/authoritativeFee.ts) apply the same rule; the shared rows in
-- supabase/tests/myk9_3098_early_discount_price_test.sql run through all three.
--
-- Grants: no new table. The new helper is revoked from PUBLIC and every API role, like the
-- pricing functions it serves; its callers are SECURITY DEFINER.

BEGIN;

CREATE OR REPLACE FUNCTION private.show_early_discount_over(p_show_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT s.early_discount_ends_on IS NOT NULL
            AND s.pre_entry_fee IS NOT NULL
            AND s.day_of_show_fee IS NOT NULL
            AND s.day_of_show_fee > s.pre_entry_fee
            AND (now() AT TIME ZONE private.show_time_zone(s.id))::date > s.early_discount_ends_on
       FROM public.shows s
      WHERE s.id = p_show_id),
    false
  );
$$;

COMMENT ON FUNCTION private.show_early_discount_over(uuid) IS
  'MYK9-3098: true when the show''s early-entry discount has ended: early_discount_ends_on is set, today in the show''s zone (private.show_time_zone) is after it, and the day-of fee is above the pre-entry fee. private.price_entry_fee then charges a NEW entry the day-of price. Never changes entries.is_day_of_show (the registry bucket). No API role may execute it.';

REVOKE ALL ON FUNCTION private.show_early_discount_over(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.show_early_discount_over(uuid) FROM anon;
REVOKE ALL ON FUNCTION private.show_early_discount_over(uuid) FROM authenticated;
REVOKE ALL ON FUNCTION private.show_early_discount_over(uuid) FROM service_role;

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

  -- MYK9-3098: after the club's early-entry discount ends, a new entry pays the day-of
  -- price. Only the PRICE tier moves; the caller's day-of flag (the registry bucket it
  -- records on the entry) is not changed.
  SELECT core.fee, core.junior_fee_applied
    INTO fee, junior_fee_applied
    FROM private.price_entry_fee_core(
      p_show_id,
      p_class_id,
      COALESCE(p_is_day_of_show, false) OR private.show_early_discount_over(p_show_id),
      p_junior_override
    ) core;
END;
$$;

COMMENT ON FUNCTION private.price_entry_fee(uuid, uuid, boolean, boolean) IS
  'MYK9-878 / MYK9-1931 / MYK9-3098: the ONE place a new entry is priced. A class''s own fee (> 0) wins, plus the show''s day-of surcharge on the day-of price; otherwise the show''s fee (day-of when > 0, else pre-entry), else 0. The day-of price applies to a day-of entry, or once the early-entry discount has ended (private.show_early_discount_over). Junior ONLY on an explicit secretary / site-admin override, LEAST(junior, normal). Prices through private.price_entry_fee_core (MYK9-2571). No API role may execute it; callers are SECURITY DEFINER.';

REVOKE ALL ON FUNCTION private.price_entry_fee(uuid, uuid, boolean, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.price_entry_fee(uuid, uuid, boolean, boolean) FROM anon;
REVOKE ALL ON FUNCTION private.price_entry_fee(uuid, uuid, boolean, boolean) FROM authenticated;
REVOKE ALL ON FUNCTION private.price_entry_fee(uuid, uuid, boolean, boolean) FROM service_role;

COMMENT ON COLUMN public.shows.early_discount_ends_on IS
  'MYK9-3085 / MYK9-3098: the last day of the club''s early-entry discount, printed on the premium. Only while accepts_day_of_entries is on. From the next day (show''s zone) a new entry pays the day-of price when that is above the pre-entry fee (private.show_early_discount_over).';

COMMIT;
