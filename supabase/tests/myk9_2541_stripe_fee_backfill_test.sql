-- MYK9-2541: the nightly Stripe processing-fee backfill, against the real triggers and RPCs.
--
-- Asserts:
--   1. a fee-only write on a succeeded order whose enrollment_id is NULL leaves enrollments
--      and entries.registration_id unchanged (trg_stripe_orders_sync_enrollment no longer
--      fires on it), and a status write still syncs;
--   2. stripe_fee_backfill_candidates selects the population the Payouts line counts, each
--      branch on its own: a refunded order with no refund cents, a failed order with only
--      refunded_cents, a failed order with only make_whole_refunded_cents (all in); a
--      non-entry order, a failed order with no refunds and an order whose fee is recorded
--      (all out); an order older than p_since is out; newest first; p_limit holds;
--   3. record_order_processing_fee writes only into a NULL fee, resolves the order's open
--      webhook alert with a resolution_note in the same call, and a second call changes
--      nothing; an order with no intent is matched by the webhook's fallback key;
--   4. resolve_settled_processing_fee_alerts closes an open alert whose order already has a
--      fee, leaving the fee as it was, and leaves an alert whose fee is still missing open;
--   5. the three RPCs are service_role only (proacl), the key helper has no client grant.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated database; fixtures roll back.

BEGIN;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000002541001', 'MYK9-2541 Club');

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id)
VALUES ('00000000-0000-0000-0000-000002541011', 'MYK9-2541 Show', 'AKC',
        current_date, current_date + 1, '00000000-0000-0000-0000-000002541001');

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES ('00000000-0000-0000-0000-000002541021', '00000000-0000-0000-0000-000002541011',
        'MYK9-2541 Trial', current_date, 'AKC', 'Scent Work', 'America/Chicago');

INSERT INTO public.people (id, first_name, last_name, auth_user_id)
VALUES ('00000000-0000-0000-0000-000002541051', 'Card', 'Exhibitor', NULL);

INSERT INTO public.stripe_customers (id, person_id, stripe_customer_id)
VALUES ('00000000-0000-0000-0000-000002541061', '00000000-0000-0000-0000-000002541051',
        'cus_2541_card');

CREATE TEMP TABLE t2541_expect (label text, got text, want text) ON COMMIT DROP;
-- Results the service-role calls write; created here so the reads below need no role.
CREATE TEMP TABLE t2541_form (id uuid, row_version text) ON COMMIT DROP;
CREATE TEMP TABLE t2541_nightly (order_id uuid, pos bigint) ON COMMIT DROP;
CREATE TEMP TABLE t2541_hand (order_id uuid, pos bigint) ON COMMIT DROP;
CREATE TEMP TABLE t2541_capped (order_id uuid) ON COMMIT DROP;
CREATE TEMP TABLE t2541_first (fee_written boolean, alerts_resolved integer) ON COMMIT DROP;
CREATE TEMP TABLE t2541_second (fee_written boolean, alerts_resolved integer) ON COMMIT DROP;
CREATE TEMP TABLE t2541_cart (fee_written boolean, alerts_resolved integer) ON COMMIT DROP;
GRANT ALL ON t2541_nightly, t2541_hand, t2541_capped, t2541_first, t2541_second, t2541_cart
  TO service_role;

-- ── 1. The enrollment trigger ────────────────────────────────────────────────────────────
-- A checkout as the webhook writes it: the insert-time sync creates the form and links it.
SET LOCAL ROLE service_role;
INSERT INTO public.entries (id, show_id, trial_id, handler_id, entry_status, payment_status,
                            payment_method, entry_fee)
VALUES ('00000000-0000-0000-0000-000002541101', '00000000-0000-0000-0000-000002541011',
        '00000000-0000-0000-0000-000002541021', '00000000-0000-0000-0000-000002541051',
        'confirmed', 'paid', 'online', 30);

INSERT INTO public.stripe_orders (id, customer_id, stripe_payment_intent_id, amount_cents,
                                  status, order_type, show_id, entry_ids)
VALUES ('00000000-0000-0000-0000-000002541201', '00000000-0000-0000-0000-000002541061',
        'pi_2541_sync', 3180, 'succeeded', 'entry', '00000000-0000-0000-0000-000002541011',
        ARRAY['00000000-0000-0000-0000-000002541101']::uuid[]);
