-- MYK9-2651: a stale show-day fixture the retire has to KEEP is unpublished.
--
-- ROOT CAUSE. seed_demo_retire_stale_fixture_shows() (MYK9-1309, MYK9-1595) keeps
-- a stale fixture when a person's entry, an enrollment, money or an unlisted FK
-- hangs off it, and left it exactly as it was: status 'published'. Every such
-- fixture stayed on the public Browse Shows page, and the stray_published_shows
-- health check (name matches \bFixture\b, id outside the seed scope) read Needs
-- a look after each mint ("Show-day fixture · Nov 30", 2026-12-01).
--
-- CHANGE. CREATE OR REPLACE of the retire function only. Body from
-- 20261101221700 (the latest definition); owner, SECURITY mode, search_path and
-- the ACL are unchanged. A stale fixture that is kept (it hangs, or its delete
-- hit a foreign key) is set to 'draft' when its status is one the public listing
-- shows, so it leaves the listing but keeps every row and no e2e history is
-- lost. The restore already calls the retire right before it mints, so a mint
-- unpublishes earlier days' fixtures. Today's ready fixture and a fixture still
-- running with its seeded entries are skipped before this point, so they are not
-- touched: whether today's fixture is hidden is an owner decision, not made here.
-- The publish gate (MYK9-579) fires only on a transition INTO 'published', so
-- moving to 'draft' is not gated.

CREATE OR REPLACE FUNCTION public.seed_demo_retire_stale_fixture_shows()
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  v_show record;
  v_hangs boolean;
  v_deleted boolean;
  v_retired integer := 0;
  -- The same notion of "today" the restore uses: the fixture's own timezone.
  v_today date := (now() AT TIME ZONE 'America/Chicago')::date;
  v_ready uuid := public.seed_demo_show_day_fixture_today();
BEGIN
  FOR v_show IN
    SELECT s.id, s.name,
           coalesce((SELECT max(t.date) FROM public.trials t WHERE t.show_id = s.id AND t.deleted_at IS NULL),
                    (s.end_date AT TIME ZONE 'UTC')::date) AS last_day,
           EXISTS (SELECT 1 FROM public.entries fe
                   WHERE fe.id >= 'dededede-0000-0000-0731-000000000000'::uuid
                     AND fe.id <  'dededede-0000-0000-0732-000000000000'::uuid
                     AND (fe.show_id = s.id
                          OR fe.trial_id IN (SELECT t.id FROM public.trials t WHERE t.show_id = s.id)
                          OR fe.class_id IN (SELECT c.id FROM public.classes c
                                             JOIN public.trials t ON t.id = c.trial_id
                                             WHERE t.show_id = s.id))) AS has_fixture_entries
    FROM public.shows s
    WHERE s.id >= 'dededede-0000-0000-0731-000000000000'::uuid
      AND s.id <  'dededede-0000-0000-0732-000000000000'::uuid
  LOOP
    -- Today's ready fixture is the one the walks are using.
    CONTINUE WHEN v_show.id IS NOT DISTINCT FROM v_ready;
    -- A fixture still running with its seeded entries is in use; one that lost
    -- them (a same-day reseed) or has aged out is not.
    CONTINUE WHEN v_show.last_day >= v_today AND v_show.has_fixture_entries;

    SELECT
      EXISTS (SELECT 1 FROM public.entries e
              WHERE NOT (e.id >= 'dededede-0000-0000-0731-000000000000'::uuid
                         AND e.id <  'dededede-0000-0000-0732-000000000000'::uuid)
                AND (e.show_id = v_show.id
                     OR e.trial_id IN (SELECT t.id FROM public.trials t WHERE t.show_id = v_show.id)
                     OR e.class_id IN (SELECT c.id FROM public.classes c
                                       JOIN public.trials t ON t.id = c.trial_id
                                       WHERE t.show_id = v_show.id)))
      OR EXISTS (SELECT 1 FROM public.enrollments en WHERE en.show_id = v_show.id)
      OR EXISTS (SELECT 1 FROM public.waitlist_entries we
                 WHERE we.class_id IN (SELECT c.id FROM public.classes c
                                       JOIN public.trials t ON t.id = c.trial_id
                                       WHERE t.show_id = v_show.id))
      OR EXISTS (SELECT 1 FROM public.entry_carts ec WHERE ec.show_id = v_show.id)
      OR EXISTS (SELECT 1 FROM public.entry_cart_items eci
                 WHERE eci.class_id IN (SELECT c.id FROM public.classes c
                                        JOIN public.trials t ON t.id = c.trial_id
                                        WHERE t.show_id = v_show.id))
      OR EXISTS (SELECT 1 FROM public.stripe_orders so WHERE so.show_id = v_show.id)
      OR EXISTS (SELECT 1 FROM public.show_payments sp WHERE sp.show_id = v_show.id)
      OR EXISTS (SELECT 1 FROM public.show_payouts spo WHERE spo.show_id = v_show.id)
      OR EXISTS (SELECT 1 FROM public.entry_payment_links epl WHERE epl.show_id = v_show.id)
      OR EXISTS (SELECT 1 FROM public.show_money_locks sml WHERE sml.show_id = v_show.id)
      OR EXISTS (SELECT 1 FROM public.refund_requests rr WHERE rr.show_id = v_show.id)
    INTO v_hangs;

    v_deleted := false;
    IF NOT v_hangs THEN
      BEGIN
        DELETE FROM public.trial_packet_snapshots WHERE show_id = v_show.id;
        DELETE FROM public.shows WHERE id = v_show.id;
        v_retired := v_retired + 1;
        v_deleted := true;
      EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN
        RAISE WARNING 'seed-demo: kept fixture show % (%): %', v_show.id, v_show.name, SQLERRM;
      END;
    END IF;

    -- MYK9-2651: a stale fixture that stays must not stay on the public listing.
    IF NOT v_deleted THEN
      UPDATE public.shows
      SET status = 'draft'
      WHERE id = v_show.id
        AND status IN ('published', 'upcoming', 'in_progress', 'completed');
    END IF;
  END LOOP;

  RETURN v_retired;
END;
$fn$;

COMMENT ON FUNCTION public.seed_demo_retire_stale_fixture_shows() IS
  'Seed maintenance (MYK9-1309, MYK9-1595, MYK9-2651). Deletes STALE show-day fixture shows (id range dededede-0000-0000-0731-*, last trial before today in America/Chicago, or no fixture entries left) that nothing of a person or of money hangs off; the fixture''s own minted entries (same id range) do not count. A stale fixture it keeps (something hangs off it, or an unlisted FK) is set to draft so it leaves the public listing. Never deletes or unpublishes the show seed_demo_show_day_fixture_today() returns. Returns the number deleted. Called by supabase/seed-demo.sql section 0 and by seed_demo_restore_show_day_fixture(); never by a client.';

-- The ACL is unchanged (CREATE OR REPLACE keeps it); restated so the grant
-- decision is recorded in this file.
REVOKE ALL ON FUNCTION public.seed_demo_retire_stale_fixture_shows() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seed_demo_retire_stale_fixture_shows() TO service_role;
