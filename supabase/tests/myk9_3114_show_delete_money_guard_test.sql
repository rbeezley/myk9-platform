-- MYK9-3114 (migration 20261216024900): a secretary may delete a show only while
-- no money has touched it.
--
-- Asserted here:
--   * a show with only unpaid entries, an idle cart, an expired cart with a
--     session, a failed card order and expired or open payment links still
--     deletes for a club secretary (owner decision 2026-12-15: unpaid entries
--     go with the show), and its preview reads money 0, blocking 0;
--   * a Stripe page that is merely open (a cart's live session, an abandoned
--     cart that kept its session, an open payment link) is NOT a blocker: the
--     guard counts recorded money only, and a late payment for a deleted show
--     is queued for refund approval (reason show_deleted, accepted below);
--   * each recorded money record alone refuses the delete with MK010 and
--     leaves the show live: a refunded Stripe entry, an enrollment with money,
--     a desk payment, a pending card order, a cart being fulfilled, a paid
--     payment link, a refund request, and a card order linked only through the
--     show's enrollment; the preview reports money 1 and blocking 1 for each;
--   * a site admin's override with a reason still deletes such a show;
--   * private.count_show_money_blockers is executable by nobody but its owner.
--
-- All fixtures roll back. Run with psql -X -v ON_ERROR_STOP=1 after migrations.

BEGIN;

INSERT INTO public.people (id, auth_user_id, first_name, last_name, email)
VALUES
  ('00000000-0000-0000-0000-000003114011', NULL, 'MYK9-3114', 'Secretary', 'myk9-3114-sec@example.test'),
  ('00000000-0000-0000-0000-000003114013', NULL, 'MYK9-3114', 'Admin', 'myk9-3114-adm@example.test'),
  ('00000000-0000-0000-0000-000003114014', NULL, 'MYK9-3114', 'Exhibitor', 'myk9-3114-exh@example.test');

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000003114101', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-3114-sec@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000003114103', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-3114-adm@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000003114104', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-3114-exh@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

INSERT INTO public.clubs (id, name, authorized_at)
VALUES ('00000000-0000-0000-0000-000003114021', 'MYK9-3114 Club', now());

INSERT INTO public.user_roles (user_id, role_id, club_id, show_id, is_active, granted_at, granted_by, auth_user_id)
SELECT '00000000-0000-0000-0000-000003114011', r.id, '00000000-0000-0000-0000-000003114021', NULL, true, now(),
       '00000000-0000-0000-0000-000003114011', '00000000-0000-0000-0000-000003114101'
FROM public.roles r WHERE r.name = 'secretary';

INSERT INTO public.user_roles (user_id, auth_user_id, role_id, is_active)
SELECT '00000000-0000-0000-0000-000003114013', '00000000-0000-0000-0000-000003114103', r.id, true
FROM public.roles r WHERE r.name = 'site_admin';

-- S0 is the clean show; S1..S9 and SA..SC each carry exactly one money record.
INSERT INTO public.shows (id, name, organization, start_date, end_date, status, club_id)
SELECT ('00000000-0000-0000-0000-00000311403' || n)::uuid, 'MYK9-3114 Show ' || n, 'AKC',
       current_date, current_date, 'draft', '00000000-0000-0000-0000-000003114021'
FROM unnest(ARRAY['0','1','2','3','4','5','6','7','8','9','a','b','c']) AS n;

INSERT INTO public.trials (id, show_id, name, date)
SELECT ('00000000-0000-0000-0000-00000311404' || n)::uuid, ('00000000-0000-0000-0000-00000311403' || n)::uuid,
       'MYK9-3114 Trial ' || n, current_date
FROM unnest(ARRAY['0','1','2','3','4','5','6','7','8','9','a','b','c']) AS n;

INSERT INTO public.classes (id, trial_id, name)
SELECT ('00000000-0000-0000-0000-00000311405' || n)::uuid, ('00000000-0000-0000-0000-00000311404' || n)::uuid,
       'MYK9-3114 Class ' || n
FROM unnest(ARRAY['0','1','2','3','4','5','6','7','8','9','a','b','c']) AS n;

INSERT INTO public.dogs (id, call_name, breed, owner_id)
SELECT ('00000000-0000-0000-0000-00000311406' || n)::uuid, 'MYK9-3114 Dog ' || n, 'Border Collie',
       '00000000-0000-0000-0000-000003114014'