RESET ROLE;

INSERT INTO t2541_expect
SELECT '1a the checkout created and linked a form',
       ((SELECT enrollment_id FROM public.stripe_orders
          WHERE id = '00000000-0000-0000-0000-000002541201') IS NOT NULL
        AND (SELECT registration_id FROM public.entries
              WHERE id = '00000000-0000-0000-0000-000002541101')
            = (SELECT enrollment_id FROM public.stripe_orders
                WHERE id = '00000000-0000-0000-0000-000002541201'))::text,
       'true';

-- Put the order in the state the sync acts on: succeeded, enrollment_id NULL, the entry
-- unlinked. Before this change ANY update of such a row upserted the form and re-linked it.
INSERT INTO t2541_form (id)
SELECT enrollment_id FROM public.stripe_orders
 WHERE id = '00000000-0000-0000-0000-000002541201';

SET LOCAL ROLE service_role;
UPDATE public.stripe_orders SET enrollment_id = NULL
 WHERE id = '00000000-0000-0000-0000-000002541201';
UPDATE public.entries SET registration_id = NULL
 WHERE id = '00000000-0000-0000-0000-000002541101';
RESET ROLE;

-- now() is fixed inside one transaction, so updated_at cannot show a rewrite; the row's
-- ctid does (every UPDATE writes a new row version).
UPDATE t2541_form f SET row_version = e.ctid::text
  FROM public.enrollments e WHERE e.id = f.id;

-- The job's write: the fee, through its RPC.
SET LOCAL ROLE service_role;
SELECT * FROM public.record_order_processing_fee(
  '00000000-0000-0000-0000-000002541201', 122, 'MYK9-2541 trigger fixture');
RESET ROLE;

INSERT INTO t2541_expect
SELECT '1b a fee-only write leaves the order, the entry and the form as they were',
       format('fee=%s order_enrollment=%s entry_registration=%s forms=%s form_touched=%s',
              o.stripe_processing_fee_cents,
              COALESCE(o.enrollment_id::text, 'null'),
              COALESCE((SELECT registration_id::text FROM public.entries
                         WHERE id = '00000000-0000-0000-0000-000002541101'), 'null'),
              (SELECT count(*) FROM public.enrollments
                WHERE show_id = '00000000-0000-0000-0000-000002541011'
                  AND handler_id = '00000000-0000-0000-0000-000002541051'),
              (SELECT e.ctid::text IS DISTINCT FROM f.row_version
                 FROM public.enrollments e JOIN t2541_form f ON f.id = e.id)),
       'fee=122 order_enrollment=null entry_registration=null forms=1 form_touched=false'
  FROM public.stripe_orders o
 WHERE o.id = '00000000-0000-0000-0000-000002541201';

-- A status write still syncs: the same form is linked again.
SET LOCAL ROLE service_role;
UPDATE public.stripe_orders SET status = 'succeeded'
 WHERE id = '00000000-0000-0000-0000-000002541201';
RESET ROLE;

INSERT INTO t2541_expect
SELECT '1c a status write still syncs the form',
       format('order_enrollment=%s entry_registration=%s',
              (SELECT enrollment_id = (SELECT id FROM t2541_form) FROM public.stripe_orders
                WHERE id = '00000000-0000-0000-0000-000002541201'),
              (SELECT registration_id = (SELECT id FROM t2541_form) FROM public.entries
                WHERE id = '00000000-0000-0000-0000-000002541101')),
       'order_enrollment=true entry_registration=true';

-- ── 2. The selection ─────────────────────────────────────────────────────────────────────
-- No customer and no entries: the enrollment sync has nothing to do with these rows.
INSERT INTO public.stripe_orders (id, stripe_payment_intent_id, amount_cents, status,
                                  order_type, refunded_cents, make_whole_refunded_cents,
                                  stripe_processing_fee_cents, created_at)
