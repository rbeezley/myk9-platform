-- MYK9-2790: a club admin's "Free entry" no longer rolls back.
--
-- submit_show_entries admits a show official (site admin, show secretary, or club admin of the
-- show's club) for a waived ("Free entry") submission. After inserting the waived entries it
-- moves the zero-balance form from 'pending' to 'waived'. restrict_payment_status_update
-- refused that move unless the caller operates the show (public.is_show_operator: a club-wide
-- secretary of the show's club, or a site admin), so a club admin's whole submission rolled
-- back. MYK9-2632 kept that rule and added a case (a club admin who is secretary elsewhere).
--
-- What changes: restrict_payment_status_update accepts one more derived move, beside the
-- MYK9-1634/1637/1961 ones: 'pending' -> 'waived' on a form that has at least one live entry,
-- whose live entries are all waived, whose total is 0, and which holds no money (paid less
-- refunded is 0, no card money). That is the state the database derives for such a form, and
-- it moves no money. Anything else (a form that owes or holds money, a form with no entries)
-- still needs an operator and is refused 42501. The rest of the body is copied verbatim from
-- 20261205050300_myk9_2632_show_operator_rule.sql.
--
-- Live database (read-only, 2026-12-05): no pending form has all-waived live entries, so no
-- existing row is affected; no backfill.
--
-- Grants: restated as live (trigger function; service_role only).
--
-- Behavioural test: supabase/tests/myk9_2790_free_entry_waived_test.sql.
--
-- ROLLBACK: re-apply the restrict_payment_status_update body from
-- 20261205050300_myk9_2632_show_operator_rule.sql (identical except this one block).

BEGIN;

CREATE OR REPLACE FUNCTION public.restrict_payment_status_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
    -- Allow service_role (edge functions, Stripe webhooks) to bypass
    IF (SELECT current_setting('role', true)) = 'service_role' THEN
        RETURN NEW;
    END IF;

    -- Allow platform_admin and site_admin to bypass
    IF (SELECT public.is_platform_admin()) THEN
        RETURN NEW;
    END IF;

    -- MYK9-2632: a form moves to another show only in the hands of someone who operates both
    -- shows, whatever else the update changes, so a paid or waived status cannot be carried
    -- across clubs by a move alone. No app path moves a form between shows. Code that runs with
    -- no signed-in caller (migrations, seeds, cron) is not a person moving a form, and is
    -- exempt; an anonymous request has no UPDATE path on enrollments.
    IF NEW.show_id IS DISTINCT FROM OLD.show_id
       AND (SELECT auth.uid()) IS NOT NULL
       AND NOT ((SELECT public.is_show_operator(OLD.show_id))
                AND (SELECT public.is_show_operator(NEW.show_id))) THEN
        RAISE EXCEPTION 'You can''t move an entry form to another show.'
            USING ERRCODE = '42501',
                  HINT = 'enrollment_show_move_not_allowed';
    END IF;

    IF NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
        -- MYK9-2632: a secretary of THIS form's show's club (public.is_show_operator). Was
        -- has_role('secretary'): a secretary of any club. A move was checked on both shows above.
        IF (SELECT public.is_show_operator(NEW.show_id)) THEN
            RETURN NEW;
        END IF;

        -- MYK9-1634/1637: an exhibitor's own add-on onto a settled form reopens it in
        -- private.refresh_enrollment_money(), inside the exhibitor's request. That one
        -- change is allowed: settled -> 'pending' on a form whose total (already derived by
        -- trg_enrollments_derive_total) exceeds the money received, desk and card. It is
        -- the state the database derives for that form, and moves no money.
        --
        -- MYK9-1961: the same move from a refunded form (refunded / partial_refund), whose
        -- later add-on it no longer covers (owner decision 2, 2026-11-13).
        IF NEW.payment_status = 'pending'
           AND OLD.payment_status IN ('paid', 'paid_by_cash', 'paid_by_check', 'waived',
                                      'refunded', 'partial_refund')
           AND COALESCE(NEW.total_amount, 0)
               > (COALESCE(NEW.paid_amount, 0) - COALESCE(NEW.refund_amount, 0)) * 100
                 + NEW.card_covered_cents THEN
            RETURN NEW;
        END IF;

        -- MYK9-1637: the other derived move, 'pending' -> 'paid' when the form's card money
        -- grew and now covers it (a capture). card_covered_cents is recomputed from
        -- succeeded orders by trg_enrollments_derive_total before this guard runs, so no
        -- caller can make it grow by writing it.
        IF NEW.payment_status = 'paid'
           AND OLD.payment_status = 'pending'
           AND NEW.card_covered_cents > OLD.card_covered_cents
           AND (COALESCE(NEW.paid_amount, 0) - COALESCE(NEW.refund_amount, 0)) * 100
                 + NEW.card_covered_cents >= COALESCE(NEW.total_amount, 0) THEN
            RETURN NEW;
        END IF;

        -- MYK9-1961 (owner decision 1, 2026-11-13): the settle of
        -- private.refresh_enrollment_money, inside an exhibitor's own add-on, class change or
        -- removal: pending / refunded / partial_refund -> 'paid' when what the form owes or
        -- its card money just changed and the money received, desk and card, covers a
        -- non-zero total. Both figures are recomputed (from the entries and from succeeded
        -- orders) by trg_enrollments_derive_total before this guard runs, and the money
        -- columns have their own guard, so a direct UPDATE cannot change either one: it
        -- meets the "changed" test only where the stored figures were stale, and then the
        -- move is the state the database derives for the form. It moves no money.
        IF NEW.payment_status = 'paid'
           AND OLD.payment_status IN ('pending', 'refunded', 'partial_refund')
           AND (NEW.total_amount IS DISTINCT FROM OLD.total_amount
                OR NEW.card_covered_cents IS DISTINCT FROM OLD.card_covered_cents)
           AND COALESCE(NEW.total_amount, 0) > 0
           AND (COALESCE(NEW.paid_amount, 0) - COALESCE(NEW.refund_amount, 0)) * 100
                 + NEW.card_covered_cents >= COALESCE(NEW.total_amount, 0) THEN
            RETURN NEW;
        END IF;

        -- MYK9-2790: the Free-entry settle of submit_show_entries: 'pending' -> 'waived' on a
        -- form whose live entries are all waived and which holds no money (desk or card). A
        -- show official who may submit a Free entry (a club admin of the show's club) is not
        -- always an operator, and without this the whole submission rolled back. The entries
        -- test is the database's own: waived entries never count toward what a form owes, so
        -- 'waived' is the state it derives for such a form, and the move changes no money.
        -- A form that owes or holds money, or has a live entry that is not waived, still
        -- needs an operator. Entries' payment_status has its own guards
        -- (trg_entries_protect_payment_fields*), so a caller cannot make the test true.
        IF NEW.payment_status = 'waived'
           AND OLD.payment_status = 'pending'
           AND COALESCE(NEW.total_amount, 0) = 0
           AND COALESCE(NEW.paid_amount, 0) - COALESCE(NEW.refund_amount, 0) = 0
           AND COALESCE(NEW.card_covered_cents, 0) = 0
           AND EXISTS (SELECT 1 FROM public.entries e
                        WHERE e.registration_id = NEW.id
                          AND e.deleted_at IS NULL)
           AND NOT EXISTS (SELECT 1 FROM public.entries e
                            WHERE e.registration_id = NEW.id
                              AND e.deleted_at IS NULL
                              AND e.payment_status IS DISTINCT FROM 'waived') THEN
            RETURN NEW;
        END IF;

        -- MYK9-2632: 42501 in plain words. Only a secretary of the show's club changes a
        -- form's payment status by hand.
        RAISE EXCEPTION 'You can''t change the payment status of an entry form for this club''s show.'
            USING ERRCODE = '42501',
                  HINT = 'payment_status_not_allowed';
    END IF;

    RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.restrict_payment_status_update() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.restrict_payment_status_update() TO service_role;

COMMIT;