FROM generate_series(0, 1) AS n;

INSERT INTO public.dog_registrations (dog_id, organization, registration_number, registered_name)
SELECT ('00000000-0000-0000-0000-00000311406' || n)::uuid, 'AKC', 'SW3114' || lpad(n::text, 2, '0'), 'MYK9-3114 Dog ' || n
FROM generate_series(0, 1) AS n;

-- Money rows can only be written by the payment service (protective triggers on
-- entries, enrollments and carts); seed them as service_role and drop the role after.
SET LOCAL ROLE service_role;

-- S0: an unpaid entry, which goes with the show.
-- S1: a Stripe entry refunded in full (not paid any more, but money moved).
INSERT INTO public.entries (
  id, class_id, trial_id, show_id, dog_id, payment_status, is_scored, result_status,
  entry_fee, stripe_payment_intent_id
)
VALUES
  ('00000000-0000-0000-0000-000003114080', '00000000-0000-0000-0000-000003114050', '00000000-0000-0000-0000-000003114040', '00000000-0000-0000-0000-000003114030', '00000000-0000-0000-0000-000003114060', 'pending', false, 'pending', 30, NULL),
  ('00000000-0000-0000-0000-000003114081', '00000000-0000-0000-0000-000003114051', '00000000-0000-0000-0000-000003114041', '00000000-0000-0000-0000-000003114031', '00000000-0000-0000-0000-000003114061', 'refunded', false, 'pending', 30, 'pi_myk9_3114_refunded');

UPDATE public.entries SET refund_amount = 30, refunded_at = now()
WHERE id = '00000000-0000-0000-0000-000003114081';

-- S0: an idle cart (no Stripe session) and a failed card order.
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status)
SELECT '00000000-0000-0000-0000-000003114070', ep.id, '00000000-0000-0000-0000-000003114030', 'active'
FROM public.exhibitor_profiles ep
WHERE ep.auth_user_id = '00000000-0000-0000-0000-000003114104';

INSERT INTO public.stripe_orders (id, amount_cents, status, show_id, order_type)
VALUES ('00000000-0000-0000-0000-000003114090', 3000, 'failed', '00000000-0000-0000-0000-000003114030', 'entry');

-- S2: an entry form with money received.
INSERT INTO public.enrollments (id, show_id, handler_id, payment_status, paid_amount)
VALUES ('00000000-0000-0000-0000-000003114092', '00000000-0000-0000-0000-000003114032',
        '00000000-0000-0000-0000-000003114014', 'paid_by_cash', 25);

-- S3: a desk cash payment on an entry form.
INSERT INTO public.enrollments (id, show_id, handler_id, payment_status)
VALUES ('00000000-0000-0000-0000-000003114093', '00000000-0000-0000-0000-000003114033',
        '00000000-0000-0000-0000-000003114014', 'pending');
INSERT INTO public.show_payments (show_id, enrollment_id, kind, amount, method, received_on)
VALUES ('00000000-0000-0000-0000-000003114033', '00000000-0000-0000-0000-000003114093',
        'payment', 25, 'cash', current_date);

-- S4: a card order under way.
INSERT INTO public.stripe_orders (id, amount_cents, status, show_id, order_type)
VALUES ('00000000-0000-0000-0000-000003114094', 3000, 'pending', '00000000-0000-0000-0000-000003114034', 'entry');

-- S5: a cart with a live Stripe session. S6: a cart being fulfilled.
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status, stripe_checkout_session_id)
SELECT '00000000-0000-0000-0000-000003114075', ep.id, '00000000-0000-0000-0000-000003114035', 'active', 'cs_myk9_3114_live'
FROM public.exhibitor_profiles ep
WHERE ep.auth_user_id = '00000000-0000-0000-0000-000003114104';
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status, stripe_checkout_session_id)
SELECT '00000000-0000-0000-0000-000003114076', ep.id, '00000000-0000-0000-0000-000003114036', 'fulfilling', 'cs_myk9_3114_fulfilling'
FROM public.exhibitor_profiles ep
WHERE ep.auth_user_id = '00000000-0000-0000-0000-000003114104';

