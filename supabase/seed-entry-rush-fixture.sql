-- ============================================================================
-- MYK9-3024 entry-opening rush fixture  (myK9Show / Supabase project sojmvhhwsjxmfistvzbe)
-- ----------------------------------------------------------------------------
-- WHAT THIS IS
--   The club, show, trial and classes for the entry-rush load test: one clearly
--   named test club with a Stripe TEST-MODE sandbox account row, one published show
--   whose entries are open now, one trial, and four classes, one per element because a trial rejects a repeated class (the first two limited
--   to 40 entries so the full-class and waitlist paths run).
--   The test exhibitors and their dogs are created by
--   apps/myk9show/scripts/entry-rush-fixture.ts (they need auth accounts).
--   ids and counts are mirrored in apps/myk9show/src/test/load/loadEntryRush.ts;
--   keep the two aligned (SQL cannot import those constants).
--
-- WHEN TO APPLY
--   Only for an approved entry-rush rehearsal, never as part of a routine reseed.
--
-- REMOVAL
--   scripts/entry-rush-fixture.ts cleanup (RUSH_CLEANUP_STATEMENTS), which also
--   removes money history rows and verifies with a count query. A canonical reseed
--   does not know these ids and leaves them alone.
--
-- Ids use the a1090000-0000-0000-003x range: 0030 club, 0031 show, 0032 trial,
-- 0033 classes, 0034 dogs (script).
-- ============================================================================

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.shows WHERE id = 'a1090000-0000-0000-0031-000000000001'::uuid)
     OR EXISTS (SELECT 1 FROM public.clubs WHERE id = 'a1090000-0000-0000-0030-000000000001'::uuid) THEN
    RAISE EXCEPTION 'seed-entry-rush-fixture preflight: the rush fixture is already applied; run scripts/entry-rush-fixture.ts cleanup first';
  END IF;
END $$;

INSERT INTO public.clubs (id, name, city, state, email, description, club_number, version, is_demo)
VALUES (
  'a1090000-0000-0000-0030-000000000001'::uuid,
  'Entry Rush Load Test Club',
  'Tulsa', 'Oklahoma',
  'testadmin@myk9t.com',
  'Load-test club for the entry-opening rush. Not a real club; every payment is Stripe test mode.',
  'ERLT-001',
  1,
  true
);

INSERT INTO public.club_registry_numbers (club_id, organization, number)
VALUES ('a1090000-0000-0000-0030-000000000001'::uuid, 'AKC', 'ERLT-001')
ON CONFLICT (club_id, organization) DO UPDATE SET number = EXCLUDED.number;

-- Placeholder TEST-MODE Connect account, same reasoning as seed-load-fixture.sql:
-- stripe-checkout gates on payouts_enabled + livemode and the session carries no
-- transfer_data, so no real Connect account is contacted. livemode stays false.
INSERT INTO public.club_stripe_accounts (
  club_id, stripe_account_id, onboarding_complete, payouts_enabled, livemode
)
VALUES (
  'a1090000-0000-0000-0030-000000000001'::uuid,
  'acct_test_myk9_3024_rush_sandbox',
  true,
  true,
  false
)
ON CONFLICT (club_id, livemode) DO UPDATE
SET stripe_account_id   = EXCLUDED.stripe_account_id,
    onboarding_complete = EXCLUDED.onboarding_complete,
    payouts_enabled     = EXCLUDED.payouts_enabled,
    updated_at          = now();

-- Entries opened yesterday and close the day before the show, in Chicago time.
INSERT INTO public.shows (
  id, name, organization, description,
  start_date, end_date, entry_open_date, entry_close_date,
  location, city, state, latitude, longitude, status, club_id,
  pre_entry_fee, day_of_show_fee,
  allow_non_owner_handlers, results_visible_to_all,
  starting_armband_number, default_judge_day_capacity,
  mail_in_strategy, mail_in_auto_release, waitlist_payment_deadline_hours,
  accept_check_payments, accept_cash_payments, allow_waitlist,
  cc_secretary_on_exhibitor_emails,
  style, experience_is_published, experience_published_content,
  brand_color, version, is_nationals
)
VALUES (
  'a1090000-0000-0000-0031-000000000001'::uuid,
  'Entry Rush Load Test Show (not a real show)',
  'AKC',
  'Load-test show for the entry-opening rush. Entries are open. Not a real show.',
  ((((now() AT TIME ZONE 'America/Chicago')::date) + 14)::timestamp AT TIME ZONE 'UTC'),
  ((((now() AT TIME ZONE 'America/Chicago')::date) + 14)::timestamp AT TIME ZONE 'UTC'),
  ((((now() AT TIME ZONE 'America/Chicago')::date) - 1)::timestamp AT TIME ZONE 'UTC'),
  ((((now() AT TIME ZONE 'America/Chicago')::date) + 13)::timestamp AT TIME ZONE 'UTC'),
  '100 Fairgrounds Road, Tulsa, OK 74101',
  'Tulsa', 'Oklahoma',
  36.15, -95.99,
  'published',
  'a1090000-0000-0000-0030-000000000001'::uuid,
  30.00, 35.00,
  true, true,
  100, 400,
  'none', false, 48,
  false, false, true,
  true,
  'headline', false, '{}'::jsonb,
  '#0d4d4f', 1, false
);

