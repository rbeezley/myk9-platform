-- MYK9-2539: a site admin can read any club's reconciliation at club scope.
--
-- Owner decision 4 (2026-11-28, MYK9-2538): "Yes, read any club". On a club's Payments tab the
-- show-by-show money card makes three reads. club_show_payout_figures already admits a site
-- admin (private.can_administer_club); financial_reconciliation_orders and
-- financial_reconciliation_payouts at club scope refused one, because the shared authorizer
-- required is_club_admin(p_club_id). The card then said it could not load.
--
-- This changes ONLY the club branch of the authorizer, from is_club_admin(p_club_id) to
-- private.can_administer_club(p_club_id): it admits a site admin, and it requires a club-wide
-- grant (user_roles.show_id IS NULL) and a live account, where is_club_admin accepted a
-- club_admin grant scoped to one show. Signature, STABLE, search_path, the platform and show branches and every
-- error text are restated byte-for-byte from the live body (20260717130000, the only migration
-- that defines it). Its callers are all STABLE SECURITY DEFINER reads:
-- financial_reconciliation_summary, financial_reconciliation_orders and
-- financial_reconciliation_payouts. Nothing that approves, holds, refunds or pays out calls it,
-- so who can move money does not change.
--
-- Grants: the function is internal to its SECURITY DEFINER callers. 20260717130000 revoked only
-- PUBLIC, so default privileges left anon and authenticated with EXECUTE; the end of this file
-- revokes both and keeps service_role.
--
-- Behavioural test: supabase/tests/myk9_2539_site_admin_club_reconciliation_test.sql.

CREATE OR REPLACE FUNCTION public._financial_reconciliation_authorize(
  p_scope   text,
  p_club_id uuid,
  p_show_id uuid
)
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
BEGIN
  IF p_scope = 'platform' THEN
    IF NOT (SELECT public.is_site_admin()) THEN
      RAISE EXCEPTION 'Not authorized for platform financial scope'
        USING ERRCODE = '42501';
    END IF;
  ELSIF p_scope = 'club' THEN
    IF p_club_id IS NULL THEN
      RAISE EXCEPTION 'club financial scope requires a club id'
        USING ERRCODE = '22004';
    END IF;
    -- MYK9-2539: the same rule club_show_payout_figures uses for reads
    -- (private.can_administer_club): a site admin, or a club-wide club_admin grant on this
    -- club, from an account that can sign in. A club_admin grant scoped to one show no longer
    -- opens the whole club's money. Read-only; approvals and payouts authorize separately.
    IF NOT (SELECT private.can_administer_club(p_club_id)) THEN
      RAISE EXCEPTION 'Not authorized for this club financial scope'
        USING ERRCODE = '42501';
    END IF;
  ELSIF p_scope = 'show' THEN
    IF p_show_id IS NULL THEN
      RAISE EXCEPTION 'show financial scope requires a show id'
        USING ERRCODE = '22004';
    END IF;
    IF NOT (SELECT public.can_manage_show(p_show_id)) THEN
      RAISE EXCEPTION 'Not authorized for this show financial scope'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unknown financial scope: %', p_scope
      USING ERRCODE = '22023';
  END IF;
END;
$$;

-- Grant decision (migrationGrantDecisionContract): internal to its SECURITY DEFINER callers,
-- which run as the owner, so no client role executes it directly. The live ACL had anon and
-- authenticated EXECUTE from default privileges; this closes that.
REVOKE ALL ON FUNCTION public._financial_reconciliation_authorize(text, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._financial_reconciliation_authorize(text, uuid, uuid)
  TO service_role;