-- S0: an expired payment link, and an open one. S7: a paid one.
INSERT INTO public.entry_payment_links (show_id, entry_ids, stripe_checkout_session_id, status, amount_cents, created_at)
VALUES
  ('00000000-0000-0000-0000-000003114030', ARRAY[]::uuid[], 'cs_myk9_3114_link_expired', 'expired', 3000, now()),
  ('00000000-0000-0000-0000-000003114030', ARRAY[]::uuid[], 'cs_myk9_3114_link_stale', 'open', 3000, now() - interval '2 days'),
  ('00000000-0000-0000-0000-000003114037', ARRAY[]::uuid[], 'cs_myk9_3114_link_paid', 'paid', 3000, now());

-- S0: an expired cart that kept its session. S8: a cart the exhibitor cleared
-- during checkout (abandoned, session kept) whose page is still open.
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status, stripe_checkout_session_id, expires_at)
SELECT '00000000-0000-0000-0000-000003114071', ep.id, '00000000-0000-0000-0000-000003114030', 'expired', 'cs_myk9_3114_stale', now() - interval '3 hours'
FROM public.exhibitor_profiles ep
WHERE ep.auth_user_id = '00000000-0000-0000-0000-000003114104';
INSERT INTO public.entry_carts (id, exhibitor_id, show_id, status, stripe_checkout_session_id, expires_at)
SELECT '00000000-0000-0000-0000-000003114078', ep.id, '00000000-0000-0000-0000-000003114038', 'abandoned', 'cs_myk9_3114_abandoned', now() + interval '20 minutes'
FROM public.exhibitor_profiles ep
WHERE ep.auth_user_id = '00000000-0000-0000-0000-000003114104';

-- S9: a refund owed for a charge no order or entry records.
INSERT INTO public.refund_requests (kind, status, stripe_checkout_session_id, stripe_payment_intent_id, amount_cents, reason, show_id)
VALUES ('unfulfilled_charge', 'pending', 'cs_myk9_3114_unfulfilled', 'pi_myk9_3114_unfulfilled', 3000, 'MYK9-3114 test', '00000000-0000-0000-0000-000003114039');

-- SA: a card order that names no show, only one of the show's enrollments.
INSERT INTO public.enrollments (id, show_id, handler_id, payment_status)
VALUES ('00000000-0000-0000-0000-00000311409a', '00000000-0000-0000-0000-00000311403a',
        '00000000-0000-0000-0000-000003114014', 'pending');
INSERT INTO public.stripe_orders (id, amount_cents, status, show_id, enrollment_id, order_type)
VALUES ('00000000-0000-0000-0000-00000311409b', 3000, 'pending', NULL,
        '00000000-0000-0000-0000-00000311409a', 'entry');

-- SB: a refunded Stripe entry that was deleted before the show.
INSERT INTO public.entries (
  id, class_id, trial_id, show_id, dog_id, payment_status, is_scored, result_status,
  entry_fee, stripe_payment_intent_id
)
VALUES ('00000000-0000-0000-0000-00000311408b', '00000000-0000-0000-0000-00000311405b', '00000000-0000-0000-0000-00000311404b', '00000000-0000-0000-0000-00000311403b', '00000000-0000-0000-0000-000003114061', 'refunded', false, 'pending', 30, 'pi_myk9_3114_deleted_entry');
UPDATE public.entries SET refund_amount = 30, refunded_at = now(), deleted_at = now()
WHERE id = '00000000-0000-0000-0000-00000311408b';

-- SC: a card fulfillment whose cart the exhibitor has since removed.
INSERT INTO public.cart_fulfillments (stripe_checkout_session_id, cart_id, show_id, exhibitor_id, stripe_payment_intent_id)
SELECT 'cs_myk9_3114_fulfillment', NULL, '00000000-0000-0000-0000-00000311403c', ep.id, 'pi_myk9_3114_fulfillment'
FROM public.exhibitor_profiles ep
WHERE ep.auth_user_id = '00000000-0000-0000-0000-000003114104';

-- S0: an entry form with nothing paid (does not block), for the desk-payment
-- refusal after the show is deleted (section 5).
INSERT INTO public.enrollments (id, show_id, handler_id, payment_status)
VALUES ('00000000-0000-0000-0000-000003114091', '00000000-0000-0000-0000-000003114030',
        '00000000-0000-0000-0000-000003114014', 'pending');

