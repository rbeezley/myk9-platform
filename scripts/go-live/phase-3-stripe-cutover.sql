-- Go Live Runbook Phase 3 Stripe cutover database evidence checklist.
-- Read-only by design. Run only after approval with a read-capable DB URL.

\set ON_ERROR_STOP on

BEGIN TRANSACTION READ ONLY;

WITH checks(ordinal, check_key, ok, detail) AS (
  SELECT
    1,
    'stripe_customers_livemode_column',
    count(*) = 1,
    count(*)::text || ' matching columns'
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'stripe_customers'
    AND column_name = 'livemode'

  UNION ALL

  SELECT
    2,
    'club_stripe_accounts_livemode_column',
    count(*) = 1,
    count(*)::text || ' matching columns'
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'club_stripe_accounts'
    AND column_name = 'livemode'

  UNION ALL

  SELECT
    3,
    'stripe_customers_sandbox_rows_after_purge',
    count(*) = 0,
    count(*)::text || ' sandbox cached rows'
  FROM public.stripe_customers
  WHERE livemode = false

  UNION ALL

  SELECT
    4,
    'exhibitor_profiles_cached_customer_ids_after_purge',
    count(*) = 0,
    count(*)::text || ' cached customer ids with no live customer row'
  FROM public.exhibitor_profiles ep
  WHERE ep.stripe_customer_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.stripe_customers sc
      WHERE sc.stripe_customer_id = ep.stripe_customer_id
        AND sc.livemode = true
    )

  UNION ALL

  SELECT
    5,
    'club_stripe_accounts_sandbox_rows_after_purge',
    count(*) = 0,
    count(*)::text || ' sandbox rows with no payout history (runbook 3.4 keeps the ones with history)'
  FROM public.club_stripe_accounts a
  WHERE a.livemode = false
    AND NOT EXISTS (
      SELECT 1
      FROM public.show_payouts sp
      WHERE sp.club_stripe_account_id = a.id
    )

  UNION ALL

  SELECT
    6,
    'sandbox_payout_history_completed_only',
    count(*) = 0,
    count(*)::text || ' unfinished payouts on sandbox club accounts (runbook 3.2a step 4)'
  FROM public.show_payouts sp
  JOIN public.club_stripe_accounts a ON a.id = sp.club_stripe_account_id
  WHERE a.livemode = false
    AND sp.status <> 'completed'

  UNION ALL

  SELECT
    7,
    'nightly_show_payouts_cron_active',
    count(*) > 0,
    count(*)::text || ' active cron rows'
  FROM cron.job
  WHERE jobname = 'nightly-show-payouts'
    AND active
)
SELECT
  CASE WHEN ok THEN 'ok' ELSE 'fail' END AS status,
  check_key,
  detail
FROM checks
ORDER BY ordinal;

ROLLBACK;