INSERT INTO public.show_visibility_settings (
  show_id, preset, placement_timing, qualification_timing,
  time_timing, faults_timing, self_checkin_enabled
)
VALUES (
  'a1090000-0000-0000-0031-000000000001'::uuid,
  'open', 'class_complete', 'immediate', 'immediate', 'immediate', true
);

INSERT INTO public.trials (
  id, show_id, name, date, trial_number, status,
  planned_start_time, allow_self_checkin, trial_type, pipeline_stage,
  display_order, category, registry_id, timezone, version
)
VALUES (
  'a1090000-0000-0000-0032-000000000001'::uuid,
  'a1090000-0000-0000-0031-000000000001'::uuid,
  'Trial 1',
  (((now() AT TIME ZONE 'America/Chicago')::date) + 14),
  trim(to_char((((now() AT TIME ZONE 'America/Chicago')::date) + 14), 'Day')) || ' Trial',
  'upcoming',
  '8:00 AM', true, 'scent_work', 1, 1,
  trim(to_char((((now() AT TIME ZONE 'America/Chicago')::date) + 14), 'Day')) || ' Trial',
  'AKC', 'America/Chicago', 1
);

INSERT INTO public.classes (
  id, trial_id, name, level, element, section,
  entry_fee, status, time_limit_seconds, num_hides, num_areas,
  has_blank, timer_mode, hides_known, display_order, max_entries, version
)
SELECT
  format('a1090000-0000-0000-0033-%s', lpad(c::text, 12, '0'))::uuid,
  'a1090000-0000-0000-0032-000000000001'::uuid,
  element || ' Advanced',
  'Advanced',
  element,
  NULL,
  30.00, 'upcoming', 180, 2, 1, false, 'single', true, c,
  CASE WHEN c <= 2 THEN 40 ELSE NULL END,
  1
FROM (VALUES
  (1, 'Container'), (2, 'Interior'), (3, 'Exterior'), (4, 'Buried')
) AS rush_classes(c, element);

-- MYK9-3377: the rush accepts hundreds of entries, and Resend allows 100 emails a day. Switch off
-- the show's acceptance email, so the scheduled confirmation run skips it. The teardown deletes
-- the show, which removes this row. The checkout receipt is not covered by this switch.
INSERT INTO public.show_lifecycle_email_steps (show_id, step_type, is_enabled)
VALUES ('a1090000-0000-0000-0031-000000000001'::uuid, 'accepted', false)
ON CONFLICT (show_id, step_type) DO UPDATE SET is_enabled = false, updated_at = now();

-- Postcondition: 1 club, 1 show, 1 trial, 4 classes (2 limited), and both limited
-- classes allow waitlisting (shows.allow_waitlist = true; classes inherit it).
DO $$
DECLARE
  v_counts text;
BEGIN
  SELECT format('%s|%s|%s|%s|%s',
    (SELECT count(*) FROM public.clubs WHERE id = 'a1090000-0000-0000-0030-000000000001'::uuid),
    (SELECT count(*) FROM public.shows WHERE id = 'a1090000-0000-0000-0031-000000000001'::uuid),
    (SELECT count(*) FROM public.trials WHERE id = 'a1090000-0000-0000-0032-000000000001'::uuid),
    (SELECT count(*) FROM public.classes WHERE trial_id = 'a1090000-0000-0000-0032-000000000001'::uuid),
    (SELECT count(*) FROM public.classes
       WHERE trial_id = 'a1090000-0000-0000-0032-000000000001'::uuid AND max_entries = 40))
  INTO v_counts;
  IF (SELECT count(*) FROM public.classes c
        WHERE c.trial_id = 'a1090000-0000-0000-0032-000000000001'::uuid
          AND c.max_entries = 40
          AND public.class_allows_waitlist(c.id)) <> 2 THEN
    RAISE EXCEPTION 'seed-entry-rush-fixture postcondition: the two limited classes must allow waitlisting';
  END IF;
  IF v_counts <> '1|1|1|4|2' THEN
    RAISE EXCEPTION 'seed-entry-rush-fixture postcondition: expected 1|1|1|4|2, got %', v_counts;
  END IF;
END $$;

COMMIT;