RESET ROLE;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.entries WHERE id = '00000000-0000-0000-0000-00000311408b' AND deleted_at IS NOT NULL)
     OR NOT EXISTS (SELECT 1 FROM public.cart_fulfillments WHERE stripe_checkout_session_id = 'cs_myk9_3114_fulfillment') THEN
    RAISE EXCEPTION 'FIXTURE the deleted refunded entry or the fulfillment was not created';
  END IF;
  IF (SELECT count(*) FROM public.entry_carts WHERE id IN (
        '00000000-0000-0000-0000-000003114070',
        '00000000-0000-0000-0000-000003114071',
        '00000000-0000-0000-0000-000003114075',
        '00000000-0000-0000-0000-000003114076',
        '00000000-0000-0000-0000-000003114078')) <> 5 THEN
    RAISE EXCEPTION 'FIXTURE the carts were not created (no exhibitor profile?)';
  END IF;
  IF (SELECT count(*) FROM public.show_payments
      WHERE show_id = '00000000-0000-0000-0000-000003114033') <> 1 THEN
    RAISE EXCEPTION 'FIXTURE the desk payment was not created';
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 1. As the club secretary: each money show is refused (MK010), stays live,
--    and its preview says money 1, blocking 1. The clean show previews 0/0.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003114101', true);
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000003114101","role":"authenticated"}', true);

DO $$
DECLARE
  v_preview jsonb;
  v_show uuid;
  v_label text;
BEGIN
  v_preview := public.delete_preview('show', '00000000-0000-0000-0000-000003114030');
  IF NOT (v_preview @> '{"entries":1,"paid":0,"money":0,"blocking":0}'::jsonb) THEN
    RAISE EXCEPTION 'FAIL clean show preview: %', v_preview;
  END IF;

  FOR v_show, v_label IN
    SELECT * FROM (VALUES
      ('00000000-0000-0000-0000-000003114031'::uuid, 'refunded Stripe entry'),
      ('00000000-0000-0000-0000-000003114032'::uuid, 'enrollment with money'),
      ('00000000-0000-0000-0000-000003114033'::uuid, 'desk payment'),
      ('00000000-0000-0000-0000-000003114034'::uuid, 'pending card order'),
      ('00000000-0000-0000-0000-000003114036'::uuid, 'cart being fulfilled'),
      ('00000000-0000-0000-0000-000003114037'::uuid, 'paid payment link'),
      ('00000000-0000-0000-0000-000003114039'::uuid, 'refund request'),
      ('00000000-0000-0000-0000-00000311403a'::uuid, 'card order through an enrollment'),
      ('00000000-0000-0000-0000-00000311403b'::uuid, 'deleted refunded entry'),
      ('00000000-0000-0000-0000-00000311403c'::uuid, 'card fulfillment without its cart')
    ) AS cases(show_id, label)
  LOOP
    v_preview := public.delete_preview('show', v_show);
    IF NOT (v_preview @> '{"paid":0,"money":1,"blocking":1}'::jsonb) THEN
      RAISE EXCEPTION 'FAIL % preview: %', v_label, v_preview;
    END IF;
    BEGIN
      PERFORM public.soft_delete_show(v_show);
      RAISE EXCEPTION 'FAIL % did not refuse the delete', v_label;
    EXCEPTION WHEN sqlstate 'MK010' THEN
      NULL;
    END;
    IF NOT EXISTS (SELECT 1 FROM public.shows s WHERE s.id = v_show AND s.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'FAIL % show is not live after the refusal', v_label;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS each recorded money record refuses a secretary''s show delete (MK010) and the preview counts it';

  FOR v_show, v_label IN
    SELECT * FROM (VALUES
      ('00000000-0000-0000-0000-000003114035'::uuid, 'cart with a live session'),
      ('00000000-0000-0000-0000-000003114038'::uuid, 'abandoned cart with an open page')
    ) AS cases(show_id, label)
  LOOP
    v_preview := public.delete_preview('show', v_show);
    IF NOT (v_preview @> '{"money":0,"blocking":0}'::jsonb) THEN
      RAISE EXCEPTION 'FAIL % should not block: %', v_label, v_preview;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS an open Stripe page alone does not block a show delete';
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. The clean show deletes, its unpaid entry with it.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM public.soft_delete_show('00000000-0000-0000-0000-000003114030');
END;
$$;

RESET ROLE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.shows s
    WHERE s.id = '00000000-0000-0000-0000-000003114030' AND s.deleted_at IS NOT NULL
  ) OR NOT EXISTS (
    SELECT 1 FROM public.entries e
    WHERE e.id = '00000000-0000-0000-0000-000003114080' AND e.deleted_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'FAIL the clean show or its unpaid entry was not deleted';
  END IF;
  RAISE NOTICE 'PASS a show with no money deletes, unpaid entries included';
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. A site admin's override with a reason still deletes a money show.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003114103', true);
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000003114103","role":"authenticated"}', true);

