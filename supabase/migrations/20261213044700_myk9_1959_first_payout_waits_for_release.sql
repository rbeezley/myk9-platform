-- =============================================================================
-- MYK9-1959: a club's first live payout waits for a site admin's release.
--
-- Owner decision (2026-11-13, confirmed 2026-12-13, "no exceptions"): once the
-- payout brake (MYK9-2170) is switched off, a club that has never been paid
-- still has its first payout wait for the operator's approval. Later payouts
-- follow the brake. No club skips it.
--
-- One change, in claim_show_payout_for_send (COPIED FROM ITS ONLY AND LATEST
-- DEFINITION, 20261119041300_myk9_2170_payout_brake.sql): where it used to ask
-- "is the brake on?" it now asks "is the brake on, or is this the club's first
-- live payout?". Every other branch is unchanged:
--   - "first" = the destination account is live mode AND the club has no
--     completed payout, on any of its live-mode accounts, with a Stripe
--     transfer id and an amount above $0. A test-mode destination is never
--     held by this rule, and a test-mode payout never counts as paid.
--   - The hold is the brake's own awaiting_approval status, so approve / hold,
--     the daily reminder (MYK9-2182) and the club's "Being checked by
--     myK9Show" line all apply with no further change.
--   - Two first payouts of one club claimed before either completes both
--     wait. That only fails closed.
--
-- No new column, table or grant. Deploy order: none; the payout run already
-- handles the awaiting_approval outcome.
--
-- Behavioral coverage (CI only): supabase/tests/myk9_1959_first_payout_hold_test.sql
-- Rollback: re-run claim_show_payout_for_send from 20261119041300.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.claim_show_payout_for_send(
  p_show_id uuid,
  p_account_id uuid,
  p_destination text,
  p_amount_cents integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_brake boolean;
  v_live boolean;
  v_club uuid;
  v_first boolean;
  v_hold boolean;
  v_row public.show_payouts;
  v_id uuid;
  v_next text;
BEGIN
  IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RAISE EXCEPTION 'A payout claim needs a positive amount' USING ERRCODE = '22023';
  END IF;

  -- Same transaction as the claim: switching the brake on waits for this
  -- claim to commit, or this claim sees it on. No row reads as on.
  SELECT ps.payouts_require_approval INTO v_brake
    FROM public.platform_settings ps
   WHERE ps.id
     FOR SHARE;
  v_brake := coalesce(v_brake, true);

  IF NOT EXISTS (
    SELECT 1
      FROM public.club_stripe_accounts csa
      JOIN public.shows s ON s.club_id = csa.club_id
     WHERE csa.id = p_account_id
       AND s.id = p_show_id
       AND csa.stripe_account_id = p_destination
  ) THEN
    RETURN jsonb_build_object('outcome', 'account_mismatch');
  END IF;

  -- MYK9-1959: a club's first live payout waits for a site admin whatever the
  -- brake says. "First" means the club has never been sent money in live mode:
  -- no completed live payout with a Stripe transfer above $0. A test-mode
  -- destination moves no real money, so the rule never applies to it, and a
  -- test-mode payout never counts as the club having been paid.
  SELECT csa.livemode, csa.club_id INTO v_live, v_club
    FROM public.club_stripe_accounts csa
   WHERE csa.id = p_account_id;
  v_first := v_live AND NOT EXISTS (
    SELECT 1
      FROM public.show_payouts paid
      JOIN public.club_stripe_accounts paid_acct
        ON paid_acct.id = paid.club_stripe_account_id
     WHERE paid_acct.club_id = v_club
       AND paid_acct.livemode
       AND paid.status = 'completed'
       AND paid.stripe_transfer_id IS NOT NULL
       AND paid.amount_cents > 0
  );
  v_hold := v_brake OR v_first;

  SELECT * INTO v_row
    FROM public.show_payouts sp
   WHERE sp.show_id = p_show_id
     AND sp.status <> 'failed'
     FOR UPDATE;

  IF NOT FOUND THEN
    v_next := CASE WHEN v_hold THEN 'awaiting_approval' ELSE 'processing' END;
    BEGIN
      INSERT INTO public.show_payouts (
        show_id, club_stripe_account_id, amount_cents, status, scheduled_date
      )
      VALUES (p_show_id, p_account_id, p_amount_cents, v_next, current_date)
      RETURNING id INTO v_id;
    EXCEPTION WHEN unique_violation THEN
      -- Another run inserted this show's live row first.
      RETURN jsonb_build_object('outcome', 'busy');
    END;
    RETURN jsonb_build_object(
      'outcome', CASE WHEN v_hold THEN 'awaiting_approval' ELSE 'claimed' END,
      'payout_id', v_id
    );
  END IF;

  IF v_row.status = 'pending' THEN
    v_next := CASE WHEN v_hold THEN 'awaiting_approval' ELSE 'processing' END;
    UPDATE public.show_payouts sp
       SET status = v_next,
           amount_cents = p_amount_cents,
           club_stripe_account_id = p_account_id
     WHERE sp.id = v_row.id;
    RETURN jsonb_build_object(
      'outcome', CASE WHEN v_hold THEN 'awaiting_approval' ELSE 'claimed' END,
      'payout_id', v_row.id
    );
  END IF;

  IF v_row.status = 'awaiting_approval' THEN
    UPDATE public.show_payouts sp
       SET amount_cents = p_amount_cents,
           club_stripe_account_id = p_account_id
     WHERE sp.id = v_row.id;
    RETURN jsonb_build_object('outcome', 'awaiting_approval', 'payout_id', v_row.id);
  END IF;

  IF v_row.status = 'approved' THEN
    IF v_row.approved_stripe_account_id = p_destination
       AND p_amount_cents <= v_row.approved_amount_cents THEN
      UPDATE public.show_payouts sp
         SET status = 'processing',
             amount_cents = p_amount_cents,
             club_stripe_account_id = p_account_id
       WHERE sp.id = v_row.id;
      RETURN jsonb_build_object(
        'outcome', 'claimed',
        'payout_id', v_row.id,
        'approved_amount_cents', v_row.approved_amount_cents
      );
    END IF;
    UPDATE public.show_payouts sp
       SET status = 'awaiting_approval',
           amount_cents = p_amount_cents,
           club_stripe_account_id = p_account_id,
           approved_at = NULL,
           approved_by = NULL,
           approved_amount_cents = NULL,
           approved_stripe_account_id = NULL,
           approval_reset_reason = CASE
             WHEN v_row.approved_stripe_account_id IS DISTINCT FROM p_destination
               THEN 'The club''s bank account changed after approval'
             ELSE format('The amount rose from %s to %s cents after approval',
                         v_row.approved_amount_cents, p_amount_cents)
           END
     WHERE sp.id = v_row.id;
    RETURN jsonb_build_object('outcome', 'approval_reset', 'payout_id', v_row.id);
  END IF;

  IF v_row.status = 'held' THEN
    -- Keep the hold and its reason; only the amount follows refunds, so the
    -- figure owed and the figure a site admin approves later stay current.
    UPDATE public.show_payouts sp
       SET amount_cents = p_amount_cents
     WHERE sp.id = v_row.id;
    RETURN jsonb_build_object('outcome', 'held', 'payout_id', v_row.id);
  END IF;

  -- processing or completed: another run has it, or it is done.
  RETURN jsonb_build_object('outcome', 'busy', 'payout_id', v_row.id);
END;
$$;

REVOKE ALL ON FUNCTION public.claim_show_payout_for_send(uuid, uuid, text, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_show_payout_for_send(uuid, uuid, text, integer)
  TO service_role;

COMMENT ON FUNCTION public.claim_show_payout_for_send(uuid, uuid, text, integer) IS
  'MYK9-2170 / MYK9-1959: the payout run''s only way into processing. Records awaiting_approval while the payout brake is on, or when this is the club''s first live payout (no completed live transfer yet).';

COMMIT;
