-- MYK9-2789 (follow-up of MYK9-2632, split by owner decision 2026-12-05; changes the MYK9-1930
-- design): an offline desk late entry that says the desk already holds its fee is refused, in
-- plain words, when the person syncing it may not record money on the show.
--
-- THE BUG. A paid desk late entry queued offline is a plain replicated INSERT into public.entries
-- (submitOfflineLateEntry), with registration_id NULL. If the syncing person may insert entries
-- on the show (public.can_manage_show, the entries_insert RLS predicate) but may not record money
-- there (private.can_record_show_payment, which is public.is_show_operator since MYK9-2632), the
-- insert is accepted and both money triggers skip the money without a word:
--   * private.entries_settle_attached_form_money (the entry got a form): RETURN NULL;
--   * private.entries_desk_payment_ledger (the dog has no owner, so no form): RETURN NULL.
-- The device sees the entry acknowledged, the form owes the fee, and the cash or check in the
-- box is never recorded. The desk never sees it in "could not be sent".
-- Who reaches it: a club admin with no secretary grant on the show's club (pre-existing), and
-- since MYK9-2632 a club admin of club X who is secretary of club Y. The current client refuses
-- this before queueing (useDeskPaymentRecordRight, MYK9-2656), so the path is an entry queued by
-- an older client, or by a device whose rights changed after the entry was queued.
--
-- THE FIX. A new BEFORE INSERT trigger, trg_zy_entries_refuse_unrecordable_desk_money, raises
--   42501 "You can't record a payment for this club's show."  HINT desk_payment_not_allowed
-- (the MYK9-2520 sentence and hint, so the client already knows them) when ALL of:
--   * the row arrives with no form (registration_id NULL), not soft-deleted, on a show;
--   * it says the money is already in hand: payment_status 'paid' with a desk method that both
--     money triggers would record (cash, check, secretary_paid, group_payment), and a fee above
--     zero;
--   * it is not card money (card_paid false), not a comp (comped false), and not a move-up
--     destination (moved_from_entry_id NULL: move_up_entry copies the root's money state and
--     records none);
--   * the caller manages the show (public.can_manage_show), so a caller RLS will refuse still
--     gets only the RLS refusal, exactly as trg_zz_entries_attach_entry_form decides it;
--   * and the caller may not record money on the show (private.can_record_show_payment).
-- A raise aborts the statement, so no entry, no form, no form change and no ledger row is left.
-- The replication upload then dead-letters the queued entry at once (42501 is a permission
-- refusal, not retried) into the desk's "could not be sent" notice, which shows the server's
-- sentence.
--
-- Named trg_zy_ so it fires after every other BEFORE INSERT trigger that shapes the row
-- (trg_entries_junior_fee sets the fee, trg_entries_derive_card_paid the card flag,
-- trg_entries_comp_payment_status_insert the comp memory) and BEFORE
-- trg_zz_entries_attach_entry_form, so a refused insert never creates a form or takes a
-- confirmation number (registration_confirmation_seq is not rolled back by the abort).
--
-- Who it does not touch:
--   * the postgres session (seed, migrations) and service_role (Stripe webhook, edge functions,
--     crons): no signed-in person, so can_manage_show is false;
--   * submit_show_entries: it inserts cash and check entries as 'pending' (the ledger core then
--     settles them), and refuses secretary_paid / group_payment money from a non-recorder itself
--     (MYK9-2520) before any insert;
--   * a 'pending' pay-at-show entry, a waived entry, a zero-fee entry: nothing to record;
--   * a caller who may record money: unchanged, the AFTER triggers record it once.
--
-- The bodies of entries_settle_attached_form_money and entries_desk_payment_ledger are not
-- changed: their own can_record_show_payment test stays as the second line (it still covers
-- an UPDATE that marks an entry paid, which this issue does not change).
--
-- Grants: the function is private and SECURITY DEFINER (it reads private.can_record_show_payment,
-- which has no grants); EXECUTE is revoked from PUBLIC, anon and authenticated, as for the other
-- MYK9-1930 trigger functions. A trigger function is called by the trigger, not by the caller.
--
-- Behavioural test: supabase/tests/myk9_2789_refuse_unrecordable_desk_money_test.sql.
--
-- ROLLBACK: DROP TRIGGER IF EXISTS trg_zy_entries_refuse_unrecordable_desk_money ON public.entries;
--           DROP FUNCTION IF EXISTS private.entries_refuse_unrecordable_desk_money();

CREATE OR REPLACE FUNCTION private.entries_refuse_unrecordable_desk_money()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.registration_id IS NOT NULL
     OR NEW.deleted_at IS NOT NULL
     OR NEW.show_id IS NULL
     OR NEW.payment_status IS DISTINCT FROM 'paid'
     OR NEW.payment_method IS NULL
     OR NEW.payment_method NOT IN ('cash', 'check', 'secretary_paid', 'group_payment')
     OR COALESCE(NEW.entry_fee, 0) <= 0
     OR NEW.card_paid IS TRUE
     OR NEW.comped IS TRUE
     OR NEW.moved_from_entry_id IS NOT NULL THEN
    RETURN NEW;
  END IF;

  -- A caller RLS will refuse gets the RLS refusal, not this one (the attach trigger's rule).
  IF NOT (SELECT public.can_manage_show(NEW.show_id)) THEN
    RETURN NEW;
  END IF;

  IF NOT (SELECT private.can_record_show_payment(NEW.show_id)) THEN
    RAISE EXCEPTION 'You can''t record a payment for this club''s show.'
      USING ERRCODE = '42501', HINT = 'desk_payment_not_allowed';
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION private.entries_refuse_unrecordable_desk_money() IS
  'MYK9-2789: BEFORE INSERT on entries. A formless desk entry that arrives paid (cash, check, secretary_paid, group_payment) with a fee above zero, from a caller who manages the show but may not record money on it (private.can_record_show_payment), is refused 42501 "You can''t record a payment for this club''s show." (HINT desk_payment_not_allowed), so the offline upload lands in "could not be sent" instead of the money being skipped silently. Fires before trg_zz_entries_attach_entry_form.';

REVOKE ALL ON FUNCTION private.entries_refuse_unrecordable_desk_money() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_zy_entries_refuse_unrecordable_desk_money ON public.entries;
CREATE TRIGGER trg_zy_entries_refuse_unrecordable_desk_money
  BEFORE INSERT ON public.entries
  FOR EACH ROW
  WHEN (NEW.registration_id IS NULL AND NEW.payment_status = 'paid')
  EXECUTE FUNCTION private.entries_refuse_unrecordable_desk_money();