DO $$
BEGIN
  PERFORM public.soft_delete_show('00000000-0000-0000-0000-000003114034', true, 'Duplicate test show');
END;
$$;

RESET ROLE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.shows s
    WHERE s.id = '00000000-0000-0000-0000-000003114034' AND s.deleted_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'FAIL the site admin override did not delete the money show';
  END IF;
  RAISE NOTICE 'PASS a site admin override still deletes a show with money';
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. S5 (only an open Stripe page) is deleted by the secretary; a payment on
--    that page afterwards queues for refund approval with reason show_deleted
--    (stripe-webhook's path), keeping the show, cart, session and amount.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003114101', true);
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000003114101","role":"authenticated"}', true);
DO $$
BEGIN
  PERFORM public.soft_delete_show('00000000-0000-0000-0000-000003114035');
END;
$$;
RESET ROLE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.shows s
    WHERE s.id = '00000000-0000-0000-0000-000003114035' AND s.deleted_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'FAIL the show with only an open Stripe page was not deleted';
  END IF;
END;
$$;

SET LOCAL ROLE service_role;
DO $$
DECLARE
  v_outcome text;
BEGIN
  SELECT q.outcome INTO v_outcome
  FROM public.queue_unfulfilled_charge_refund(
    'cs_myk9_3114_live', 'pi_myk9_3114_live', 3000, 'show_deleted',
    '00000000-0000-0000-0000-000003114075', '00000000-0000-0000-0000-000003114035', '{}'::jsonb
  ) AS q;
  IF v_outcome IS DISTINCT FROM 'queued' THEN
    RAISE EXCEPTION 'FAIL show_deleted was not queued: %', v_outcome;
  END IF;
END;
$$;
RESET ROLE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.refund_requests r
    WHERE r.stripe_checkout_session_id = 'cs_myk9_3114_live'
      AND r.stripe_payment_intent_id = 'pi_myk9_3114_live'
      AND r.kind = 'unfulfilled_charge'
      AND r.status = 'pending'
      AND r.reason = 'show_deleted'
      AND r.amount_cents = 3000
      AND r.show_id = '00000000-0000-0000-0000-000003114035'
      AND r.cart_id = '00000000-0000-0000-0000-000003114075'
  ) THEN
    RAISE EXCEPTION 'FAIL the queued request lost its show, cart, session or amount: %',
      (SELECT jsonb_agg(to_jsonb(r)) FROM public.refund_requests r
        WHERE r.stripe_checkout_session_id = 'cs_myk9_3114_live');
  END IF;
  RAISE NOTICE 'PASS a payment on a deleted show''s open page queues with reason show_deleted';
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. The helper is internal.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF has_function_privilege('authenticated', 'private.count_show_money_blockers(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'private.count_show_money_blockers(uuid)', 'EXECUTE')
     OR has_function_privilege('service_role', 'private.count_show_money_blockers(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL private.count_show_money_blockers is executable by an API role';
  END IF;
  RAISE NOTICE 'PASS private.count_show_money_blockers is internal';
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. No desk payment is recorded on a deleted show (a screen opened before the
--    delete); the show row is re-read under FOR SHARE.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003114103', true);
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000003114103","role":"authenticated"}', true);

DO $$
BEGIN
  BEGIN
    PERFORM public.record_enrollment_payment(
      '00000000-0000-0000-0000-000003114091', 'payment', 25, 'cash');
    RAISE EXCEPTION 'FAIL a payment was recorded on a deleted show';
  EXCEPTION WHEN sqlstate '22023' THEN
    IF SQLERRM NOT LIKE 'This show was deleted%' THEN
      RAISE EXCEPTION 'FAIL wrong refusal for a payment on a deleted show: %', SQLERRM;
    END IF;
  END;
  RAISE NOTICE 'PASS a desk payment on a deleted show is refused';
END;
$$;

RESET ROLE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.show_payments WHERE enrollment_id = '00000000-0000-0000-0000-000003114091') THEN
    RAISE EXCEPTION 'FAIL a show_payments row was written for the deleted show';
  END IF;
END;
$$;

ROLLBACK;
