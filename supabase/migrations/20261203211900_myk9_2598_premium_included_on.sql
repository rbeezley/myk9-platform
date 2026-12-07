-- MYK9-2598 Phase 2: turn the "Premium is included" switch ON.
--
-- Plan: docs/plan-premium-free-at-launch.md (Server, step 5; Cutover, shape A).
-- Owner decision 2026-11-29: exhibitor Premium is free for everyone at launch.
-- 20261202214300 taught the server the switch and shipped it off. This migration
-- writes the one row. From the moment it commits:
--
--   * has_effective_premium_access answers true for every signed-in account, so all
--     20 Premium row-level policies admit a plain account's writes to its own dogs;
--   * reserve_askq_query gives every account the standard 10 questions a day;
--   * stripe-checkout refuses a subscription checkout (it reads the switch on every
--     request), so the switch and the refusal turn on in the same transaction.
--
-- Guard: it refuses, and changes nothing, while any paid subscription is active
-- (an exhibitor_profiles row with a paid tier and a future expiry, the same test
-- has_paid_or_granted_premium applies). Nobody should be paying for something
-- that is free. A lapsed paid tier (expiry in the past, or none) does not block.
--
-- This is step 2 of the five-step operator cutover in docs/entitlement-operations.md.
-- Step 1 (no Stripe subscription in active, past_due or trialing) happens BEFORE
-- the push; steps 3 to 5 (expire open subscription Checkout Sessions twice, re-check)
-- happen after it.
--
-- Writing the row: trg_guard_platform_settings_write admits only a site admin's
-- session or the service role, and a migration has neither, so the UPDATE runs under
-- SET LOCAL ROLE service_role, as 20261129033100_myk9_1957_stripe_nightly_reconcile
-- does. updated_at records the change; updated_by is NULL because no person made it
-- (the same "NULL means a service_role or SQL-console change" rule the payout brake
-- stamp uses).
--
-- supabase/tests/myk9_2598_premium_included_on_test.sql runs the text between the
-- cutover:begin and cutover:end markers, in both directions. Keep the markers.
--
-- Rolling back: set premium_included to false (a site admin's update, or another
-- migration written this way). Paid behaviour returns everywhere within five minutes,
-- with no deploy. That needs the owner's go-ahead each time.

BEGIN;

-- cutover:begin
DO $$
DECLARE
  v_active_paid integer;
BEGIN
  SELECT count(*)
    INTO v_active_paid
  FROM public.exhibitor_profiles ep
  WHERE ep.subscription_tier IN ('premium', 'pro')
    AND ep.subscription_expires_at IS NOT NULL
    AND ep.subscription_expires_at > now();

  IF v_active_paid > 0 THEN
    RAISE EXCEPTION USING
      errcode = 'MK598',
      message = format(
        'premium_included was not turned on: %s paid subscription(s) still active.',
        v_active_paid
      ),
      detail = 'An exhibitor_profiles row has subscription_tier premium or pro with a future subscription_expires_at.',
      hint = 'A person settles each paid subscription first (docs/entitlement-operations.md, cutover step 1). Any refund needs their approval.';
  END IF;
END
$$;

SET LOCAL ROLE service_role;
UPDATE public.platform_settings
   SET premium_included = true,
       updated_at = now(),
       updated_by = NULL
 WHERE id = true;
RESET ROLE;

-- A missing settings row would leave the switch reading as off with no error.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.platform_settings ps WHERE ps.id = true AND ps.premium_included
  ) THEN
    RAISE EXCEPTION USING
      errcode = 'MK598',
      message = 'premium_included was not turned on: the platform_settings row is missing.';
  END IF;
END
$$;
-- cutover:end

COMMIT;

NOTIFY pgrst, 'reload schema';

-- Verify against the APPLIED database, never the text above:
--
--   select premium_included, updated_at, updated_by from public.platform_settings;
--     -- true, the push time, NULL
