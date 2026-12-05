-- MYK9-2736: Pulls can record "No refund" for a removed class paid at the desk (check or cash),
-- not only for a card-paid one.
-- Plan: docs/plan-pulls-desk-refund-per-class.md (PR #4820); owner decisions 2026-12-04 on
-- MYK9-2736: (3) "No refund" on a desk class sends the same email with the reason as a card
-- denial; (4) after a decision a pull or withdrawal stays on Pulls showing it, like a card row,
-- and a secretary removal or no-show leaves the list.
-- Owner, 2026-12-05 (after Codex round 3 on PR #4877): ship "No refund" only. The one-class
-- desk refund (money) is taken out and refiled to follow the Financial Report work.
--
-- Changes only the status arm of public.set_entry_refund_decision (latest definition
-- 20261120223700): the `payment_method <> 'online'` test is dropped, so a removed, paid,
-- unrefunded class may be denied whatever its method. Authorization, the row lock, the
-- idempotent second call and the denial email are unchanged. Moves no money.

CREATE OR REPLACE FUNCTION public.set_entry_refund_decision(
  p_entry_id uuid,
  p_decision text,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_id uuid;
  v_club_id uuid;
  v_entry_status text;
  v_payment_method text;
  v_payment_status text;
  v_refund_amount numeric;
  v_refund_decision text;
  v_reason text := btrim(coalesce(p_reason, ''), E' \t\r\n');
BEGIN
  IF p_decision <> 'denied' THEN
    RAISE EXCEPTION 'unsupported refund decision: %', p_decision
      USING ERRCODE = '22023';
  END IF;

  IF v_reason = '' THEN
    RAISE EXCEPTION 'a denied refund needs a reason'
      USING ERRCODE = '22023';
  END IF;

  SELECT e.show_id,
         s.club_id,
         e.entry_status,
         e.payment_method,
         e.payment_status,
         e.refund_amount,
         e.refund_decision
    INTO v_show_id,
         v_club_id,
         v_entry_status,
         v_payment_method,
         v_payment_status,
         v_refund_amount,
         v_refund_decision
    FROM public.entries e
    JOIN public.shows s ON s.id = e.show_id
   WHERE e.id = p_entry_id
     AND e.deleted_at IS NULL
     FOR UPDATE OF e;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'entry % not found', p_entry_id
      USING ERRCODE = '22023';
  END IF;

  IF NOT (
    public.is_site_admin()
    OR public.is_show_secretary(v_show_id)
    OR (v_club_id IS NOT NULL AND public.is_club_admin(v_club_id))
  ) THEN
    RAISE EXCEPTION 'not authorized to decide refund for entry %', p_entry_id
      USING ERRCODE = '42501';
  END IF;

  -- MYK9-2736: a removed class that is paid and unrefunded, by card OR at the desk. The card
  -- arm is still `refundToDecideRemoval`'s (the count reads only that); a desk-paid class
  -- (check or cash) may now record "No refund" too (owner, 2026-12-04). A refunded class is
  -- 'refunded', so the paid test refuses it. Every arm COALESCEs because
  -- three-valued logic fails OPEN here.
  IF COALESCE(v_payment_status, '') <> 'paid'
     OR COALESCE(v_refund_amount, 0) > 0
     OR COALESCE(v_entry_status, '') NOT IN ('scratched', 'withdrawn', 'absent') THEN
    RAISE EXCEPTION 'entry % is not an unresolved paid pull, withdrawal, removal or no-show', p_entry_id
      USING ERRCODE = '22023';
  END IF;

  -- Already denied (a double click, a second tab): the first denial and its email stand.
  IF v_refund_decision = 'denied' THEN
    RETURN;
  END IF;

  UPDATE public.entries
     SET refund_decision = 'denied',
         refund_decision_reason = v_reason,
         refund_decided_at = now(),
         refund_decided_by = auth.uid(),
         updated_at = now()
   WHERE id = p_entry_id;

  -- Telling the exhibitor must never block recording the decision.
  BEGIN
    PERFORM public.queue_refund_denied_email(p_entry_id, auth.uid());
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'set_entry_refund_decision: could not queue the denial email: % (%)',
      SQLERRM, SQLSTATE;
  END;
END;
$$;

COMMENT ON FUNCTION public.set_entry_refund_decision(uuid, text, text) IS
  'MYK9-2249/2736: records a person''s explicit "Deny refund" (card) or "No refund" (check or cash) WITH the reason typed (required, non-blank) for a removed, paid, unrefunded class, and queues one held refund_denied email each for the dog''s owner and the entry''s handler (never the caller). Moves no money.';

REVOKE EXECUTE ON FUNCTION public.set_entry_refund_decision(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_entry_refund_decision(uuid, text, text)
  TO authenticated, service_role;