VALUES
  -- in: refunded, no refund cents
  ('00000000-0000-0000-0000-000002541301', 'pi_2541_s1', 1000, 'refunded', 'entry', 0, 0,
   NULL, now() - interval '1 hour'),
  -- in: failed, only refunded_cents
  ('00000000-0000-0000-0000-000002541302', 'pi_2541_s2', 1000, 'failed', 'entry', 500, 0,
   NULL, now() - interval '2 hours'),
  -- in: failed, only make_whole_refunded_cents
  ('00000000-0000-0000-0000-000002541303', 'pi_2541_s3', 1000, 'failed', 'entry', 0, 300,
   NULL, now() - interval '3 hours'),
  -- out: not an entry order
  ('00000000-0000-0000-0000-000002541304', 'pi_2541_s4', 1000, 'succeeded', 'membership', 0, 0,
   NULL, now() - interval '4 hours'),
  -- out: failed, no refunds
  ('00000000-0000-0000-0000-000002541305', 'pi_2541_s5', 1000, 'failed', 'entry', 0, 0,
   NULL, now() - interval '5 hours'),
  -- out: fee recorded
  ('00000000-0000-0000-0000-000002541306', 'pi_2541_s6', 1000, 'succeeded', 'entry', 0, 0,
   61, now() - interval '6 hours'),
  -- out of the nightly window (40 days old), in for a hand run from 60 days back
  ('00000000-0000-0000-0000-000002541307', 'pi_2541_s7', 1000, 'succeeded', 'entry', 0, 0,
   NULL, now() - interval '40 days');

CREATE TEMP TABLE t2541_selection_ids ON COMMIT DROP AS
SELECT ('00000000-0000-0000-0000-00000254130' || n)::uuid AS id FROM generate_series(1, 7) n;

SET LOCAL ROLE service_role;
INSERT INTO t2541_nightly
SELECT c.order_id, c.pos
  FROM public.stripe_fee_backfill_candidates(now() - interval '30 days', 200)
       WITH ORDINALITY AS c(order_id, pi, cs, created_at, pos);
INSERT INTO t2541_hand
SELECT c.order_id, c.pos
  FROM public.stripe_fee_backfill_candidates(now() - interval '60 days', 200)
       WITH ORDINALITY AS c(order_id, pi, cs, created_at, pos);
INSERT INTO t2541_capped
SELECT c.order_id FROM public.stripe_fee_backfill_candidates(now() - interval '60 days', 1) c;
RESET ROLE;

INSERT INTO t2541_expect
SELECT '2a the nightly window selects each Payouts branch, newest first',
       (SELECT string_agg(right(n.order_id::text, 1), ',' ORDER BY n.pos)
          FROM t2541_nightly n JOIN t2541_selection_ids s ON s.id = n.order_id),
       '1,2,3';

INSERT INTO t2541_expect
SELECT '2b a hand run from an earlier date reaches the older order',
       (SELECT string_agg(right(h.order_id::text, 1), ',' ORDER BY h.pos)
          FROM t2541_hand h JOIN t2541_selection_ids s ON s.id = h.order_id),
       '1,2,3,7';

INSERT INTO t2541_expect
SELECT '2c p_limit caps the batch', (SELECT count(*) FROM t2541_capped)::text, '1';

-- ── 3. record_order_processing_fee ───────────────────────────────────────────────────────
INSERT INTO public.stripe_orders (id, stripe_payment_intent_id, stripe_checkout_session_id,
                                  amount_cents, status, order_type, metadata)
VALUES
  ('00000000-0000-0000-0000-000002541401', 'pi_2541_record', 'cs_2541_record', 3180,
   'succeeded', 'entry', '{}'::jsonb),
  -- No intent: the webhook keyed its alert "cart <cart_id>".
  ('00000000-0000-0000-0000-000002541402', NULL, 'cs_2541_cart', 3180, 'succeeded', 'entry',
   '{"cart_id": "cart-2541"}'::jsonb);

INSERT INTO public.operator_alerts (source, severity, title, dedupe_key, detail, resolved_at)
VALUES
  ('stripe-webhook', 'warn', 'fee pending', 'processing-fee-pending-pi_2541_record',
   '{"html": "x"}'::jsonb, NULL),
  ('stripe-webhook', 'warn', 'fee pending (old)', 'processing-fee-pending-pi_2541_record',
   '{"html": "old"}'::jsonb, now() - interval '1 day'),
  ('some-other-job', 'warn', 'same key, other source', 'processing-fee-pending-pi_2541_record',
   NULL, NULL),
  ('stripe-webhook', 'warn', 'fee pending', 'processing-fee-pending-cart cart-2541', NULL, NULL);

