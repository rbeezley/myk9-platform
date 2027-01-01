-- MYK9-2710: public.financial_report_forms(show_id), the Financial Report's one money read.
-- Behavioural contract for 20261205044300_myk9_2710_financial_report_forms.sql.
-- Plan: docs/plan-financial-report-ledger.md (owner decisions 1-8, 2026-12-05).
--
-- One jsonb payload: forms (one object per entry form), unmatched_refund_cents,
-- service_fee_refunded_cents and formless_entry_ids. Desk money comes from the
-- form's ledger (show_payments) by method, checked against the form's paid_amount -
-- refund_amount; card money from the entries settled Stripe orders list; owed is the form's
-- total; outstanding is owed less money received, floored at zero per form.
--
-- Asserts (each a form on one show, $30 classes, Sunday trial unless noted):
--   A  part refund: $60 cash, $30 cash back: cash $30 net, nothing outstanding;
--   B  refund then repay: $30 cash, $30 cash back, a $30 add-on paid by check: cash 0, check 30;
--   C  unpaid sibling: $30 check on $60: check 30, outstanding 30;
--   D  a form with entries in Sunday and Monday is one row (no trial split);
--   E  cash paid against entries that say check reads as cash;
--   F  a refund with no method: cash 30, no method -10;
--   G  card, partial Stripe refund: collected 60, refunded 10;
--   H  card, full Stripe refund (order 'refunded'): collected 30, refunded 30, order refund 30;
--   I  a deleted card-paid entry is still collected;
--   J  a card entry with no form yet is listed in formless_entry_ids, with no row and no money;
--   K  "Paid in Full: Online" is flagged, with no amount invented, and is not outstanding;
--   L  payment, a refund on a later date, then Payment Due: every desk figure is 0;
--   M  partial payment: $20 on $60 reads $40 outstanding;
--   N  the read covers this show only;
--   O  a caller who may not see the show's money is refused (42501); anon cannot execute;
--   P  a Stripe dashboard refund no entry stamp records: $30 collected, $10 order refund,
--      $20 held, nothing outstanding;
--   Q  a payment-link order covering two forms, $10 stamped on the second form's entry and
--      $5 more refunded in the dashboard: each form keeps its own stamp, and the $5 is
--      returned apart (unmatched_refund_cents), given to no form;
--   S  an old desk entry with no form and ledger rows: its id is listed in
--      formless_entry_ids, and its money is in no form;
--   T  a form with no entries reads zero, with an empty entry list;
--   U  a $30 entry charged with a $2 service fee, fully refunded in the dashboard: the form
--      reads $30 collected, $30 refunded, $0 held; the $2 is service_fee_refunded_cents.
--      With no entry stamp the database still counts the fee owed, so it is outstanding.
--   V  $30 cash, $10 cash back the same day, then Payment Due (one net reversal): every
--      desk figure is 0;
--   W  an old order marked refunded with no refund amount and no stamp ($30 + $2 fee): the
--      form reads $30 refunded, $0 held; the $2 joins service_fee_refunded_cents;
--   X  a group payment (no ledger row) and a refund with no method: one figure, +20;
--   Y  card entries with no form, comped or marked refunded, are listed the same way;
--   Z  a refunded order that is not for entries is not an entry or service-fee refund;
--   R  an old card order with no show_id counts when every entry it lists is this show's;
--   LINK a link the read cannot trust fails it (23514), from either side: a form holding
--      another show's entry; an entry on another show's form; an order of this show listing
--      another show's entry; another show's order listing this show's entry; an order
--      naming another show's form; an entry listed by two orders; an order listing an entry
--      with no recorded fee; an order mixing entries with and without a form; an order with
--      no entry list (NULL); an order naming one form while its entries are on another.
--      An order that accepted no entry (empty list, refunded make-whole) still reads.
-- Codex rounds 1 and 2 (PR #4851): K, P, Q, S, T, U, the held figure on G and H, J's handler.
-- Codex rounds 1-5 (PR #4855): V-Z, R, LINK; J and Y listed, not accounted (round 4). Trial and per-method splits dropped (owner, 2026-12-05).
--
--   psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/myk9_2710_financial_report_forms_test.sql
-- All fixtures roll back.

BEGIN;

INSERT INTO public.roles (id, name, description, is_system)
VALUES ('00000000-0000-0000-0000-000002710801', 'secretary', 'MYK9-2710 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name)
VALUES ('00000000-0000-0000-0000-000002710001', 'MYK9-2710 Club'),
       ('00000000-0000-0000-0000-000002710002', 'MYK9-2710 Other Club');

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id)
VALUES ('00000000-0000-0000-0000-000002710011', 'MYK9-2710 Show', 'AKC',
        current_date, current_date + 1, '00000000-0000-0000-0000-000002710001'),
       ('00000000-0000-0000-0000-000002710012', 'MYK9-2710 Other Show', 'AKC',
        current_date, current_date + 1, '00000000-0000-0000-0000-000002710002');

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type, timezone)
VALUES ('00000000-0000-0000-0000-000002710021', '00000000-0000-0000-0000-000002710011',
        'Sunday', current_date, 'AKC', 'Scent Work', 'America/Chicago'),
       ('00000000-0000-0000-0000-000002710022', '00000000-0000-0000-0000-000002710011',
        'Monday', current_date + 1, 'AKC', 'Scent Work', 'America/Chicago'),
       ('00000000-0000-0000-0000-000002710023', '00000000-0000-0000-0000-000002710012',
        'Other', current_date, 'AKC', 'Scent Work', 'America/Chicago');

INSERT INTO public.people (id, first_name, last_name, email)
VALUES
  ('00000000-0000-0000-0000-000002710051', 'Club', 'Secretary', 'myk9-2710-sec@example.test'),
  ('00000000-0000-0000-0000-000002710052', 'Some', 'Exhibitor', 'myk9-2710-exh@example.test'),
  ('00000000-0000-0000-0000-000002710599', 'Unused', 'Fixture', NULL);

-- One payer per form (a show holds one form per person): ...27105<form>, named "Payer <form>".
INSERT INTO public.people (id, first_name, last_name)
SELECT ('00000000-0000-0000-0000-0000027105' || x.f)::uuid, 'Payer', x.f
  FROM (VALUES ('0a'), ('0b'), ('0c'), ('0d'), ('0e'), ('0f'), ('a0'), ('b0'), ('c0'),
               ('d0'), ('e0'), ('f0'), ('ff'), ('aa'), ('ab'), ('ac'), ('ad'), ('ae'),
               ('af'), ('ba'), ('bb'), ('bc')) AS x(f);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
VALUES
  ('00000000-0000-0000-0000-000002710151', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2710-sec@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000002710152', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2710-exh@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false);

UPDATE public.people SET auth_user_id = fixture.auth_id
  FROM (VALUES
    ('00000000-0000-0000-0000-000002710051'::uuid, '00000000-0000-0000-0000-000002710151'::uuid),
    ('00000000-0000-0000-0000-000002710052'::uuid, '00000000-0000-0000-0000-000002710152'::uuid)
  ) AS fixture(person_id, auth_id)
 WHERE public.people.id = fixture.person_id;

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT '00000000-0000-0000-0000-000002710051', id, '00000000-0000-0000-0000-000002710001',
       true, '00000000-0000-0000-0000-000002710151'
  FROM public.roles WHERE name = 'secretary';

-- Twelve forms on the show, one (ff) on the other show. Form id ...27101<form>.
INSERT INTO public.enrollments (id, show_id, handler_id, payment_status, payment_method)
SELECT ('00000000-0000-0000-0000-0000027101' || x.f)::uuid,
       CASE WHEN x.f = 'ff' THEN '00000000-0000-0000-0000-000002710012'
            ELSE '00000000-0000-0000-0000-000002710011' END::uuid,
       ('00000000-0000-0000-0000-0000027105' || x.f)::uuid, 'pending', x.m
  FROM (VALUES ('0a', 'cash'), ('0b', 'cash'), ('0c', 'check'), ('0d', 'cash'),
               ('0e', 'check'), ('0f', 'cash'), ('a0', 'online'), ('b0', 'online'),
               ('c0', 'online'), ('d0', 'cash'), ('e0', 'cash'), ('f0', 'cash'),
               ('ff', 'cash'), ('aa', 'online'), ('ab', 'online'), ('ac', 'online'),
               ('ad', 'cash'), ('ae', 'online'), ('af', 'cash'), ('ba', 'online'),
               ('bb', 'cash'), ('bc', 'online')) AS x(f, m);

-- Entries ...2710e<form><n>, $30 each; trial Sunday unless the third column says Monday.
INSERT INTO public.entries (id, show_id, trial_id, registration_id, entry_status,
                            payment_status, payment_method, entry_fee, created_at)
SELECT ('00000000-0000-0000-0000-0000027102' || x.e)::uuid,
       CASE WHEN x.f = 'ff' THEN '00000000-0000-0000-0000-000002710012'
            ELSE '00000000-0000-0000-0000-000002710011' END::uuid,
       CASE WHEN x.f = 'ff' THEN '00000000-0000-0000-0000-000002710023'
            WHEN x.mon THEN '00000000-0000-0000-0000-000002710022'
            ELSE '00000000-0000-0000-0000-000002710021' END::uuid,
       ('00000000-0000-0000-0000-0000027101' || x.f)::uuid, 'submitted', 'pending', x.m, 30,
       now() - interval '1 day'
  FROM (VALUES ('11', '0a', false, 'cash'), ('12', '0a', false, 'cash'),
               ('21', '0b', false, 'cash'),
               ('31', '0c', false, 'check'), ('32', '0c', false, 'check'),
               ('41', '0d', false, 'cash'), ('42', '0d', true, 'cash'),
               ('51', '0e', false, 'check'),
               ('61', '0f', false, 'cash'),
               ('71', 'a0', false, 'online'), ('72', 'a0', false, 'online'),
               ('81', 'b0', false, 'online'),
               ('91', 'c0', false, 'online'),
               ('a1', 'd0', false, 'cash'),
               ('b1', 'e0', false, 'cash'),
               ('c1', 'f0', false, 'cash'), ('c2', 'f0', false, 'cash'),
               ('f1', 'ff', false, 'cash'),
               ('75', 'aa', false, 'online'), ('76', 'ab', false, 'online'),
               ('77', 'ac', false, 'online'), ('78', 'ae', false, 'online'),
               ('d1', 'af', false, 'cash'),
               ('d3', 'ba', false, 'online'),
               ('d5', 'bb', false, 'cash'), ('d6', 'bc', false, 'online')) AS x(e, f, mon, m);

-- J: a card entry with no form yet (the checkout has not synced), as the payment service
-- writes it.
SET LOCAL ROLE service_role;
INSERT INTO public.entries (id, show_id, trial_id, registration_id, handler_id, entry_status,
                            payment_status, payment_method, entry_fee)
VALUES ('00000000-0000-0000-0000-000002710201', '00000000-0000-0000-0000-000002710011',
        '00000000-0000-0000-0000-000002710021', NULL, '00000000-0000-0000-0000-000002710599',
        'submitted', 'paid', 'online', 30);
-- S: a desk late entry with no form, its money on its own ledger rows.
INSERT INTO public.entries (id, show_id, trial_id, registration_id, handler_id, entry_status,
                            payment_status, payment_method, entry_fee)
VALUES ('00000000-0000-0000-0000-000002710202', '00000000-0000-0000-0000-000002710011',
        '00000000-0000-0000-0000-000002710021', NULL, NULL, 'withdrawn', 'refunded',
        'cash', 30);
-- Y: card entries with no form that owe nothing by the form rule: one comped, one marked
-- refunded with no Stripe stamp.
INSERT INTO public.entries (id, show_id, trial_id, registration_id, handler_id, entry_status,
                            payment_status, payment_method, entry_fee, comped)
VALUES ('00000000-0000-0000-0000-000002710203', '00000000-0000-0000-0000-000002710011',
        '00000000-0000-0000-0000-000002710021', NULL, NULL, 'submitted', 'paid', 'online', 30,
        true),
       ('00000000-0000-0000-0000-000002710204', '00000000-0000-0000-0000-000002710011',
        '00000000-0000-0000-0000-000002710021', NULL, NULL, 'withdrawn', 'refunded', 'online',
        30, false);
RESET ROLE;
INSERT INTO public.show_payments (show_id, entry_id, kind, amount, method, received_on)
VALUES ('00000000-0000-0000-0000-000002710011', '00000000-0000-0000-0000-000002710202',
        'payment', 30, 'cash', current_date - 1),
       ('00000000-0000-0000-0000-000002710011', '00000000-0000-0000-0000-000002710202',
        'refund', -10, 'cash', current_date);

-- Card orders: G both entries; H one entry, then fully refunded; I one entry, then deleted;
-- J the formless entry.
INSERT INTO public.stripe_orders (id, stripe_payment_intent_id, amount_cents, status,
                                  order_type, show_id, entry_ids, enrollment_id)
VALUES
  ('00000000-0000-0000-0000-000002710301', 'pi_2710_g', 6000, 'succeeded', 'entry',
   '00000000-0000-0000-0000-000002710011',
   ARRAY['00000000-0000-0000-0000-000002710271', '00000000-0000-0000-0000-000002710272']::uuid[],
   '00000000-0000-0000-0000-0000027101a0'),
  ('00000000-0000-0000-0000-000002710302', 'pi_2710_h', 3000, 'succeeded', 'entry',
   '00000000-0000-0000-0000-000002710011',
   ARRAY['00000000-0000-0000-0000-000002710281']::uuid[], '00000000-0000-0000-0000-0000027101b0'),
  ('00000000-0000-0000-0000-000002710303', 'pi_2710_i', 3000, 'succeeded', 'entry',
   '00000000-0000-0000-0000-000002710011',
   ARRAY['00000000-0000-0000-0000-000002710291']::uuid[], '00000000-0000-0000-0000-0000027101c0'),
  ('00000000-0000-0000-0000-000002710304', 'pi_2710_j', 3000, 'succeeded', 'entry',
   '00000000-0000-0000-0000-000002710011',
   ARRAY['00000000-0000-0000-0000-000002710201']::uuid[], NULL),
  -- P: refunded $10 in the Stripe dashboard; no entry stamp.
  ('00000000-0000-0000-0000-000002710305', 'pi_2710_p', 3000, 'succeeded', 'entry',
   '00000000-0000-0000-0000-000002710011',
   ARRAY['00000000-0000-0000-0000-000002710275']::uuid[], '00000000-0000-0000-0000-0000027101aa'),
  -- Q: a payment link covering two forms, naming neither.
  ('00000000-0000-0000-0000-000002710306', 'pi_2710_q', 6000, 'succeeded', 'entry',
   '00000000-0000-0000-0000-000002710011',
   ARRAY['00000000-0000-0000-0000-000002710276', '00000000-0000-0000-0000-000002710277']::uuid[],
   NULL);
-- U: $30 entry plus a $2 service fee.
INSERT INTO public.stripe_orders (id, stripe_payment_intent_id, amount_cents, status,
                                  order_type, show_id, entry_ids, enrollment_id,
                                  entry_subtotal_cents, platform_fee_cents)
VALUES ('00000000-0000-0000-0000-000002710307', 'pi_2710_u', 3200, 'succeeded', 'entry',
        '00000000-0000-0000-0000-000002710011',
        ARRAY['00000000-0000-0000-0000-000002710278']::uuid[],
        '00000000-0000-0000-0000-0000027101ae', 3000, 200);
-- Y: the two formless entries' card orders. Z: a refunded order that is not for entries.
INSERT INTO public.stripe_orders (id, stripe_payment_intent_id, amount_cents, status,
                                  order_type, show_id, entry_ids, enrollment_id)
VALUES
  ('00000000-0000-0000-0000-000002710308', 'pi_2710_y1', 3000, 'succeeded', 'entry',
   '00000000-0000-0000-0000-000002710011',
   ARRAY['00000000-0000-0000-0000-000002710203']::uuid[], NULL),
  ('00000000-0000-0000-0000-000002710309', 'pi_2710_y2', 3000, 'succeeded', 'entry',
   '00000000-0000-0000-0000-000002710011',
   ARRAY['00000000-0000-0000-0000-000002710204']::uuid[], NULL),
  ('00000000-0000-0000-0000-000002710310', 'pi_2710_z', 500, 'refunded', 'catalog',
   '00000000-0000-0000-0000-000002710011', '{}'::uuid[], NULL);
-- R: an old card order with no show_id; its one entry is this show's.
INSERT INTO public.stripe_orders (id, stripe_payment_intent_id, amount_cents, status,
                                  order_type, show_id, entry_ids, enrollment_id)
VALUES ('00000000-0000-0000-0000-000002710312', 'pi_2710_r', 3000, 'succeeded', 'entry', NULL,
        ARRAY['00000000-0000-0000-0000-0000027102d6']::uuid[],
        '00000000-0000-0000-0000-0000027101bc');
-- W: an old order marked refunded that records no refund amount and stamps no entry: $30
-- entry plus a $2 service fee.
INSERT INTO public.stripe_orders (id, stripe_payment_intent_id, amount_cents, status,
                                  order_type, show_id, entry_ids, enrollment_id,
                                  entry_subtotal_cents, platform_fee_cents)
VALUES ('00000000-0000-0000-0000-000002710311', 'pi_2710_w', 3200, 'refunded', 'entry',
        '00000000-0000-0000-0000-000002710011',
        ARRAY['00000000-0000-0000-0000-0000027102d3']::uuid[],
        '00000000-0000-0000-0000-0000027101ba', 3000, 200);

-- Stripe refund stamps, as the refund flows write them (service role).
SET LOCAL ROLE service_role;
UPDATE public.entries SET refund_amount = 10, refunded_at = now(), payment_status = 'refunded'
 WHERE id = '00000000-0000-0000-0000-000002710271';
UPDATE public.entries SET refund_amount = 30, refunded_at = now(), payment_status = 'refunded'
 WHERE id = '00000000-0000-0000-0000-000002710281';
UPDATE public.stripe_orders SET status = 'refunded', refunded_cents = 3000, refunded_at = now()
 WHERE id = '00000000-0000-0000-0000-000002710302';
UPDATE public.stripe_orders SET refunded_cents = 1000, refunded_at = now()
 WHERE id = '00000000-0000-0000-0000-000002710305';
UPDATE public.entries SET refund_amount = 10, refunded_at = now(), payment_status = 'refunded'
 WHERE id = '00000000-0000-0000-0000-000002710277';
UPDATE public.stripe_orders SET refunded_cents = 1500, refunded_at = now()
 WHERE id = '00000000-0000-0000-0000-000002710306';
UPDATE public.stripe_orders SET status = 'refunded', refunded_cents = 3200, refunded_at = now()
 WHERE id = '00000000-0000-0000-0000-000002710307';
-- X: money with no ledger row (a group payment), as the form records it.
UPDATE public.enrollments SET paid_amount = 30, payment_status = 'paid'
 WHERE id = '00000000-0000-0000-0000-0000027101bb';
RESET ROLE;
UPDATE public.entries SET deleted_at = now()
 WHERE id = '00000000-0000-0000-0000-000002710291';
UPDATE public.stripe_orders SET refunded_cents = 500, refunded_at = now()
 WHERE id = '00000000-0000-0000-0000-000002710310';

-- Desk money, through the secretary's RPC.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002710151', true);

-- A: $60 cash, $30 cash back.
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-00000271010a', 'payment', NULL, 'cash', NULL, NULL, NULL);
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-00000271010a', 'refund', 30, 'cash', NULL, NULL, 'back');
-- B: $30 cash, $30 cash back, then a $30 add-on paid in full by check.
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-00000271010b', 'payment', NULL, 'cash', NULL, NULL, NULL);
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-00000271010b', 'refund', 30, 'cash', NULL, NULL, 'back');
RESET ROLE;
INSERT INTO public.entries (id, show_id, trial_id, registration_id, entry_status,
                            payment_status, payment_method, entry_fee)
VALUES ('00000000-0000-0000-0000-000002710222', '00000000-0000-0000-0000-000002710011',
        '00000000-0000-0000-0000-000002710021', '00000000-0000-0000-0000-00000271010b',
        'submitted', 'pending', 'check', 30);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002710151', true);
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-00000271010b', 'payment', NULL, 'check', NULL, '101', NULL);
-- C: $30 check on $60.
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-00000271010c', 'payment', 30, 'check', NULL, '102', NULL);
-- D: paid in full, cash.
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-00000271010d', 'payment', NULL, 'cash', NULL, NULL, NULL);
-- E: entries say check; the form is paid in cash.
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-00000271010e', 'payment', NULL, 'cash', NULL, NULL, NULL);
-- F: $30 cash, $10 refunded some other way (no method).
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-00000271010f', 'payment', NULL, 'cash', NULL, NULL, NULL);
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-00000271010f', 'refund', 10, NULL, NULL, NULL, 'other');
-- K: Paid in Full: Online.
SELECT public.mark_enrollment_paid_online('00000000-0000-0000-0000-0000027101d0');
-- L: $30 cash two days ago, $10 cash back today, then Payment Due.
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-0000027101e0', 'payment', NULL, 'cash', current_date - 2, NULL, NULL);
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-0000027101e0', 'refund', 10, 'cash', NULL, NULL, 'back');
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-0000027101e0', 'reversal', NULL, NULL, NULL, NULL, NULL);
-- M: $20 cash on $60.
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-0000027101f0', 'payment', 20, 'cash', NULL, NULL, NULL);
-- V: $30 cash, $10 cash back the same day, then Payment Due (one net reversal).
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-0000027101af', 'payment', NULL, 'cash', NULL, NULL, NULL);
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-0000027101af', 'refund', 10, 'cash', NULL, NULL, 'back');
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-0000027101af', 'reversal', NULL, NULL, NULL, NULL, NULL);
-- X: $10 of the group payment refunded with no method.
SELECT public.record_enrollment_payment('00000000-0000-0000-0000-0000027101bb', 'refund', 10, NULL, NULL, NULL, 'other');
-- Other show's form: paid, so it would show if the read leaked.
-- MYK9-2303: on form G the club paid $7.50 back itself after the payout. It is its own figure:
-- G's other figures below read exactly as they did without it.
RESET ROLE;
WITH g AS (
  SELECT e.id, e.show_id FROM public.entries e
   WHERE e.registration_id = '00000000-0000-0000-0000-0000027101a0' ORDER BY e.id LIMIT 1
), paid AS (
  INSERT INTO public.club_settled_refunds (show_id, entry_id, amount, paid_on, method)
  SELECT g.show_id, g.id, 7.50, current_date, 'check' FROM g RETURNING entry_id
)
SELECT entry_id AS t2710_g_entry FROM paid \gset
UPDATE public.entries SET club_refunded_amount = 7.50 WHERE id = :'t2710_g_entry';

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002710151', true);

CREATE TEMP TABLE t2710_payload ON COMMIT DROP AS
SELECT public.financial_report_forms('00000000-0000-0000-0000-000002710011') AS p;

CREATE TEMP TABLE t2710_rows ON COMMIT DROP AS
SELECT r.*
  FROM t2710_payload t,
       jsonb_to_recordset(t.p->'forms') AS r(
         form_id uuid, confirmation_number text, payer_id uuid, payer_name text,
         payment_status text, payment_method text, entry_ids uuid[],
         owed_cents bigint, desk_paid_cents bigint, desk_refunded_cents bigint,
         desk_cash_cents bigint, desk_check_cents bigint, desk_no_method_cents bigint,
         card_collected_cents bigint, card_refunded_cents bigint,
         card_order_refunded_cents bigint, card_held_cents bigint, marked_paid_online boolean,
         outstanding_cents bigint, club_refunded_cents bigint);

RESET ROLE;

CREATE TEMP TABLE t2710_expect (label text, got text, want text) ON COMMIT DROP;
GRANT ALL ON t2710_expect TO authenticated;

-- One form's money as text. Desk: cash, check, no method (signed). Card: collected, refunded, order refund.
CREATE OR REPLACE FUNCTION pg_temp.f2710(p_form text) RETURNS text
LANGUAGE sql AS $$
  SELECT format('owed=%s cash=%s check=%s nomethod=%s card=%s/%s/%s held=%s out=%s online=%s payer=%s',
                r.owed_cents, r.desk_cash_cents, r.desk_check_cents, r.desk_no_method_cents,
                r.card_collected_cents, r.card_refunded_cents, r.card_order_refunded_cents,
                r.card_held_cents, r.outstanding_cents, r.marked_paid_online,
                COALESCE(r.payer_name, '-'))
    FROM t2710_rows r
   WHERE r.form_id = ('00000000-0000-0000-0000-0000027101' || p_form)::uuid $$;

INSERT INTO t2710_expect VALUES
  ('A part refund', pg_temp.f2710('0a'),
   'owed=0 cash=3000 check=0 nomethod=0 card=0/0/0 held=0 out=0 online=f payer=Payer 0a'),
  ('B refund then repay', pg_temp.f2710('0b'),
   'owed=3000 cash=0 check=3000 nomethod=0 card=0/0/0 held=0 out=0 online=f payer=Payer 0b'),
  ('C unpaid sibling', pg_temp.f2710('0c'),
   'owed=6000 cash=0 check=3000 nomethod=0 card=0/0/0 held=0 out=3000 online=f payer=Payer 0c'),
  ('D a form with entries in two trials', pg_temp.f2710('0d'),
   'owed=6000 cash=6000 check=0 nomethod=0 card=0/0/0 held=0 out=0 online=f payer=Payer 0d'),
  ('E cash against check entries', pg_temp.f2710('0e'),
   'owed=3000 cash=3000 check=0 nomethod=0 card=0/0/0 held=0 out=0 online=f payer=Payer 0e'),
  ('F refund with no method', pg_temp.f2710('0f'),
   'owed=0 cash=3000 check=0 nomethod=-1000 card=0/0/0 held=0 out=0 online=f payer=Payer 0f'),
  ('G partial Stripe refund', pg_temp.f2710('a0'),
   'owed=3000 cash=0 check=0 nomethod=0 card=6000/1000/1000 held=5000 out=0 online=f payer=Payer a0'),
  ('H full Stripe refund', pg_temp.f2710('b0'),
   'owed=0 cash=0 check=0 nomethod=0 card=3000/3000/3000 held=0 out=0 online=f payer=Payer b0'),
  ('I deleted card entry still collected', pg_temp.f2710('c0'),
   'owed=0 cash=0 check=0 nomethod=0 card=3000/0/0 held=3000 out=0 online=f payer=Payer c0'),
  ('K Paid in Full: Online flagged, no amount', pg_temp.f2710('d0'),
   'owed=3000 cash=0 check=0 nomethod=0 card=0/0/0 held=0 out=0 online=t payer=Payer d0'),
  ('L Payment Due after a later refund nets to zero', pg_temp.f2710('e0'),
   'owed=3000 cash=0 check=0 nomethod=0 card=0/0/0 held=0 out=3000 online=f payer=Payer e0'),
  ('M partial payment outstanding', pg_temp.f2710('f0'),
   'owed=6000 cash=2000 check=0 nomethod=0 card=0/0/0 held=0 out=4000 online=f payer=Payer f0'),
  ('P dashboard refund with no stamp', pg_temp.f2710('aa'),
   'owed=3000 cash=0 check=0 nomethod=0 card=3000/0/1000 held=2000 out=0 online=f payer=Payer aa'),
  ('Q payment link, first form keeps no refund', pg_temp.f2710('ab'),
   'owed=3000 cash=0 check=0 nomethod=0 card=3000/0/0 held=3000 out=0 online=f payer=Payer ab'),
  ('Q payment link, second form keeps its stamp', pg_temp.f2710('ac'),
   'owed=0 cash=0 check=0 nomethod=0 card=3000/1000/1000 held=2000 out=0 online=f payer=Payer ac'),
  ('T a form with no entries reads zero', pg_temp.f2710('ad'),
   'owed=0 cash=0 check=0 nomethod=0 card=0/0/0 held=0 out=0 online=f payer=Payer ad');

INSERT INTO t2710_expect
SELECT 'G the club refund is its own figure, and zero on every other form',
       (SELECT string_agg(format('%s=%s', right(r.form_id::text, 2), r.club_refunded_cents), ',')
          FROM t2710_rows r WHERE r.club_refunded_cents IS DISTINCT FROM 0), 'a0=750';

INSERT INTO t2710_expect
SELECT 'Q, U and W refunds no form owns are returned apart',
       (SELECT format('unmatched=%s service_fee=%s', t.p->>'unmatched_refund_cents',
                      t.p->>'service_fee_refunded_cents')
          FROM t2710_payload t),
       'unmatched=500 service_fee=400';

INSERT INTO t2710_expect
SELECT 'S an old desk entry with no form is named, and its money is in no form',
       (SELECT format('listed=%s in_forms=%s',
                      t.p->'formless_entry_ids' ? '00000000-0000-0000-0000-000002710202',
                      EXISTS (SELECT 1 FROM t2710_rows r
                               WHERE r.entry_ids @> ARRAY['00000000-0000-0000-0000-000002710202'::uuid]))
          FROM t2710_payload t),
       'listed=t in_forms=f';

-- Outstanding follows the database's own balance: a dashboard refund stamps no entry, so the
-- entry still counts as owed and no longer as card-paid (as Show Desk reads it).
INSERT INTO t2710_expect
SELECT 'U service fee refund is not taken from the form', pg_temp.f2710('ae'),
       'owed=3000 cash=0 check=0 nomethod=0 card=3000/0/3000 held=0 out=3000 online=f payer=Payer ae';

INSERT INTO t2710_expect
SELECT 'J and Y card entries with no form are listed, with no row',
       (SELECT format('listed=%s,%s,%s in_forms=%s',
                      t.p->'formless_entry_ids' ? '00000000-0000-0000-0000-000002710201',
                      t.p->'formless_entry_ids' ? '00000000-0000-0000-0000-000002710203',
                      t.p->'formless_entry_ids' ? '00000000-0000-0000-0000-000002710204',
                      EXISTS (SELECT 1 FROM t2710_rows r
                               WHERE r.entry_ids && ARRAY['00000000-0000-0000-0000-000002710201',
                                                         '00000000-0000-0000-0000-000002710203',
                                                         '00000000-0000-0000-0000-000002710204']::uuid[]))
          FROM t2710_payload t),
       'listed=t,t,t in_forms=f';

INSERT INTO t2710_expect
SELECT 'N only this show''s forms', (SELECT count(*)::text FROM t2710_rows), '21';

INSERT INTO t2710_expect
SELECT 'R an old card order with no show is this show''s when its entries are',
       pg_temp.f2710('bc'),
       'owed=3000 cash=0 check=0 nomethod=0 card=3000/0/0 held=3000 out=0 online=f payer=Payer bc';

INSERT INTO t2710_expect VALUES
  ('V Payment Due after a same-day refund nets to zero', pg_temp.f2710('af'),
   'owed=3000 cash=0 check=0 nomethod=0 card=0/0/0 held=0 out=3000 online=f payer=Payer af'),
  ('W an old refunded order with no amount reads as refunded', pg_temp.f2710('ba'),
   'owed=3000 cash=0 check=0 nomethod=0 card=3000/0/3000 held=0 out=3000 online=f payer=Payer ba'),
  ('X a group payment and a refund with no method read as one figure', pg_temp.f2710('bb'),
   'owed=0 cash=0 check=0 nomethod=2000 card=0/0/0 held=0 out=0 online=f payer=Payer bb');

INSERT INTO t2710_expect
SELECT 'N entry ids per form', (SELECT cardinality(r.entry_ids)::text FROM t2710_rows r
                                 WHERE r.form_id = '00000000-0000-0000-0000-0000027101a0'), '2';

-- LINK. Each change below is made and undone inside its own block; the read must fail with
-- 23514. Run as the owner so the fixture edits pass; the secretary's claim is still set.
-- Only the read's own 23514 counts as refused: a setup statement that fails fails the test.
-- The outer block always ends in P2710, which undoes the change and carries the verdict.
CREATE OR REPLACE FUNCTION pg_temp.f2710_link(p_label text, p_change text,
                                              p_want text DEFAULT 'refused') RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_got text;
BEGIN
  BEGIN
    EXECUTE p_change;
    BEGIN
      PERFORM public.financial_report_forms('00000000-0000-0000-0000-000002710011');
      v_got := 'read';
    EXCEPTION WHEN check_violation THEN
      v_got := 'refused';
    END;
    RAISE EXCEPTION '%', v_got USING ERRCODE = 'P2710';
  EXCEPTION WHEN SQLSTATE 'P2710' THEN
    INSERT INTO t2710_expect VALUES (p_label, SQLERRM, p_want);
  END;
END $$;

SELECT pg_temp.f2710_link('LINK a form holding another show''s entry',
  $q$UPDATE public.entries SET registration_id = '00000000-0000-0000-0000-00000271010a'
      WHERE id = '00000000-0000-0000-0000-0000027102f1'$q$);
SELECT pg_temp.f2710_link('LINK an entry of this show on another show''s form',
  $q$UPDATE public.entries SET registration_id = '00000000-0000-0000-0000-0000027101ff'
      WHERE id = '00000000-0000-0000-0000-000002710261'$q$);
SELECT pg_temp.f2710_link('LINK an order of this show listing another show''s entry',
  $q$UPDATE public.stripe_orders
        SET entry_ids = entry_ids || '00000000-0000-0000-0000-0000027102f1'::uuid
      WHERE id = '00000000-0000-0000-0000-000002710305'$q$);
SELECT pg_temp.f2710_link('LINK another show''s order listing this show''s entry',
  $q$UPDATE public.stripe_orders SET show_id = '00000000-0000-0000-0000-000002710012'
      WHERE id = '00000000-0000-0000-0000-000002710305'$q$);
SELECT pg_temp.f2710_link('LINK an order naming another show''s form',
  $q$UPDATE public.stripe_orders SET enrollment_id = '00000000-0000-0000-0000-0000027101ff'
      WHERE id = '00000000-0000-0000-0000-000002710305'$q$);
SELECT pg_temp.f2710_link('LINK an entry listed by two orders',
  $q$UPDATE public.stripe_orders
        SET entry_ids = entry_ids || '00000000-0000-0000-0000-000002710275'::uuid
      WHERE id = '00000000-0000-0000-0000-000002710301'$q$);
SELECT pg_temp.f2710_link('LINK an order listing an entry with no recorded fee',
  $q$UPDATE public.entries SET entry_fee = NULL
      WHERE id = '00000000-0000-0000-0000-000002710275'$q$);
SELECT pg_temp.f2710_link('LINK an order with no entry list (NULL)',
  $q$UPDATE public.stripe_orders SET entry_ids = NULL
      WHERE id = '00000000-0000-0000-0000-000002710305'$q$);
SELECT pg_temp.f2710_link('LINK an order naming one form, listing another form''s entry',
  $q$UPDATE public.stripe_orders SET enrollment_id = '00000000-0000-0000-0000-0000027101ab'
      WHERE id = '00000000-0000-0000-0000-000002710305'$q$);
SELECT pg_temp.f2710_link('LINK an order that accepted no entry (empty list) still reads',
  $q$INSERT INTO public.stripe_orders (id, stripe_payment_intent_id, amount_cents, status,
                                      order_type, show_id, entry_ids, enrollment_id,
                                      make_whole_refunded_cents)
     VALUES ('00000000-0000-0000-0000-000002710313', 'pi_2710_empty', 3200, 'refunded',
             'entry', '00000000-0000-0000-0000-000002710011', '{}'::uuid[], NULL, 3200)$q$,
  'read');
SELECT pg_temp.f2710_link('LINK an order mixing entries with and without a form',
  $q$UPDATE public.stripe_orders
        SET entry_ids = entry_ids || '00000000-0000-0000-0000-000002710201'::uuid
      WHERE id = '00000000-0000-0000-0000-000002710305'$q$);

-- O. An exhibitor of no office is refused; anon cannot execute.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002710152', true);
DO $$
BEGIN
  PERFORM * FROM public.financial_report_forms('00000000-0000-0000-0000-000002710011');
  INSERT INTO t2710_expect VALUES ('O exhibitor refused', 'read', 'refused');
EXCEPTION WHEN insufficient_privilege THEN
  INSERT INTO t2710_expect VALUES ('O exhibitor refused', 'refused', 'refused');
END $$;
RESET ROLE;

INSERT INTO t2710_expect
SELECT 'O grants',
       concat_ws(',',
         has_function_privilege('anon', 'public.financial_report_forms(uuid)', 'EXECUTE'),
         has_function_privilege('authenticated', 'public.financial_report_forms(uuid)', 'EXECUTE'),
         has_function_privilege('service_role', 'public.financial_report_forms(uuid)', 'EXECUTE')),
       'f,t,t';

DO $$
DECLARE r record; v_fail int := 0;
BEGIN
  FOR r IN SELECT * FROM t2710_expect ORDER BY label LOOP
    IF r.got IS DISTINCT FROM r.want THEN
      RAISE WARNING 'FAIL %: got %, want %', r.label, r.got, r.want;
      v_fail := v_fail + 1;
    ELSE
      RAISE NOTICE 'PASS %', r.label;
    END IF;
  END LOOP;
  IF v_fail > 0 THEN
    RAISE EXCEPTION 'FAIL MYK9-2710: % form money case(s) wrong', v_fail;
  END IF;
END;
$$;

ROLLBACK;
