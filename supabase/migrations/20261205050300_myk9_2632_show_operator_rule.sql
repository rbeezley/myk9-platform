-- MYK9-2632 (docs/plan-one-rule-one-place.md, Rule 3, phase 3a): one server rule for "staff on
-- this show", and recording money needs a secretary of THIS show's club.
--
-- Before this migration two money checks asked "is she a secretary anywhere?":
--   * private.can_record_show_payment was is_show_office_manager(show) AND has_role('secretary').
--     has_role takes no club, so a club admin of club X who is secretary of club Y could record
--     a payment on X's show.
--   * restrict_payment_status_update (BEFORE UPDATE on enrollments) let ANY secretary, of any
--     club, change any form's payment_status the row policies let her update. That includes her
--     own form as an exhibitor at another club's show.
--
-- What changes:
--   1. public.can_manage_show(show) is the one predicate for "staff on this show".
--      public.is_show_office_manager(show) becomes an alias for it. The two bodies were already
--      the same rule (is_platform_admin() is is_site_admin()), so no answer changes; the copy is
--      gone, so the two can no longer drift.
--   2. New public.is_show_operator(show): staff on the show AND a secretary of the show's club,
--      or a site admin. Staff on the show is implied by the secretary grant (a club-wide
--      secretary grant satisfies is_trial_secretary(club), one arm of can_manage_show), so the
--      body is the site-admin test OR an active, unexpired, CLUB-WIDE (user_roles.show_id IS
--      NULL) `secretary` grant on the show's club. Owner decision R3-b (2026-12-01): a secretary
--      pinned to one show does not count. Owner decision (2026-12-05, after Codex round 2): the
--      literal `secretary` role only, not `trial_secretary`, which has no row in public.roles
--      and which the rest of the desk-payment flow (the paid choices, submit_show_entries'
--      is_show_secretary) does not admit either.
--   3. private.can_record_show_payment(show) is is_show_operator(show). Every money path reads it:
--      record_enrollment_payment, mark_enrollment_paid_online, desk_form_due_cents,
--      submit_show_entries (MYK9-2520 refusal), entries_desk_payment_ledger and
--      entries_settle_attached_form_money. Their bodies are untouched.
--   4. restrict_payment_status_update: the "any secretary" bypass becomes "an operator of this
--      form's show", tested on both OLD.show_id and NEW.show_id so a form cannot be carried to
--      another show by someone who operates only one of them. The test moves inside the
--      payment_status-changed branch, so an update that leaves the status alone calls nothing
--      new. The refusal is now 42501 in plain words (was P0001 with a developer message), so an
--      offline-queued change refused on upload dead-letters at once into "could not be sent"
--      as a permission refusal instead of retrying to the cap. Every derived move it allows
--      (MYK9-1634/1637/1961) is copied verbatim. SA-027: its search_path becomes '' and its one
--      unqualified call (is_platform_admin) is qualified, as the accepted-risk decision requires
--      when the function is edited.
--   5. The same trigger refuses moving a form to another show (a show_id change) unless the
--      caller operates BOTH shows, whatever else the update changes. No app path moves a form
--      between shows; without this, a secretary who may update a form at another club (her own,
--      as an exhibitor) could carry its paid or waived status to a show of her club.
--   6. restrict_enrollment_money_columns (paid_amount, discount_amount, refund columns, INSERT
--      and UPDATE): its "any secretary" bypass (has_role('secretary')) becomes the same operator
--      rule, on the form's show (and its old show, if a move). Before, a secretary of another
--      club could write those columns on a form she manages but may not record money on, and a
--      club-wide trial_secretary whom can_record_show_payment admits was refused the amount
--      update the ledger RPC makes. Its postgres-session, service_role and site-admin bypasses
--      are unchanged; the refusal stays 42501, now in plain words.
--
-- Not changed, by owner decision (2026-12-05, on MYK9-2632): private.can_administer_club keeps
-- requiring a club-wide club_admin grant. R3-a (a show-pinned club_admin grant counts club-wide,
-- is_show_club_admin) governs staff rights on the club's shows; it does not open the club's money
-- or the appointing of club admins to a show-pinned admin (MYK9-2539's boundary stands). No live
-- grant is show-pinned (2026-12-05).
--
-- Who loses access (live database, read-only, 2026-12-05): nobody. Active grants are 3 club-wide
-- secretary, 3 club-wide club_admin and 3 site_admin; none is show-pinned. No person holds a
-- secretary grant in one club and is staff on another club's show, so
-- can_record_show_payment's answer changes for no live person and no show. The trigger change
-- touches one secretary, who can no longer hand-set the payment status of their own 2 forms as
-- an exhibitor at other clubs' shows: the leak this closes, not show-day access.
--
-- Expiry: every predicate here honours user_roles.expires_at (is_site_admin, is_trial_secretary,
-- is_show_club_admin all test it).
--
-- Grants: can_record_show_payment keeps its ACL (private, no grants). is_show_office_manager and
-- restrict_payment_status_update restate their live ACLs below. is_show_operator is new: EXECUTE for authenticated and service_role, revoked from
-- PUBLIC and anon, like can_manage_show.
--
-- Behavioural test: supabase/tests/myk9_2632_show_operator_rule_test.sql.
--
-- ROLLBACK: a new migration that restores these four bodies (taken from the live database,
-- 2026-12-05, identical to 20261113222900 / 20261201183700 / 20261114013900 / 20260717120000)
-- and the show_payments_select policy (20260925181937), and drops public.is_show_operator once
-- nothing calls it.
--
--   CREATE OR REPLACE FUNCTION public.is_show_office_manager(check_show_id uuid)
--    RETURNS boolean
--    LANGUAGE sql
--    STABLE SECURITY DEFINER
--    SET search_path TO ''
--   AS $function$
--     SELECT EXISTS (
--       SELECT 1
--       FROM public.shows s
--       WHERE s.id = check_show_id
--         AND (
--           (SELECT public.is_site_admin())
--           OR (SELECT public.is_show_club_admin(s.id))
--           OR (SELECT public.is_trial_secretary(s.club_id))
--         )
--     );
--   $function$
--
--
--   CREATE OR REPLACE FUNCTION private.can_record_show_payment(p_show_id uuid)
--    RETURNS boolean
--    LANGUAGE sql
--    STABLE SECURITY DEFINER
--    SET search_path TO ''
--   AS $function$
--     SELECT (SELECT public.is_site_admin())
--         OR ((SELECT public.is_show_office_manager(p_show_id))
--             AND (SELECT public.has_role('secretary'::text)));
--   $function$
--
--
--   CREATE OR REPLACE FUNCTION public.restrict_payment_status_update()
--    RETURNS trigger
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO 'public', 'pg_temp'
--   AS $function$
--   BEGIN
--       -- Allow service_role (edge functions, Stripe webhooks) to bypass
--       IF (SELECT current_setting('role', true)) = 'service_role' THEN
--           RETURN NEW;
--       END IF;
--
--       -- Allow platform_admin and site_admin to bypass
--       IF (SELECT is_platform_admin()) THEN
--           RETURN NEW;
--       END IF;
--
--       -- Allow secretaries to bypass
--       IF (SELECT has_role('secretary'::text)) THEN
--           RETURN NEW;
--       END IF;
--
--       IF NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
--           -- MYK9-1634/1637: an exhibitor's own add-on onto a settled form reopens it in
--           -- private.refresh_enrollment_money(), inside the exhibitor's request. That one
--           -- change is allowed: settled -> 'pending' on a form whose total (already derived by
--           -- trg_enrollments_derive_total) exceeds the money received, desk and card. It is
--           -- the state the database derives for that form, and moves no money.
--           --
--           -- MYK9-1961: the same move from a refunded form (refunded / partial_refund), whose
--           -- later add-on it no longer covers (owner decision 2, 2026-11-13).
--           IF NEW.payment_status = 'pending'
--              AND OLD.payment_status IN ('paid', 'paid_by_cash', 'paid_by_check', 'waived',
--                                         'refunded', 'partial_refund')
--              AND COALESCE(NEW.total_amount, 0)
--                  > (COALESCE(NEW.paid_amount, 0) - COALESCE(NEW.refund_amount, 0)) * 100
--                    + NEW.card_covered_cents THEN
--               RETURN NEW;
--           END IF;
--
--           -- MYK9-1637: the other derived move, 'pending' -> 'paid' when the form's card money
--           -- grew and now covers it (a capture). card_covered_cents is recomputed from
--           -- succeeded orders by trg_enrollments_derive_total before this guard runs, so no
--           -- caller can make it grow by writing it.
--           IF NEW.payment_status = 'paid'
--              AND OLD.payment_status = 'pending'
--              AND NEW.card_covered_cents > OLD.card_covered_cents
--              AND (COALESCE(NEW.paid_amount, 0) - COALESCE(NEW.refund_amount, 0)) * 100
--                    + NEW.card_covered_cents >= COALESCE(NEW.total_amount, 0) THEN
--               RETURN NEW;
--           END IF;
--
--           -- MYK9-1961 (owner decision 1, 2026-11-13): the settle of
--           -- private.refresh_enrollment_money, inside an exhibitor's own add-on, class change or
--           -- removal: pending / refunded / partial_refund -> 'paid' when what the form owes or
--           -- its card money just changed and the money received, desk and card, covers a
--           -- non-zero total. Both figures are recomputed (from the entries and from succeeded
--           -- orders) by trg_enrollments_derive_total before this guard runs, and the money
--           -- columns have their own guard, so a direct UPDATE cannot change either one: it
--           -- meets the "changed" test only where the stored figures were stale, and then the
--           -- move is the state the database derives for the form. It moves no money.
--           IF NEW.payment_status = 'paid'
--              AND OLD.payment_status IN ('pending', 'refunded', 'partial_refund')
--              AND (NEW.total_amount IS DISTINCT FROM OLD.total_amount
--                   OR NEW.card_covered_cents IS DISTINCT FROM OLD.card_covered_cents)
--              AND COALESCE(NEW.total_amount, 0) > 0
--              AND (COALESCE(NEW.paid_amount, 0) - COALESCE(NEW.refund_amount, 0)) * 100
--                    + NEW.card_covered_cents >= COALESCE(NEW.total_amount, 0) THEN
--               RETURN NEW;
--           END IF;
--
--           -- Block any other attempt to change payment_status by unprivileged users
--           RAISE EXCEPTION 'payment_status can only be modified by the service role, a platform admin, or a secretary';
--       END IF;
--
--       RETURN NEW;
--   END;
--   $function$
--
--

--   CREATE OR REPLACE FUNCTION public.restrict_enrollment_money_columns()
--    RETURNS trigger
--    LANGUAGE plpgsql
--    SECURITY DEFINER
--    SET search_path TO ''
--   AS $function$
--   begin
--     -- Reaching here means a guarded money column is being written (trigger
--     -- WHEN clauses do the change detection).
--     if session_user = 'postgres'
--       or (select current_setting('role', true)) = 'service_role'
--     then
--       return new;
--     end if;
--     if (select public.is_platform_admin()) then
--       return new;
--     end if;
--     if (select public.has_role('secretary'::text)) then
--       return new;
--     end if;
--     raise exception
--       'paid_amount, discount_amount, and refund columns on enrollments can only be modified by the service role, a platform admin, or a secretary'
--       using errcode = '42501';
--   end;
--   $function$
--

CREATE OR REPLACE FUNCTION public.is_show_operator(check_show_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- Staff on this show (public.can_manage_show) AND a secretary of this show's club, or a site
  -- admin. A club-wide secretary grant on the show's club is itself staff on the show (it
  -- satisfies is_trial_secretary(club)), so that conjunction is just the grant: the `secretary`
  -- role, active, unexpired, club-wide (show_id IS NULL), on the show's club.
  SELECT EXISTS (
    SELECT 1
    FROM public.shows s
    WHERE s.id = check_show_id
      AND (
        (SELECT public.is_site_admin())
        OR EXISTS (
          SELECT 1
          FROM public.user_roles ur
          JOIN public.roles r ON r.id = ur.role_id
          WHERE ur.auth_user_id = (SELECT auth.uid())
            AND r.name = 'secretary'
            AND ur.is_active = true
            AND ur.show_id IS NULL
            AND ur.club_id = s.club_id
            AND (ur.expires_at IS NULL OR ur.expires_at > now())
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_show_operator(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_show_operator(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.is_show_operator(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_show_office_manager(check_show_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- MYK9-2632: an alias. public.can_manage_show is the one "staff on this show" rule.
  SELECT public.can_manage_show(check_show_id);
$$;

-- Restated from the live ACL (20261113222900 era): authenticated and service_role only.
REVOKE ALL ON FUNCTION public.is_show_office_manager(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_show_office_manager(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.can_record_show_payment(p_show_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- MYK9-2632: a site admin, or a club-wide secretary of THIS show's club.
  SELECT (SELECT public.is_show_operator(p_show_id));
$$;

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

        -- MYK9-2632: 42501 in plain words. Only a secretary of the show's club changes a
        -- form's payment status by hand.
        RAISE EXCEPTION 'You can''t change the payment status of an entry form for this club''s show.'
            USING ERRCODE = '42501',
                  HINT = 'payment_status_not_allowed';
    END IF;

    RETURN NEW;
END;
$function$;

-- Restated from 20261114013900: a trigger function, service_role only.
REVOKE ALL ON FUNCTION public.restrict_payment_status_update() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.restrict_payment_status_update() TO service_role;

CREATE OR REPLACE FUNCTION public.restrict_enrollment_money_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
begin
  -- Reaching here means a guarded money column is being written (trigger
  -- WHEN clauses do the change detection).
  if session_user = 'postgres'
    or (select current_setting('role', true)) = 'service_role'
  then
    return new;
  end if;
  if (select public.is_platform_admin()) then
    return new;
  end if;
  -- MYK9-2632: a secretary of THIS form's show's club (public.is_show_operator), on its show
  -- and, for a move, on the show it leaves. Was the role test with no club: a secretary of any
  -- club.
  if (select public.is_show_operator(new.show_id))
     and (tg_op = 'INSERT'
          or new.show_id is not distinct from old.show_id
          or (select public.is_show_operator(old.show_id)))
  then
    return new;
  end if;
  raise exception
    'You can''t change the money on an entry form for this club''s show.'
    using errcode = '42501',
          hint = 'enrollment_money_not_allowed';
end;
$function$;

-- Restated from 20260718140000: a trigger function, service_role only.
REVOKE ALL ON FUNCTION public.restrict_enrollment_money_columns() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.restrict_enrollment_money_columns() TO service_role;

-- MYK9-2632 speed (plan step 7). show_payments_select called is_show_office_manager(show_id) once
-- per row; the alias above adds one more function call to each. Timed locally as a club
-- secretary over one show's 500 ledger rows: 194 ms before this migration, 225 ms with the alias
-- alone, under 1 ms with this policy.
-- Same swap MYK9-2577 made on judge_assignments_select: the per-row call becomes a set the
-- planner computes once. public.entry_enrollment_select_show_ids() is the same set as
-- is_show_office_manager (20261128235700 restates it arm by arm: site admin, any club_admin row
-- of the show's club, a club-wide secretary or trial_secretary row). A NULL show_id is admitted
-- by neither. Copied from 20260925181937 (the only migration that defines this policy); only the
-- second arm changes. Still TO authenticated, so anon never reaches it.
DROP POLICY IF EXISTS show_payments_select ON public.show_payments;
CREATE POLICY show_payments_select ON public.show_payments
  FOR SELECT TO authenticated
  USING (
    (SELECT public.is_site_admin())
    OR show_id IN (SELECT public.entry_enrollment_select_show_ids())
  );