SET LOCAL ROLE service_role;
INSERT INTO t2541_first SELECT * FROM public.record_order_processing_fee(
  '00000000-0000-0000-0000-000002541401', 245, 'filled by the nightly job');
INSERT INTO t2541_second SELECT * FROM public.record_order_processing_fee(
  '00000000-0000-0000-0000-000002541401', 999, 'second run');
INSERT INTO t2541_cart SELECT * FROM public.record_order_processing_fee(
  '00000000-0000-0000-0000-000002541402', 88, 'filled through the session');
RESET ROLE;

INSERT INTO t2541_expect
SELECT '3a the first call writes the fee and resolves the open webhook alert',
       format('written=%s resolved=%s', fee_written, alerts_resolved), 'written=true resolved=1'
  FROM t2541_first;

INSERT INTO t2541_expect
SELECT '3b the second call writes nothing and resolves nothing',
       format('written=%s resolved=%s fee=%s', s.fee_written, s.alerts_resolved,
              (SELECT stripe_processing_fee_cents FROM public.stripe_orders
                WHERE id = '00000000-0000-0000-0000-000002541401')),
       'written=false resolved=0 fee=245'
  FROM t2541_second s;

INSERT INTO t2541_expect
SELECT '3c the resolved alert carries the note; the other source and the old row are untouched',
       string_agg(format('%s:%s:%s', a.source, a.resolved_at IS NOT NULL,
                         COALESCE(a.detail ->> 'resolution_note', '-')),
                  ' ' ORDER BY a.source, a.title),
       'some-other-job:false:- stripe-webhook:true:filled by the nightly job '
       || 'stripe-webhook:true:-'
  FROM public.operator_alerts a
 WHERE a.dedupe_key = 'processing-fee-pending-pi_2541_record';

INSERT INTO t2541_expect
SELECT '3d an order with no intent resolves its fallback-keyed alert',
       format('written=%s resolved=%s open=%s', c.fee_written, c.alerts_resolved,
              (SELECT count(*) FROM public.operator_alerts
                WHERE dedupe_key = 'processing-fee-pending-cart cart-2541'
                  AND resolved_at IS NULL)),
       'written=true resolved=1 open=0'
  FROM t2541_cart c;

-- A refused fee changes nothing.
DO $$
BEGIN
  BEGIN
    PERFORM public.record_order_processing_fee(
      '00000000-0000-0000-0000-000002541301', -1, 'bad');
    RAISE EXCEPTION 'FAIL MYK9-2541: a negative fee was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN
    NULL;
  END;
END;
$$;

INSERT INTO t2541_expect
SELECT '3e a refused fee leaves the order pending',
       COALESCE(stripe_processing_fee_cents::text, 'null'), 'null'
  FROM public.stripe_orders WHERE id = '00000000-0000-0000-0000-000002541301';

-- ── 4. resolve_settled_processing_fee_alerts ────────────────────────────────────────────
INSERT INTO public.stripe_orders (id, stripe_payment_intent_id, stripe_checkout_session_id,
                                  amount_cents, status, order_type, metadata,
                                  stripe_processing_fee_cents)
VALUES
  -- Filled in by hand.
  ('00000000-0000-0000-0000-000002541501', 'pi_2541_by_hand', NULL, 3180, 'succeeded',
   'entry', '{}'::jsonb, 77),
  -- Still missing.
  ('00000000-0000-0000-0000-000002541502', 'pi_2541_missing', NULL, 3180, 'succeeded',
   'entry', '{}'::jsonb, NULL),
  -- A payment link with no intent, filled in by hand.
  ('00000000-0000-0000-0000-000002541503', NULL, 'cs_2541_link', 3180, 'succeeded', 'entry',
   '{"entry_payment_link_id": "link-2541"}'::jsonb, 55);

INSERT INTO public.operator_alerts (source, severity, title, dedupe_key)
VALUES
  ('stripe-webhook', 'warn', 'fee pending', 'processing-fee-pending-pi_2541_by_hand'),
  ('stripe-webhook', 'warn', 'fee pending', 'processing-fee-pending-pi_2541_missing'),
  ('stripe-webhook', 'warn', 'fee pending', 'processing-fee-pending-payment link link-2541');

SET LOCAL ROLE service_role;
SELECT public.resolve_settled_processing_fee_alerts('fee already recorded');
RESET ROLE;

INSERT INTO t2541_expect
SELECT '4 settled alerts close with the note, the missing one stays open, no fee moves',
       string_agg(format('%s:%s:%s', a.dedupe_key, a.resolved_at IS NOT NULL,
                         COALESCE(a.detail ->> 'resolution_note', '-')),
                  ' ' ORDER BY a.dedupe_key)
       || format(' fees=%s,%s,%s',
                 (SELECT stripe_processing_fee_cents FROM public.stripe_orders
                   WHERE id = '00000000-0000-0000-0000-000002541501'),
                 COALESCE((SELECT stripe_processing_fee_cents::text FROM public.stripe_orders
                            WHERE id = '00000000-0000-0000-0000-000002541502'), 'null'),
                 (SELECT stripe_processing_fee_cents FROM public.stripe_orders
                   WHERE id = '00000000-0000-0000-0000-000002541503')),
       'processing-fee-pending-payment link link-2541:true:fee already recorded '
       || 'processing-fee-pending-pi_2541_by_hand:true:fee already recorded '
       || 'processing-fee-pending-pi_2541_missing:false:- fees=77,null,55'
  FROM public.operator_alerts a
 WHERE a.dedupe_key IN ('processing-fee-pending-pi_2541_by_hand',
                        'processing-fee-pending-pi_2541_missing',
                        'processing-fee-pending-payment link link-2541');

-- ── 5. Grants ────────────────────────────────────────────────────────────────────────────
INSERT INTO t2541_expect
SELECT '5 ' || f.sig || ' is service_role only',
       format('public=%s anon=%s authenticated=%s service_role=%s',
              COALESCE((SELECT bool_or(g.grantee = 0) FROM pg_proc p
                        CROSS JOIN LATERAL aclexplode(p.proacl) g
                        WHERE p.oid = f.sig::regprocedure AND g.privilege_type = 'EXECUTE'),
                       false),
              has_function_privilege('anon', f.sig, 'EXECUTE'),
              has_function_privilege('authenticated', f.sig, 'EXECUTE'),
              has_function_privilege('service_role', f.sig, 'EXECUTE')),
       'public=false anon=false authenticated=false service_role=true'
  FROM (VALUES ('public.stripe_fee_backfill_candidates(timestamptz,integer)'),
               ('public.record_order_processing_fee(uuid,integer,text)'),
               ('public.resolve_settled_processing_fee_alerts(text)')) AS f(sig);

INSERT INTO t2541_expect
SELECT '5 the alert-key helper has no client grant',
       format('public=%s anon=%s authenticated=%s',
              COALESCE((SELECT bool_or(g.grantee = 0) FROM pg_proc p
                        CROSS JOIN LATERAL aclexplode(p.proacl) g
                        WHERE p.oid = 'private.processing_fee_alert_keys(text,text,jsonb)'::regprocedure
                          AND g.privilege_type = 'EXECUTE'),
                       false),
              has_function_privilege('anon', 'private.processing_fee_alert_keys(text,text,jsonb)',
                                     'EXECUTE'),
              has_function_privilege('authenticated',
                                     'private.processing_fee_alert_keys(text,text,jsonb)',
                                     'EXECUTE')),
       'public=false anon=false authenticated=false';

DO $$
DECLARE r record; v_fail int := 0;
BEGIN
  FOR r IN SELECT * FROM t2541_expect LOOP
    IF r.got IS DISTINCT FROM r.want THEN
      RAISE WARNING 'FAIL %: got %, want %', r.label, r.got, r.want;
      v_fail := v_fail + 1;
    ELSE
      RAISE NOTICE 'PASS %', r.label;
    END IF;
  END LOOP;
  IF v_fail > 0 THEN
    RAISE EXCEPTION 'FAIL MYK9-2541: % fee-backfill case(s) wrong', v_fail;
  END IF;
END;
$$;

ROLLBACK;
