-- MYK9-2303: refunds the club settles itself, recorded on the entry.
--
-- Once a show's payout is `completed` the platform no longer holds the money, so
-- stripe-refund-entry refuses (payout_already_sent) and the club pays the exhibitor
-- directly (check, cash, other). Today that leaves no record anywhere: the Financial
-- Report still counts the money as retained and the refund-to-decide rule never
-- resolves. This migration adds the record.
--
--   * public.club_settled_refunds: an append-only ledger. A payment is a positive row;
--     a mistake is fixed by a reversing negative row (reverses_id, UNIQUE so a row is
--     reversed once), never an edit. Rows are never updated or deleted.
--   * entries.club_refunded_amount: the net of the entry's ledger rows, cached so every
--     reader that already loads entries (the replicated cache, reports, refund-to-decide)
--     gets it with no second read. Written only in the transaction that writes the
--     ledger row; a guard trigger refuses every other writer.
--   * record_club_settled_refund / reverse_club_settled_refund: the only writers.
--
-- Deliberately untouched: entries.refund_amount / refund_notes / refunded_at (Stripe
-- refunds, service role only), restrict_entry_refund_columns, show_payouts and the
-- payout math. The platform payout is a historical fact and never moves.
--
-- Refunds are never automatic: this records money a person already paid out of the
-- club's own account. It calls nothing at Stripe.
--
--   * financial_report_forms and club_show_payout_figures each gain one figure,
--     club_refunded_cents, beside (never inside) their refund figures.
--
-- Plan: docs/plan-club-settled-refunds.md

BEGIN;

-- ---------------------------------------------------------------------------
-- ledger
-- ---------------------------------------------------------------------------

CREATE TABLE public.club_settled_refunds (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  show_id          uuid NOT NULL REFERENCES public.shows(id) ON DELETE RESTRICT,
  entry_id         uuid NOT NULL REFERENCES public.entries(id) ON DELETE RESTRICT,
  amount           numeric(10, 2) NOT NULL,
  reverses_id      uuid REFERENCES public.club_settled_refunds(id) ON DELETE RESTRICT,
  paid_on          date,
  method           text,
  reference        text,
  note             text,
  recorded_by      uuid,
  client_refund_id uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT club_settled_refunds_reverses_id_key UNIQUE (reverses_id),
  CONSTRAINT club_settled_refunds_client_refund_id_key UNIQUE (client_refund_id),
  CONSTRAINT club_settled_refunds_method_check
    CHECK (method IS NULL OR method IN ('check', 'cash', 'other')),
  CONSTRAINT club_settled_refunds_shape CHECK (
    (amount > 0 AND reverses_id IS NULL AND paid_on IS NOT NULL AND method IS NOT NULL)
    OR
    (amount < 0 AND reverses_id IS NOT NULL AND paid_on IS NULL AND method IS NULL)
  )
);

CREATE INDEX club_settled_refunds_entry_id_idx ON public.club_settled_refunds (entry_id);
CREATE INDEX club_settled_refunds_show_id_idx ON public.club_settled_refunds (show_id);

COMMENT ON TABLE public.club_settled_refunds IS
  'MYK9-2303: refunds a club paid an exhibitor directly after the show payout completed. Append-only: a payment is a positive row, a mistake is a negative reversing row (reverses_id). Written only by record_club_settled_refund() and reverse_club_settled_refund(). Never touches Stripe, entries.refund_amount or show_payouts.';
COMMENT ON COLUMN public.club_settled_refunds.amount IS
  'Dollars. Positive: money the club paid back. Negative: a reversal of reverses_id (exactly minus the original).';
COMMENT ON COLUMN public.club_settled_refunds.recorded_by IS
  'people.id of the caller (get_my_person_id()). Not auth.uid().';
COMMENT ON COLUMN public.club_settled_refunds.client_refund_id IS
  'Client-generated retry key: the same key again returns the row already written instead of writing a second one.';

INSERT INTO private.person_merge_column_map (table_name, column_name, refers_to, rule, note) VALUES
  ('club_settled_refunds', 'recorded_by', 'person', 'stays', 'history')
ON CONFLICT (table_name, column_name) DO NOTHING;

-- Rows are never updated or deleted, not even by service_role.
CREATE OR REPLACE FUNCTION private.club_settled_refunds_append_only()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'club_settled_refunds is append-only; record a reversal instead'
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION private.club_settled_refunds_append_only() FROM PUBLIC;

CREATE TRIGGER club_settled_refunds_append_only
  BEFORE UPDATE OR DELETE ON public.club_settled_refunds
  FOR EACH ROW EXECUTE FUNCTION private.club_settled_refunds_append_only();

-- Who may read: the same predicate as show_payouts_select (site admin, the show's
-- secretary, the show's club admin).
ALTER TABLE public.club_settled_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_settled_refunds FORCE ROW LEVEL SECURITY;

CREATE POLICY club_settled_refunds_select ON public.club_settled_refunds
  FOR SELECT TO authenticated
  USING (
    (SELECT public.is_site_admin())
    OR EXISTS (
      SELECT 1 FROM public.shows s
      WHERE s.id = club_settled_refunds.show_id
        AND (public.is_club_admin(s.club_id) OR public.is_show_secretary(s.id))
    )
  );

-- Default privileges hand anon AND authenticated full CRUD (+TRUNCATE etc.) on a new
-- table (MYK9-93) and a GRANT never narrows, so revoke first, then grant exactly this.
REVOKE ALL ON public.club_settled_refunds FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.club_settled_refunds TO authenticated;
GRANT ALL ON public.club_settled_refunds TO service_role;
-- Codex #4292: service_role writes only through the two SECURITY DEFINER RPCs (which
-- run as the owner). A direct INSERT would skip the cap and leave the cached total
-- behind; TRUNCATE would erase the trail without firing the row trigger. Hosted
-- defaults grant it everything, so revoke explicitly (entry_status_history precedent).
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.club_settled_refunds FROM service_role;

-- ---------------------------------------------------------------------------
-- entries.club_refunded_amount + write guard
-- ---------------------------------------------------------------------------

ALTER TABLE public.entries
  ADD COLUMN club_refunded_amount numeric(10, 2) NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.entries.club_refunded_amount IS
  'MYK9-2303: net dollars the club paid this entry''s exhibitor directly after the payout. Always equal to the sum of the entry''s club_settled_refunds rows (enforced by trg_restrict_entry_club_refunded_amount_*). Separate from refund_amount, which is the Stripe refund.';

-- The entries_update RLS policy gives managers full-row UPDATE through PostgREST, so a
-- privilege flag a caller could set would not hold the line (Codex, #4292). The guard
-- is an invariant instead: whoever writes the column, service role included, it must
-- equal the sum of the entry's ledger rows. The ledger itself is append-only and has
-- no INSERT grant for authenticated, so only the two RPCs below (which insert the
-- ledger row first, then move the total) can ever change the figure.
CREATE OR REPLACE FUNCTION private.restrict_entry_club_refunded_amount()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ledger numeric;
BEGIN
  SELECT COALESCE(sum(r.amount), 0) INTO v_ledger
    FROM public.club_settled_refunds r
   WHERE r.entry_id = NEW.id;

  IF NEW.club_refunded_amount IS DISTINCT FROM v_ledger THEN
    RAISE EXCEPTION 'club_refunded_amount must equal the sum of the entry''s club_settled_refunds rows'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.restrict_entry_club_refunded_amount() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_restrict_entry_club_refunded_amount_update ON public.entries;
CREATE TRIGGER trg_restrict_entry_club_refunded_amount_update
  BEFORE UPDATE OF club_refunded_amount ON public.entries
  FOR EACH ROW
  EXECUTE FUNCTION private.restrict_entry_club_refunded_amount();

DROP TRIGGER IF EXISTS trg_restrict_entry_club_refunded_amount_insert ON public.entries;
CREATE TRIGGER trg_restrict_entry_club_refunded_amount_insert
  BEFORE INSERT ON public.entries
  FOR EACH ROW
  WHEN (NEW.club_refunded_amount <> 0)
  EXECUTE FUNCTION private.restrict_entry_club_refunded_amount();

-- ---------------------------------------------------------------------------
-- authorization: the same three checks stripe-refund-entry makes
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.can_settle_club_refund(p_show_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (SELECT public.is_site_admin())
      OR (SELECT public.is_show_secretary(p_show_id))
      OR (SELECT public.is_show_club_admin(p_show_id));
$$;

REVOKE ALL ON FUNCTION private.can_settle_club_refund(uuid) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- record_club_settled_refund
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.record_club_settled_refund(
  p_entry_id uuid,
  p_amount numeric,
  p_paid_on date,
  p_method text,
  p_reference text,
  p_note text,
  p_client_refund_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_entry   public.entries%ROWTYPE;
  v_row     public.club_settled_refunds%ROWTYPE;
  v_balance numeric;
  v_total   numeric;
  v_today   date;
  v_paid_on date;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'invalid_amount' USING ERRCODE = 'P0001';
  END IF;
  IF p_method IS NULL OR p_method NOT IN ('check', 'cash', 'other') THEN
    RAISE EXCEPTION 'invalid_method' USING ERRCODE = 'P0001';
  END IF;

  -- Lock the entry first: two concurrent records (or a record and a retry) serialize
  -- here, so the cap and the retry check below read settled state.
  SELECT * INTO v_entry FROM public.entries WHERE id = p_entry_id FOR UPDATE;
  IF NOT FOUND OR v_entry.show_id IS NULL THEN
    RAISE EXCEPTION 'entry_not_found' USING ERRCODE = 'P0001';
  END IF;

  -- SECURITY DEFINER drops RLS, so the predicate is restated here. Checked before the
  -- retry lookup so a stranger holding a key learns nothing about the row.
  IF NOT private.can_settle_club_refund(v_entry.show_id) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  v_today := (now() AT TIME ZONE private.show_time_zone(v_entry.show_id))::date;
  v_paid_on := COALESCE(p_paid_on, v_today);

  -- Retry: the same key for this entry returns the row already written; another
  -- entry's key, or a reversal's key, is a conflict. The same key with other details is
  -- refused, so a correction made before the retry is never dropped in silence.
  IF p_client_refund_id IS NOT NULL THEN
    SELECT * INTO v_row FROM public.club_settled_refunds
     WHERE client_refund_id = p_client_refund_id;
    IF FOUND THEN
      IF v_row.entry_id <> p_entry_id OR v_row.reverses_id IS NOT NULL THEN
        RAISE EXCEPTION 'retry_key_conflict' USING ERRCODE = 'P0001';
      END IF;
      IF v_row.amount <> p_amount
         OR v_row.method <> p_method
         OR v_row.paid_on <> COALESCE(p_paid_on, v_row.paid_on)
         OR v_row.reference IS DISTINCT FROM NULLIF(btrim(p_reference), '')
         OR v_row.note IS DISTINCT FROM NULLIF(btrim(p_note), '') THEN
        RAISE EXCEPTION 'retry_details_changed' USING ERRCODE = 'P0001';
      END IF;
      RETURN to_jsonb(v_row) || jsonb_build_object('club_refunded_amount', v_entry.club_refunded_amount);
    END IF;
  END IF;

  -- Money not yet paid is not a refund.
  IF v_paid_on > v_today THEN
    RAISE EXCEPTION 'paid_on_in_future' USING ERRCODE = 'P0001';
  END IF;

  IF v_entry.payment_method IS DISTINCT FROM 'online' OR v_entry.stripe_payment_intent_id IS NULL THEN
    RAISE EXCEPTION 'not_card_paid' USING ERRCODE = 'P0001';
  END IF;

  -- Only a completed payout means the club holds the money. Absent, pending,
  -- processing and failed are all refused.
  IF NOT EXISTS (
    SELECT 1 FROM public.show_payouts sp
     WHERE sp.show_id = v_entry.show_id AND sp.status = 'completed'
  ) THEN
    RAISE EXCEPTION 'payout_not_completed' USING ERRCODE = 'P0001';
  END IF;

  -- Owner decision 2026-12-11 (Option A): a refund made OUTSIDE the app (the Stripe dashboard)
  -- is recorded on the order but never stamped on an entry, and one intent can pay for a whole
  -- cart, so it cannot be attributed. Any such refund refuses the whole checkout: no totals are
  -- compared, because $15 outside the app and $15 stamped by the app look the same as one refund.
  -- Every app refund says so: an approved queued refund books kind 'make_whole', and both club
  -- refund functions book 'post_hoc' with club_funded (MYK9-997). What is left is 'post_hoc'
  -- without club_funded. A failed or canceled row returned no money.
  IF EXISTS (
    SELECT 1
      FROM public.stripe_order_refunds r
     WHERE r.stripe_payment_intent_id = v_entry.stripe_payment_intent_id
       AND r.kind = 'post_hoc'
       AND r.state = 'succeeded'
       AND r.club_funded IS NOT TRUE
  ) THEN
    RAISE EXCEPTION 'refunded_outside_app' USING ERRCODE = 'P0001';
  END IF;

  -- An app refund that reached Stripe but never reached its entry (the stamp failed) leaves the
  -- cap below too high, so refuse until the entry is repaired.
  IF (
    SELECT COALESCE(sum(r.amount_cents), 0)
      FROM public.stripe_order_refunds r
     WHERE r.stripe_payment_intent_id = v_entry.stripe_payment_intent_id
       AND r.kind = 'post_hoc'
       AND r.state = 'succeeded'
       AND r.club_funded
  ) > (
    SELECT COALESCE(sum(round(COALESCE(e.refund_amount, 0) * 100)), 0)
      FROM public.entries e
     WHERE e.stripe_payment_intent_id = v_entry.stripe_payment_intent_id
  ) THEN
    RAISE EXCEPTION 'card_refund_unreconciled' USING ERRCODE = 'P0001';
  END IF;

  -- Stripe refunds made through the app are already in refund_amount.
  v_balance := (COALESCE(v_entry.entry_fee, 0) - COALESCE(v_entry.discount_amount, 0))
               - COALESCE(v_entry.refund_amount, 0)
               - v_entry.club_refunded_amount;
  IF p_amount > v_balance THEN
    RAISE EXCEPTION 'amount_exceeds_balance' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.club_settled_refunds (
    show_id, entry_id, amount, paid_on, method, reference, note, recorded_by, client_refund_id
  )
  VALUES (
    v_entry.show_id, v_entry.id, p_amount, v_paid_on, p_method,
    NULLIF(btrim(p_reference), ''), NULLIF(btrim(p_note), ''),
    public.get_my_person_id(), p_client_refund_id
  )
  RETURNING * INTO v_row;

  -- The ledger row above is already in, so the new total equals the ledger sum that
  -- restrict_entry_club_refunded_amount() requires.
  UPDATE public.entries
     SET club_refunded_amount = club_refunded_amount + p_amount
   WHERE id = v_entry.id
  RETURNING club_refunded_amount INTO v_total;

  RETURN to_jsonb(v_row) || jsonb_build_object('club_refunded_amount', v_total);
END;
$$;

COMMENT ON FUNCTION public.record_club_settled_refund(uuid, numeric, date, text, text, text, uuid) IS
  'MYK9-2303: records money the club paid an exhibitor directly after the show payout completed. Caller must be the show''s secretary, its club admin or a site admin. The entry must be card-paid, the show''s payout completed, no refund made outside the app on its checkout (refunded_outside_app), no app refund left unstamped (card_refund_unreconciled), the paid date not after today on the show''s calendar, and the amount within (entry_fee - discount_amount) - refund_amount - club_refunded_amount. Retry-safe on p_client_refund_id: the same details return the saved row, other details are refused (retry_details_changed). Returns the ledger row plus the entry''s new club_refunded_amount. Refusals are P0001 with a stable code as the message.';

REVOKE ALL ON FUNCTION public.record_club_settled_refund(uuid, numeric, date, text, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_club_settled_refund(uuid, numeric, date, text, text, text, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- reverse_club_settled_refund
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.reverse_club_settled_refund(
  p_refund_id uuid,
  p_note text,
  p_client_refund_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_orig  public.club_settled_refunds%ROWTYPE;
  v_entry public.entries%ROWTYPE;
  v_row   public.club_settled_refunds%ROWTYPE;
  v_total numeric;
BEGIN
  SELECT * INTO v_orig FROM public.club_settled_refunds WHERE id = p_refund_id;
  -- A missing row and a reversal row look the same: neither can be reversed.
  IF NOT FOUND OR v_orig.reverses_id IS NOT NULL THEN
    RAISE EXCEPTION 'not_reversible' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_entry FROM public.entries WHERE id = v_orig.entry_id FOR UPDATE;
  IF NOT FOUND OR v_entry.show_id IS NULL THEN
    RAISE EXCEPTION 'entry_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF NOT private.can_settle_club_refund(v_entry.show_id) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  IF p_client_refund_id IS NOT NULL THEN
    SELECT * INTO v_row FROM public.club_settled_refunds
     WHERE client_refund_id = p_client_refund_id;
    IF FOUND THEN
      IF v_row.reverses_id IS DISTINCT FROM p_refund_id THEN
        RAISE EXCEPTION 'retry_key_conflict' USING ERRCODE = 'P0001';
      END IF;
      RETURN to_jsonb(v_row) || jsonb_build_object('club_refunded_amount', v_entry.club_refunded_amount);
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM public.club_settled_refunds WHERE reverses_id = p_refund_id) THEN
    RAISE EXCEPTION 'already_reversed' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.show_payouts sp
     WHERE sp.show_id = v_entry.show_id AND sp.status = 'completed'
  ) THEN
    RAISE EXCEPTION 'payout_not_completed' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.club_settled_refunds (
    show_id, entry_id, amount, reverses_id, note, recorded_by, client_refund_id
  )
  VALUES (
    v_orig.show_id, v_orig.entry_id, -v_orig.amount, v_orig.id,
    NULLIF(btrim(p_note), ''), public.get_my_person_id(), p_client_refund_id
  )
  RETURNING * INTO v_row;

  UPDATE public.entries
     SET club_refunded_amount = club_refunded_amount + v_row.amount
   WHERE id = v_entry.id
  RETURNING club_refunded_amount INTO v_total;

  RETURN to_jsonb(v_row) || jsonb_build_object('club_refunded_amount', v_total);
END;
$$;

COMMENT ON FUNCTION public.reverse_club_settled_refund(uuid, text, uuid) IS
  'MYK9-2303: fixes a mistaken club settled refund by inserting a negative row that reverses it (never an edit) and lowering entries.club_refunded_amount, which restores the entry''s available balance. The original must be a payment not already reversed. Same caller rules and retry key as record_club_settled_refund().';

REVOKE ALL ON FUNCTION public.reverse_club_settled_refund(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reverse_club_settled_refund(uuid, text, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- The two entry read views carry club_refunded_amount, so the replicated cache (and the
-- close-out and refund-to-decide readers that use it) sees the figure. Copied from
-- 20261231031700_myk9_3828_dog_alert_behavior.sql (the latest definition of both) with the
-- column appended LAST; CREATE OR REPLACE keeps their grants.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.view_authenticated_entry_results
  WITH (security_invoker = false)
AS
WITH caller_context AS MATERIALIZED (
  -- MYK9-1757: explicit columns (the view lint bans SELECT * in a new view migration); these are
  -- the 13 columns the function returns (20260830240000, its latest definition).
  SELECT
    c.auth_user_id,
    c.person_id,
    c.is_site_admin,
    c.has_manager_role,
    c.managed_club_ids,
    c.managed_show_ids,
    c.assigned_class_ids,
    c.steward_show_ids,
    c.steward_club_ids,
    c.claim_kind,
    c.claim_show_id,
    c.claim_role,
    c.claim_generation_current
  FROM private.entry_results_caller_context() AS c
),
-- MYK9-1369: the shows where the caller has a live, non-withdrawn entry as
-- handler, dog owner or dog co-owner. Depends on caller_context only, and
-- MATERIALIZED guarantees one evaluation per query. Three UNION ALL arms, one
-- per role, so each is an index lookup on the caller's own rows
-- (entries_active_handler_id_idx; dogs_owner_id_idx / dogs_co_owner_id_idx ->
-- entries_active_dog_id_idx) rather than an OR across the join, which would
-- scan every live entry on the platform. The union is the same set the old
-- `handler OR own_dog.owner OR own_dog.co_owner` over entries LEFT JOIN dogs
-- admitted: an entry with no dog row can match only through its handler arm.
exhibitor_shows AS MATERIALIZED (
  SELECT COALESCE(
    (
      SELECT array_agg(DISTINCT own.show_id)
      FROM (
        SELECT own_e.show_id
        FROM public.entries own_e
        WHERE own_e.handler_id = ctx0.person_id
          AND own_e.deleted_at IS NULL
          AND own_e.entry_status NOT IN ('withdrawn', 'scratched')
        UNION ALL
        SELECT own_e.show_id
        FROM public.dogs own_dog
        JOIN public.entries own_e ON own_e.dog_id = own_dog.id
        WHERE own_dog.owner_id = ctx0.person_id
          AND own_e.deleted_at IS NULL
          AND own_e.entry_status NOT IN ('withdrawn', 'scratched')
        UNION ALL
        SELECT own_e.show_id
        FROM public.dogs own_dog
        JOIN public.entries own_e ON own_e.dog_id = own_dog.id
        WHERE own_dog.co_owner_id = ctx0.person_id
          AND own_e.deleted_at IS NULL
          AND own_e.entry_status NOT IN ('withdrawn', 'scratched')
      ) own
    ),
    ARRAY[]::uuid[]
  ) AS show_ids
  FROM caller_context ctx0
)
SELECT
  e.id,
  e.dog_id,
  e.class_id,
  e.show_id,
  e.trial_id,
  e.handler_id,
  e.entry_status,
  CASE WHEN access.can_view_admin THEN e.payment_status END AS payment_status,
  e.handler,
  (CASE WHEN access.can_view_admin THEN e.entry_fee END)::numeric(10,2) AS entry_fee,
  e.submitted_at,
  CASE WHEN access.can_view_admin THEN e.special_requests END AS special_requests,
  e.armband,
  e.run_order,
  e.jump_height,
  e.preferred_judge,
  e.move_up_requested,
  e.is_scored,
  e.is_in_ring,
  CASE WHEN access.can_view_scores OR vis.qualification_visible THEN e.result_status END AS result_status,
  -- MYK9-3440: the four run stamps follow the class time release, like search_time_seconds.
  -- Show staff (scores, steward, ringside passcode session) keep them: the run order needs them.
  CASE WHEN access.can_view_scores OR access.is_show_steward OR access.is_ringside_claim OR vis.time_visible
    THEN e.ring_entry_time END AS ring_entry_time,
  CASE WHEN access.can_view_scores OR access.is_show_steward OR access.is_ringside_claim OR vis.time_visible
    THEN e.ring_exit_time END AS ring_exit_time,
  CASE WHEN access.can_view_scores OR access.is_show_steward OR access.is_ringside_claim OR vis.time_visible
    THEN e.scoring_started_at END AS scoring_started_at,
  CASE WHEN access.can_view_scores OR access.is_show_steward OR access.is_ringside_claim OR vis.time_visible
    THEN e.scoring_completed_at END AS scoring_completed_at,
  CASE WHEN access.can_view_scores OR vis.time_visible THEN e.search_time_seconds END AS search_time_seconds,
  CASE WHEN access.can_view_scores THEN e.area1_time_seconds END AS area1_time_seconds,
  CASE WHEN access.can_view_scores THEN e.area2_time_seconds END AS area2_time_seconds,
  CASE WHEN access.can_view_scores THEN e.area3_time_seconds END AS area3_time_seconds,
  CASE WHEN access.can_view_scores THEN e.area4_time_seconds END AS area4_time_seconds,
  CASE WHEN access.can_view_scores THEN e.total_correct_finds END AS total_correct_finds,
  CASE WHEN access.can_view_scores THEN e.total_incorrect_finds END AS total_incorrect_finds,
  CASE WHEN access.can_view_scores OR vis.faults_visible THEN e.total_faults END AS total_faults,
  CASE WHEN access.can_view_scores THEN e.no_finish_count END AS no_finish_count,
  CASE WHEN access.can_view_scores THEN e.area1_correct END AS area1_correct,
  CASE WHEN access.can_view_scores THEN e.area1_incorrect END AS area1_incorrect,
  CASE WHEN access.can_view_scores THEN e.area1_faults END AS area1_faults,
  CASE WHEN access.can_view_scores THEN e.area2_correct END AS area2_correct,
  CASE WHEN access.can_view_scores THEN e.area2_incorrect END AS area2_incorrect,
  CASE WHEN access.can_view_scores THEN e.area2_faults END AS area2_faults,
  CASE WHEN access.can_view_scores THEN e.area3_correct END AS area3_correct,
  CASE WHEN access.can_view_scores THEN e.area3_incorrect END AS area3_incorrect,
  CASE WHEN access.can_view_scores THEN e.area3_faults END AS area3_faults,
  CASE WHEN access.can_view_scores OR vis.time_visible THEN e.total_score END AS total_score,
  CASE WHEN access.can_view_scores THEN e.points_earned END AS points_earned,
  CASE WHEN access.can_view_scores THEN e.points_possible END AS points_possible,
  CASE WHEN access.can_view_scores THEN e.bonus_points END AS bonus_points,
  CASE WHEN access.can_view_scores THEN e.penalty_points END AS penalty_points,
  CASE WHEN access.can_view_scores THEN e.time_over_limit END AS time_over_limit,
  CASE WHEN access.can_view_scores THEN e.time_limit_exceeded_seconds END AS time_limit_exceeded_seconds,
  CASE WHEN access.can_view_scores OR vis.placement_visible THEN e.final_placement END AS final_placement,
  CASE WHEN access.can_view_scores THEN e.judge_notes END AS judge_notes,
  CASE WHEN access.can_view_scores THEN e.judge_signature END AS judge_signature,
  CASE WHEN access.can_view_scores THEN e.judge_signature_timestamp END AS judge_signature_timestamp,
  CASE WHEN access.can_view_scores THEN e.disqualification_reason END AS disqualification_reason,
  CASE WHEN access.can_view_scores THEN e.has_video_review END AS has_video_review,
  CASE WHEN access.can_view_scores THEN e.video_review_notes END AS video_review_notes,
  e.license_key,
  e.local_id,
  e.sync_version,
  e.last_synced_at,
  e.created_at,
  GREATEST(
    e.updated_at,
    -- MYK9-3333: the class inputs the view reads (name, level, element, results_released_at, trial_id),
    -- not classes.updated_at, which every score's progress rollup moves.
    COALESCE(c.results_inputs_updated_at, c.updated_at),
    sh.updated_at,
    show_vis.updated_at,
    trial_vis.updated_at,
    class_vis.updated_at,
    -- MYK9-969: every input to the privacy mask moves the row (see the
    -- header's input table): tied people's profiles and people rows, the
    -- dog's ownership, and the one-time epoch of this migration.
    consent.profiles_updated_at,
    d.updated_at,
    (SELECT max(epoch.updated_at) FROM private.results_privacy_epoch epoch),
    -- MYK9-1476: the caller's own role set is an input to the mask too
    -- (can_view_scores, steward, club-manager arms read user_roles). A grant,
    -- revoke, deactivation, hard delete or expiry moves every row THIS caller
    -- reads and no other caller's; see private.entry_results_caller_access_epoch().
    (SELECT private.entry_results_caller_access_epoch()),
    -- MYK9-1162: changing the trial's registry flips awaiting_registration_number
    -- for every entry in it, so the trial moves the row for the replication
    -- cursor (updated_at, id). Registration changes do not appear here: a
    -- DELETE cannot be seen by a max(updated_at), so
    -- trg_dog_registrations_touch_entries bumps the dog's entries instead.
    held_trial.updated_at
  ) AS updated_at,
  e.deleted_at,
  CASE WHEN access.can_view_admin THEN e.deleted_by END AS deleted_by,
  e.check_in_status,
  CASE WHEN access.can_view_admin THEN e.payment_method END AS payment_method,
  e.entry_source,
  e.is_day_of_show,
  e.registration_id,
  CASE WHEN access.can_view_admin THEN e.withdrawal_reason END AS withdrawal_reason,
  (CASE WHEN access.can_view_admin THEN e.refund_amount END)::numeric(10,2) AS refund_amount,
  CASE WHEN access.can_view_admin THEN e.refund_notes END AS refund_notes,
  CASE WHEN access.can_view_admin THEN e.refunded_at END AS refunded_at,
  CASE WHEN access.can_view_admin THEN e.stripe_payment_intent_id END AS stripe_payment_intent_id,
  CASE WHEN access.can_view_admin THEN e.comped END AS comped,
  CASE WHEN access.can_view_admin THEN e.comped_reason END AS comped_reason,
  (CASE WHEN access.can_view_admin THEN e.discount_amount END)::numeric(10,2) AS discount_amount,
  CASE WHEN access.can_view_admin THEN e.confirmation_email_sent_at END AS confirmation_email_sent_at,
  CASE WHEN access.can_view_admin THEN e.confirmation_email_message_id END AS confirmation_email_message_id,
  CASE WHEN access.can_view_admin THEN e.confirmation_email_status END AS confirmation_email_status,
  e.version,
  CASE
    WHEN (access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'qualified'  THEN 'Q'
    WHEN (access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'nq'         THEN 'NQ'
    WHEN (access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'absent'     THEN 'ABS'
    WHEN (access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'excused'    THEN 'EX'
    WHEN (access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'disqualified' THEN 'DQ'
    WHEN (access.can_view_scores OR vis.qualification_visible) AND e.is_scored = true AND e.result_status = 'withdrawn'  THEN 'WD'
    ELSE NULL
  END AS result_text,
  d.name AS dog_name,
  d.call_name AS dog_call_name,
  d.breed AS dog_breed,
  d.image_url AS dog_image_url,
  c.name AS class_name,
  c.level AS class_level,
  c.element AS class_element,
  c.results_released_at AS class_results_released_at,
  sh.name AS show_name,
  sh.start_date AS show_start_date,
  sh.organization AS show_organization,
  access.is_own_entry AS is_own_entry,
  -- Secretary payment bookkeeping. Masked by `can_view_admin` exactly like the
  -- other payment columns above; appended at the END of the select list because
  -- CREATE OR REPLACE VIEW may only add columns there.
  CASE WHEN access.can_view_admin THEN e.payment_reference END AS payment_reference,
  CASE WHEN access.can_view_admin THEN e.payment_received_on END AS payment_received_on,
  CASE WHEN access.can_view_admin THEN e.payment_notes END AS payment_notes,
  -- MYK9-632: the ENUMERATED withdrawal reason, beside the free-text
  -- `withdrawal_reason` above and masked by the same `can_view_admin` (a show
  -- manager, or the entry's own exhibitor). Appended at the END of the select
  -- list because CREATE OR REPLACE VIEW may only add columns there.
  CASE WHEN access.can_view_admin THEN e.withdrawal_reason_code END AS withdrawal_reason_code,
  -- MYK9-639: the supersession link. Structural, not financial, so it is NOT
  -- masked by can_view_admin -- it is the same kind of fact as e.class_id, and
  -- anyone this view already admits to the row may know which entry this one
  -- replaced. Appended at the END of the select list because CREATE OR REPLACE
  -- VIEW may only add columns there.
  e.moved_from_entry_id,
  -- MYK9-659: the ORDER's human reference. `enrollments.confirmation_number`
  -- is NOT NULL and defaulted from generate_confirmation_number(), and
  -- submit_show_entries always writes entries.registration_id, so every
  -- order the app creates has one. It reached the client only through the
  -- PostgREST `registration:registration_id(...)` embed, which the offline
  -- replica path cannot make -- so the same order printed `Confirmation #:
  -- MK9-000146` online and a raw enrollment UUID offline.
  --
  -- NOT the sibling of `payment_reference` above. That is an `entries` column,
  -- also reachable under `entries` RLS; this is a CROSS-TABLE column from
  -- `public.enrollments`, reached by an owner-run LEFT JOIN that evaluates no
  -- `enrollments` policy, so `access.can_view_admin` is its ONLY guard -- and
  -- a different predicate from `enrollments_select`, which matches the
  -- enrollment's own handler_id. Deliberate: the order reference belongs to
  -- whoever the ENTRY belongs to, so the entry's handler or the dog's owner
  -- sees the reference of the order their entry is on, even when another
  -- person placed it. Both client read paths apply that one rule.
  --
  -- Appended at the END of the select list because CREATE OR REPLACE VIEW may
  -- only add columns there.
  CASE WHEN access.can_view_admin THEN en.confirmation_number END AS registration_confirmation_number,
  -- MYK9-969: TRUE when this row's results are private and the caller is
  -- neither show staff nor a person tied to the entry, so every result column
  -- above arrived NULL for that reason (not because results are unreleased).
  -- Appended at the END: CREATE OR REPLACE VIEW may only add columns there.
  privacy.masked AS results_private,
  -- MYK9-1162: TRUE when this live entry's dog has no registration number for
  -- the trial's registry (a held entry). Computed here, server-side, so a ringside
  -- device that cannot read dog_registrations (RLS, passcode sessions) still knows.
  -- Not masked: it names no registration data.
  -- MYK9-3260: public.entry_awaiting_registration_number(), written inline. The function
  -- is a SQL SECURITY DEFINER with a SET clause, so it is never inlined and ran as a fresh
  -- call per row (about 0.1 ms each: 68 of 89 ms for a 517-entry show), and
  -- normalize_registry_organization() inside it ran per registration row the same way. Same
  -- predicate, same owner-run reads (this view is owner-run, like the function);
  -- supabase/tests/myk9_3260_entry_results_inline_parity_test.sql holds it equal to the
  -- function and to normalize_registry_organization().
  (
    e.dog_id IS NOT NULL
    AND e.deleted_at IS NULL
    AND coalesce(e.entry_status, '') NOT IN ('withdrawn', 'scratched', 'absent', 'moved', 'not_accepted')
    -- MYK9-3336: the class and trial are the ones joined below (`c`, `held_trial`); a
    -- second classes/trials lookup ran per row.
    AND c.id IS NOT NULL
    AND held_trial.id IS NOT NULL
    -- MYK9-3684: an ASCA trial never holds an entry for its number.
    AND btrim(coalesce(held_trial.registry_id, '')) <> 'ASCA'
    AND NOT (
      lower(coalesce(held_trial.trial_type, '')) LIKE '%conformation%'
      AND lower(concat_ws(' ', c.name, c.element, c.level)) LIKE '%puppy%'
    )
    AND NOT EXISTS (
           SELECT 1
             FROM public.dog_registrations held_r
            WHERE held_r.dog_id = e.dog_id
              AND btrim(coalesce(held_r.registration_number, '')) <> ''
              AND (CASE pg_catalog.upper(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(held_r.organization, ''), '\(.*$', '')))
                    WHEN '' THEN NULL
                    WHEN 'AMERICAN KENNEL CLUB' THEN 'AKC'
                    WHEN 'UNITED KENNEL CLUB' THEN 'UKC'
                    WHEN 'AUSTRALIAN SHEPHERD CLUB OF AMERICA' THEN 'ASCA'
                    WHEN 'CANADIAN KENNEL CLUB' THEN 'CKC'
                    WHEN 'FEDERATION CYNOLOGIQUE INTERNATIONALE' THEN 'FCI'
                    ELSE pg_catalog.upper(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(held_r.organization, ''), '\(.*$', '')))
                  END)
                  = (CASE pg_catalog.upper(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(coalesce(nullif(btrim(held_trial.registry_id), ''), 'AKC'), ''), '\(.*$', '')))
                      WHEN '' THEN NULL
                      WHEN 'AMERICAN KENNEL CLUB' THEN 'AKC'
                      WHEN 'UNITED KENNEL CLUB' THEN 'UKC'
                      WHEN 'AUSTRALIAN SHEPHERD CLUB OF AMERICA' THEN 'ASCA'
                      WHEN 'CANADIAN KENNEL CLUB' THEN 'CKC'
                      WHEN 'FEDERATION CYNOLOGIQUE INTERNATIONALE' THEN 'FCI'
                      ELSE pg_catalog.upper(pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(coalesce(nullif(btrim(held_trial.registry_id), ''), 'AKC'), ''), '\(.*$', '')))
                    END)
    )
  ) AS awaiting_registration_number,
  -- MYK9-1473: the tie marker and the secretary's recorded order, masked
  -- EXACTLY like final_placement (the ranking they explain): visible to the
  -- people who can see scores, and to everyone else only when the placement is
  -- visible to them. Appended at the END because CREATE OR REPLACE VIEW may
  -- only add columns there.
  CASE WHEN access.can_view_scores OR vis.placement_visible THEN e.placement_tie END AS placement_tie,
  CASE WHEN access.can_view_scores OR vis.placement_visible THEN e.placement_tiebreak END AS placement_tiebreak,
  -- MYK9-1637: masked like payment_status and refund_amount. Appended at the END
  -- because CREATE OR REPLACE VIEW may only add columns there.
  CASE WHEN access.can_view_admin THEN e.card_paid END AS card_paid,
  -- MYK9-1757: WHO flagged a pull ('exhibitor' | 'staff'), stamped by the server and NOT masked
  -- (like check_in_status it names no money or result). Appended at the END because CREATE OR
  -- REPLACE VIEW may only add columns there.
  e.check_in_pulled_by,
  -- MYK9-2068: Nationals' Area 5 time and UKC's element time, gated exactly like
  -- area4_time_seconds above. Appended at the END because CREATE OR REPLACE VIEW
  -- may only add columns there.
  CASE WHEN access.can_view_scores THEN e.area5_time_seconds END AS area5_time_seconds,
  CASE WHEN access.can_view_scores THEN e.element_time_seconds END AS element_time_seconds,
  -- MYK9-2786 (owner decision, 2026-12-05): TRUE once the dog is done in this class:
  -- scored, or a recorded absent / excused / disqualified result: exactly the run order's
  -- ACCOUNTED_RESULT_STATUSES (supabase/functions/_shared/runOrder.ts), so the flag and a visible
  -- result always agree. A recorded Withdrawn result counts too (MYK9-2770). NOT masked:
  -- it says only "done", the same fact the unmasked is_scored already gives for a scored
  -- dog, and never which outcome (result_status and result_text stay masked above). The
  -- exhibitor's screens read it to take a finished dog out of line before results are
  -- released. Appended at the END because CREATE OR REPLACE VIEW may only add columns there.
  -- MYK9-3260: private.entry_is_accounted(), written inline (its SET clause kept it from
  -- inlining, so it ran as a call per row). Held equal to the function by the parity test.
  (
    coalesce(e.is_scored, false)
    OR lower(btrim(coalesce(e.result_status, ''))) IN ('absent', 'excused', 'disqualified', 'withdrawn')
  ) AS is_finished,
  -- MYK9-3567: masked like withdrawal_reason_code. Appended at the END because CREATE OR
  -- REPLACE VIEW may only add columns there.
  CASE WHEN access.can_view_admin THEN e.left_before_acceptance END AS left_before_acceptance,
  -- MYK9-3828: the dog's alert, for the judge. Show staff, ringside judges and stewards, and the
  -- entry's own people; never the public. d.updated_at is already in updated_at above, so a change
  -- reaches devices that have synced. Appended at the END: CREATE OR REPLACE VIEW may only add columns there.
  CASE WHEN access.can_view_scores OR access.is_show_steward OR access.is_ringside_claim
         OR access.is_own_entry
       THEN d.alert_behavior END AS dog_alert_behavior,
  -- MYK9-2303: masked like refund_amount. Appended at the END because CREATE OR REPLACE VIEW
  -- may only add columns there.
  (CASE WHEN access.can_view_admin THEN e.club_refunded_amount END)::numeric(10,2) AS club_refunded_amount
FROM public.entries e
LEFT JOIN public.enrollments en ON en.id = e.registration_id
LEFT JOIN public.dogs d ON d.id = e.dog_id
LEFT JOIN public.classes c ON c.id = e.class_id
LEFT JOIN public.trials held_trial ON held_trial.id = c.trial_id
LEFT JOIN public.shows sh ON sh.id = e.show_id
LEFT JOIN public.show_visibility_settings show_vis ON show_vis.show_id = e.show_id
LEFT JOIN public.trial_visibility_overrides trial_vis ON trial_vis.trial_id = c.trial_id
LEFT JOIN public.class_visibility_overrides class_vis ON class_vis.class_id = e.class_id
CROSS JOIN caller_context ctx
CROSS JOIN exhibitor_shows
LEFT JOIN private.class_result_visibility cvr ON cvr.class_id = e.class_id
-- MYK9-126: `vis` keeps its four column names, so every downstream reference
-- above is byte-identical to 20260902130000. The COALESCE reproduces the
-- function's fail-closed RETURN for an unknown or trial-less class, which a
-- LEFT JOIN would otherwise surface as NULL.
CROSS JOIN LATERAL (
  SELECT
    COALESCE(cvr.placement_visible, false)     AS placement_visible,
    COALESCE(cvr.qualification_visible, false) AS qualification_visible,
    COALESCE(cvr.time_visible, false)          AS time_visible,
    COALESCE(cvr.faults_visible, false)        AS faults_visible
) AS cascade_vis
CROSS JOIN LATERAL (
  SELECT
    (
      sh.id IS NOT NULL
      AND (
        -- MYK9-329: a club-less show is site-admin only. The former arm that
        -- admitted any holder of a manager role when the show had no club handed every
        -- club admin and secretary on the platform can_manage (and therefore
        -- can_view_admin: payment_status, entry_fee, judge_notes, ...) on any
        -- show with no club. MYK9-258 (20260828230000) removed that semantics
        -- from can_manage_show / manageable_show_ids / get_entries_for_export;
        -- this view was re-emitted with the old arm and left behind. Parity
        -- with can_manage_show() is restored here.
        ctx.is_site_admin
        OR sh.club_id = ANY(ctx.managed_club_ids)
        OR e.show_id = ANY(ctx.managed_show_ids)
      )
    ) AS can_manage,
    e.class_id = ANY(ctx.assigned_class_ids) AS is_assigned_judge,
    (
      e.show_id = ANY(ctx.steward_show_ids)
      OR sh.club_id = ANY(ctx.steward_club_ids)
    ) AS is_show_steward,
    -- MYK9-3336: `d` is the entry's dog, joined below. COALESCE keeps the old EXISTS
    -- value (false, never NULL) on the owner arm.
    (
      ctx.person_id = e.handler_id
      OR COALESCE(d.owner_id = ctx.person_id, false)
    ) AS is_own_entry,
    COALESCE(e.show_id = ANY(exhibitor_shows.show_ids), false) AS is_show_exhibitor,
    (
      ctx.claim_kind = 'ringside_passcode'
      AND ctx.claim_show_id = e.show_id::text
      AND ctx.claim_generation_current
    ) AS claim_show_match,
    ctx.claim_role
) AS flags
CROSS JOIN LATERAL (
  SELECT
    flags.can_manage,
    flags.is_assigned_judge,
    flags.is_show_steward,
    flags.is_own_entry,
    flags.is_show_exhibitor,
    (flags.claim_show_match AND flags.claim_role IN ('judge', 'steward', 'admin')) AS is_ringside_claim,
    (
      flags.can_manage
      OR flags.is_assigned_judge
      OR (flags.claim_show_match AND flags.claim_role IN ('judge', 'admin'))
    ) AS can_view_scores,
    (flags.can_manage OR flags.is_own_entry) AS can_view_admin
) AS access
-- MYK9-969: results privacy. An entry's results are PUBLIC only when the show
-- is not private AND every person tied to the entry (the dog's owner and
-- co-owner, the entry's handler) has opted in on their own account. Most
-- private wins; an entry with no tied person, or a tied person with no
-- account, stays private (nobody opted in).
--
-- The opt-in is read through the person's OWN account: people.auth_user_id ->
-- exhibitor_profiles.auth_user_id (unique on both sides). It is never read via
-- exhibitor_profiles.person_id, which the row's own user may rewrite under the
-- self-only UPDATE policy -- keying on it would let anyone opt a stranger in.
CROSS JOIN LATERAL (
  SELECT
    bool_and(COALESCE(tep.results_public, false)) AS all_opted_in,
    -- people.updated_at too: relinking an account changes WHICH profile
    -- counts, and a deleted profile touches its person (trigger above).
    max(GREATEST(tep.updated_at, tp.updated_at)) AS profiles_updated_at
  FROM unnest(ARRAY[d.owner_id, d.co_owner_id, e.handler_id]) AS tied(person_id)
  LEFT JOIN public.people tp ON tp.id = tied.person_id
  LEFT JOIN public.exhibitor_profiles tep ON tep.auth_user_id = tp.auth_user_id
  WHERE tied.person_id IS NOT NULL
) AS consent
CROSS JOIN LATERAL (
  SELECT
    (
      (COALESCE(show_vis.results_private, false) OR consent.all_opted_in IS NOT TRUE)
      -- COALESCE: the claim arms are NULL (not false) for a caller with no
      -- ringside claim, and a NULL here would leave results_private NULL.
      AND NOT COALESCE(
        -- Show staff see every result: manager, the class's judge, a steward,
        -- and a current ringside judge/steward/admin passcode session.
        access.can_view_scores
        OR access.is_show_steward
        OR access.is_ringside_claim
        -- The people tied to the entry see their own results.
        OR access.is_own_entry
        OR (ctx.person_id IS NOT NULL AND ctx.person_id = d.co_owner_id),
        false
      )
    ) AS masked
) AS privacy
-- The cascade-visible flags, with privacy applied on top. Every result column
-- above reads `vis`, so masking here leaves their expressions byte-identical.
-- can_view_scores already short-circuits those columns for staff.
CROSS JOIN LATERAL (
  SELECT
    cascade_vis.placement_visible     AND NOT privacy.masked AS placement_visible,
    cascade_vis.qualification_visible AND NOT privacy.masked AS qualification_visible,
    cascade_vis.time_visible          AND NOT privacy.masked AS time_visible,
    cascade_vis.faults_visible        AND NOT privacy.masked AS faults_visible
) AS vis
WHERE (e.deleted_at IS NULL OR access.is_own_entry)
  AND (
    access.can_manage
    OR access.is_assigned_judge
    OR access.is_show_steward
    OR access.is_own_entry
    OR access.is_show_exhibitor
    OR access.is_ringside_claim
  );

COMMENT ON VIEW public.view_authenticated_entry_results IS
  'Authenticated entry results. Scored columns stay gated by can_view_scores and '
  'payment columns by can_view_admin, which now also masks the enumerated '
  'withdrawal_reason_code beside the free-text withdrawal_reason (MYK9-632). A '
  'club-less show is manageable by site admins only (MYK9-258 / MYK9-329). Class '
  'result visibility resolves once per class via private.class_result_visibility '
  '(MYK9-126). moved_from_entry_id (MYK9-639) is unmasked: it is structural provenance, like class_id. registration_confirmation_number (MYK9-659) is appended after it and is NOT a sibling of payment_reference: it is a cross-table column from public.enrollments, reached by an owner-run LEFT JOIN that evaluates no enrollments policy, so can_view_admin is its ONLY guard -- a different predicate from enrollments_select, which matches the enrollment''s own handler_id. That is deliberate: the order reference belongs to whoever the ENTRY belongs to, so the entry''s handler or the dog''s owner sees the reference of the order their entry is on, even when another person placed it, and both client read paths apply that one rule. MYK9-969 results privacy: an entry''s results are public only when the show is not private (show_visibility_settings.results_private) and every tied person (dog owner, co-owner, handler) has exhibitor_profiles.results_public; otherwise every result column is NULL for a caller who is neither show staff nor a tied person, and results_private says so. Staff paths (can_view_scores, stewards, ringside staff claims) are unaffected. The view remains security_invoker = false. awaiting_registration_number (MYK9-1162) is appended last: TRUE for a live entry whose dog has no registration number for the trial''s registry, by the predicate of public.entry_awaiting_registration_number() written inline (MYK9-3260: the function call per row was most of the view''s cost), and unmasked because it carries no registration data. is_show_exhibitor (MYK9-1369) is computed once per query from a materialized set of the caller''s exhibitor show ids, not once per entry; the access rule is unchanged. placement_tie and placement_tiebreak (MYK9-1473) are appended after it and masked exactly like final_placement (can_view_scores OR placement_visible), so the replica holds the coin-flip state wherever it holds the placement. The caller''s own role set (MYK9-1476) is an input to updated_at via private.entry_results_caller_access_epoch(), so a grant, revoke, deactivation, hard delete or expiry moves every row this caller reads. card_paid (MYK9-1637) is appended after it and masked by can_view_admin like the other payment columns: TRUE when a succeeded Stripe order paid for the entry and Stripe has not refunded it. check_in_pulled_by (MYK9-1757) is appended last and unmasked like check_in_status: who flagged a pull, stamped by the server. area5_time_seconds and element_time_seconds (MYK9-2068) are appended last and masked like area4_time_seconds (can_view_scores). is_finished (MYK9-2786) is appended last and unmasked: TRUE once the dog is scored or has a recorded absent, excused, disqualified or withdrawn result. It says only that the dog is done, like is_scored, never which outcome. It is the rule of private.entry_is_accounted() written inline (MYK9-3260). ring_entry_time, ring_exit_time, scoring_started_at and scoring_completed_at (MYK9-3440) are NULL until the class time release, like search_time_seconds, except for show staff (can_view_scores, stewards, ringside staff claims). left_before_acceptance (MYK9-3567) is appended last and masked by can_view_admin like withdrawal_reason_code: TRUE for a withdrawn or scratched entry nobody had accepted. dog_alert_behavior (MYK9-3828) is appended last: dogs.alert_behavior for show staff, ringside judges and stewards, and the entry''s own people; NULL for everyone else. club_refunded_amount (MYK9-2303) is appended last and masked by can_view_admin like refund_amount: the net a club paid an exhibitor back directly after the payout, written only beside its club_settled_refunds row.';

CREATE OR REPLACE VIEW public.view_authenticated_entry_results_replication
  WITH (security_invoker = false)
AS
SELECT
  entries.id,
  entries.dog_id,
  entries.class_id,
  entries.show_id,
  entries.trial_id,
  entries.handler_id,
  entries.entry_status,
  entries.payment_status,
  entries.handler,
  entries.entry_fee,
  entries.submitted_at,
  entries.special_requests,
  entries.armband,
  entries.run_order,
  entries.jump_height,
  entries.preferred_judge,
  entries.move_up_requested,
  entries.is_scored,
  entries.is_in_ring,
  entries.result_status,
  entries.ring_entry_time,
  entries.ring_exit_time,
  entries.scoring_started_at,
  entries.scoring_completed_at,
  entries.search_time_seconds,
  entries.area1_time_seconds,
  entries.area2_time_seconds,
  entries.area3_time_seconds,
  entries.area4_time_seconds,
  entries.total_correct_finds,
  entries.total_incorrect_finds,
  entries.total_faults,
  entries.no_finish_count,
  entries.area1_correct,
  entries.area1_incorrect,
  entries.area1_faults,
  entries.area2_correct,
  entries.area2_incorrect,
  entries.area2_faults,
  entries.area3_correct,
  entries.area3_incorrect,
  entries.area3_faults,
  entries.total_score,
  entries.points_earned,
  entries.points_possible,
  entries.bonus_points,
  entries.penalty_points,
  entries.time_over_limit,
  entries.time_limit_exceeded_seconds,
  entries.final_placement,
  entries.judge_notes,
  entries.judge_signature,
  entries.judge_signature_timestamp,
  entries.disqualification_reason,
  entries.has_video_review,
  entries.video_review_notes,
  entries.license_key,
  entries.local_id,
  entries.sync_version,
  entries.last_synced_at,
  entries.created_at,
  entries.updated_at,
  entries.deleted_at,
  entries.deleted_by,
  entries.check_in_status,
  entries.payment_method,
  entries.entry_source,
  entries.is_day_of_show,
  entries.registration_id,
  entries.withdrawal_reason,
  entries.refund_amount,
  entries.refund_notes,
  entries.refunded_at,
  entries.stripe_payment_intent_id,
  entries.comped,
  entries.comped_reason,
  entries.discount_amount,
  entries.confirmation_email_sent_at,
  entries.confirmation_email_message_id,
  entries.confirmation_email_status,
  entries.version,
  entries.result_text,
  entries.dog_name,
  entries.dog_call_name,
  entries.dog_breed,
  entries.dog_image_url,
  entries.class_name,
  entries.class_level,
  entries.class_element,
  entries.class_results_released_at,
  entries.show_name,
  entries.show_start_date,
  entries.show_organization,
  entries.is_own_entry,
  entries.payment_reference,
  entries.payment_received_on,
  entries.payment_notes,
  shows.deleted_at AS show_deleted_at,
  shows.name AS source_show_name,
  shows.start_date AS source_show_start_date,
  shows.end_date AS source_show_end_date,
  -- Appended last: CREATE OR REPLACE VIEW may only add columns at the end, and
  -- the four `shows` columns above already hold ordinals 99-102.
  entries.withdrawal_reason_code,
  -- MYK9-639, appended last for the same CREATE OR REPLACE reason.
  entries.moved_from_entry_id,
  -- MYK9-659, appended last for the same CREATE OR REPLACE reason. Already
  -- masked by the inner view; the wrapper only carries it.
  entries.registration_confirmation_number,
  -- MYK9-969, appended last for the same CREATE OR REPLACE reason. Computed by
  -- the inner view; the wrapper only carries it.
  entries.results_private,
  -- MYK9-1162, appended last for the same CREATE OR REPLACE reason. Computed by
  -- the inner view; the wrapper only carries it.
  entries.awaiting_registration_number,
  -- MYK9-1473, appended last for the same CREATE OR REPLACE reason. Already
  -- masked like final_placement by the inner view; the wrapper only carries it.
  entries.placement_tie,
  entries.placement_tiebreak,
  entries.card_paid,
  -- MYK9-1757, appended last for the same CREATE OR REPLACE reason. Stamped by the server
  -- and carried by the inner view; the wrapper only carries it.
  entries.check_in_pulled_by,
  -- MYK9-2068, appended last for the same CREATE OR REPLACE reason. Masked by the
  -- inner view like area4_time_seconds; the wrapper only carries them.
  entries.area5_time_seconds,
  entries.element_time_seconds,
  -- MYK9-2786, appended last for the same CREATE OR REPLACE reason. Computed by the
  -- inner view; the wrapper only carries it.
  entries.is_finished,
  -- MYK9-3567, appended last for the same CREATE OR REPLACE reason. Masked by the inner view;
  -- the wrapper only carries it.
  entries.left_before_acceptance,
  -- MYK9-3828, appended last for the same CREATE OR REPLACE reason. Masked by the inner view.
  entries.dog_alert_behavior,
  -- MYK9-2303, appended last for the same CREATE OR REPLACE reason. Masked by the inner view.
  entries.club_refunded_amount
FROM public.view_authenticated_entry_results AS entries
LEFT JOIN public.shows AS shows ON shows.id = entries.show_id;

-- ---------------------------------------------------------------------------
-- financial_report_forms: copied from 20261205044300_myk9_2710_financial_report_forms.sql (its
-- only definition; the header there explains it) with club_refunded_cents added to each form.
-- No other figure moves: card_held_cents stays what the platform collected less what it returned.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.financial_report_forms(p_show_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_entry_ids uuid[];
  v_result jsonb;
BEGIN
  IF p_show_id IS NULL THEN
    RAISE EXCEPTION 'a show is required' USING ERRCODE = '22023';
  END IF;
  IF NOT ((SELECT public.is_site_admin()) OR (SELECT public.is_show_office_manager(p_show_id))) THEN
    RAISE EXCEPTION 'You can''t see this show''s money.' USING ERRCODE = '42501';
  END IF;

  -- Form links, both sides.
  IF EXISTS (SELECT 1
               FROM public.enrollments en
               JOIN public.entries e ON e.registration_id = en.id
              WHERE (en.show_id = p_show_id OR e.show_id = p_show_id)
                AND en.show_id IS DISTINCT FROM e.show_id) THEN
    RAISE EXCEPTION 'This show''s entry forms are linked to another show''s entries.'
      USING ERRCODE = '23514', HINT = 'Fix the links before reading the money; nothing was reported.';
  END IF;

  SELECT COALESCE(array_agg(e.id), '{}') INTO v_entry_ids
    FROM public.entries e WHERE e.show_id = p_show_id;

  -- Card order links, from every side that can reach this show.
  IF EXISTS (
    WITH touching AS (
      SELECT o.*
        FROM public.stripe_orders o
       WHERE o.order_type = 'entry'
         AND o.status IN ('succeeded', 'refunded')
         AND (o.show_id = p_show_id
              OR o.entry_ids && v_entry_ids
              OR o.enrollment_id IN (SELECT en.id FROM public.enrollments en
                                      WHERE en.show_id = p_show_id))
    )
    SELECT 1
      FROM touching o
     WHERE (o.show_id IS NOT NULL AND o.show_id <> p_show_id)
        OR o.entry_ids IS NULL
        OR (o.enrollment_id IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM public.enrollments en
                             WHERE en.id = o.enrollment_id AND en.show_id = p_show_id))
        OR (o.enrollment_id IS NOT NULL
            AND EXISTS (SELECT 1 FROM public.entries e
                         WHERE e.id = ANY (o.entry_ids)
                           AND e.registration_id IS NOT NULL
                           AND e.registration_id <> o.enrollment_id))
        OR EXISTS (SELECT 1 FROM unnest(o.entry_ids) AS x(id)
                     LEFT JOIN public.entries e ON e.id = x.id
                    WHERE e.id IS NULL
                       OR e.show_id IS DISTINCT FROM p_show_id
                       OR e.entry_fee IS NULL)
        OR (EXISTS (SELECT 1 FROM public.entries e
                     WHERE e.id = ANY (o.entry_ids) AND e.registration_id IS NULL)
            AND EXISTS (SELECT 1 FROM public.entries e
                         WHERE e.id = ANY (o.entry_ids) AND e.registration_id IS NOT NULL))
    UNION ALL
    SELECT 1
      FROM touching o, unnest(o.entry_ids) AS x(id)
     GROUP BY x.id
    HAVING count(DISTINCT o.id) > 1
  ) THEN
    RAISE EXCEPTION 'This show''s card orders do not line up with its entries.'
      USING ERRCODE = '23514', HINT = 'Fix the orders before reading the money; nothing was reported.';
  END IF;

  WITH settled AS (
    -- The show's settled entry orders (every link checked above). An old order with no
    -- show_id is the show's when the entries it lists are.
    SELECT o.*
      FROM public.stripe_orders o
     WHERE o.order_type = 'entry'
       AND o.status IN ('succeeded', 'refunded')
       AND (o.show_id = p_show_id OR (o.show_id IS NULL AND o.entry_ids && v_entry_ids))
  ),
  sp AS (
    SELECT p.* FROM public.show_payments p WHERE p.show_id = p_show_id
  ),
  formless AS (
    SELECT e.id
      FROM public.entries e
     WHERE e.show_id = p_show_id
       AND e.registration_id IS NULL
       AND (e.deleted_at IS NULL
            OR EXISTS (SELECT 1 FROM sp WHERE sp.entry_id = e.id)
            OR EXISTS (SELECT 1 FROM settled o WHERE o.entry_ids @> ARRAY[e.id]))
  ),
  entry_money AS (
    SELECT e.registration_id AS u_form,
           array_agg(e.id ORDER BY e.created_at, e.id) AS ids,
           COALESCE(sum(round(e.entry_fee * 100)) FILTER (
             WHERE EXISTS (SELECT 1 FROM settled o WHERE o.entry_ids @> ARRAY[e.id])),
             0)::bigint AS card_collected,
           COALESCE(sum(round(e.refund_amount * 100)) FILTER (
             WHERE e.refund_amount IS NOT NULL
               AND EXISTS (SELECT 1 FROM settled o WHERE o.entry_ids @> ARRAY[e.id])),
             0)::bigint AS card_refunded,
           -- The fees the database counts card-paid (whole entries, unrefunded): what is no
           -- longer owed. The money actually held is card_held_cents.
           COALESCE(sum(round(e.entry_fee * 100)) FILTER (
             WHERE private.entry_is_card_paid(e.id, e.refund_amount)), 0)::bigint AS card_covered,
           -- MYK9-2303: what the club paid back itself after the payout. Its own figure: not in
           -- card_refunded (Stripe) or desk_refunded (the form's desk money).
           COALESCE(sum(round(e.club_refunded_amount * 100)), 0)::bigint AS club_refunded
      FROM public.entries e
      JOIN public.enrollments en ON en.id = e.registration_id AND en.show_id = p_show_id
     GROUP BY e.registration_id
  ),
  ledger AS (
    -- The show's ledger rows, each on its form: a row parented to the form, or to one of the
    -- form's entries (a late entry's payment before it had a form).
    SELECT COALESCE(sp.enrollment_id, e.registration_id) AS u_form,
           COALESCE(sum(round(sp.amount * 100)) FILTER (WHERE sp.method = 'cash'), 0)::bigint AS cash,
           COALESCE(sum(round(sp.amount * 100)) FILTER (WHERE sp.method = 'check'), 0)::bigint AS chk,
           COALESCE(sum(round(sp.amount * 100)), 0)::bigint AS net
      FROM sp
      LEFT JOIN public.entries e ON sp.enrollment_id IS NULL AND e.id = sp.entry_id
     WHERE COALESCE(sp.enrollment_id, e.registration_id) IS NOT NULL
     GROUP BY 1
  ),
  order_parts AS (
    -- Each settled order listing form entries: what Stripe refunded, split into the
    -- entry-fee part no entry stamp accounts for, and the part beyond the entry fees (the
    -- service fee). An order listing only entries with no form is left out whole.
    SELECT o.id,
           o.enrollment_id,
           o.status,
           o.amount_cents,
           o.make_whole_refunded_cents,
           o.refunded_cents AS order_refunded,
           COALESCE(o.entry_subtotal_cents, sum(round(e.entry_fee * 100)), 0)::bigint AS subtotal,
           COALESCE(sum(round(e.refund_amount * 100)) FILTER (
             WHERE e.refund_amount IS NOT NULL), 0)::bigint AS stamped,
           count(DISTINCT e.registration_id) AS form_count,
           min(e.registration_id::text)::uuid AS only_form
      FROM settled o
      JOIN public.entries e ON e.id = ANY (o.entry_ids)
     WHERE e.registration_id IS NOT NULL
     GROUP BY o.id, o.enrollment_id, o.status, o.amount_cents, o.make_whole_refunded_cents,
              o.refunded_cents, o.entry_subtotal_cents
  ),
  order_refunds AS (
    -- What Stripe refunded after the sale, as orderRefundReconciliation.ts resolves it: the
    -- larger of the order's figure and the entries' stamps; for an old order marked
    -- 'refunded' that records neither, the whole charge less any make-whole refund.
    SELECT op.*,
           CASE WHEN GREATEST(op.order_refunded, op.stamped) > 0
                  THEN GREATEST(op.order_refunded, op.stamped)
                WHEN op.status = 'refunded'
                  THEN GREATEST(op.amount_cents - op.make_whole_refunded_cents, 0)
                ELSE 0 END::bigint AS refunded_cents
      FROM order_parts op
  ),
  order_split AS (
    SELECT op.*,
           LEAST(GREATEST(op.refunded_cents - op.stamped, 0),
                 GREATEST(op.subtotal - op.stamped, 0)) AS entry_unmatched,
           GREATEST(op.refunded_cents - GREATEST(op.subtotal, op.stamped), 0) AS fee_refunded
      FROM order_refunds op
     WHERE op.refunded_cents > 0
  ),
  orders AS (
    -- An entry-fee remainder goes to the form the order names, or, naming none, to the one
    -- form all its entries share. Otherwise it is nobody's.
    SELECT COALESCE(os.enrollment_id,
                    CASE WHEN os.form_count = 1 THEN os.only_form END) AS o_form,
           sum(os.entry_unmatched)::bigint AS unmatched
      FROM order_split os
     WHERE os.entry_unmatched > 0
     GROUP BY 1
  ),
  result AS (
    SELECT p.last_name AS r_last,
           p.first_name AS r_first,
           en.confirmation_number AS r_conf,
           en.id AS r_form,
           jsonb_build_object(
             'form_id', en.id,
             'confirmation_number', en.confirmation_number,
             'payer_id', p.id,
             'payer_name', NULLIF(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
             'payment_status', en.payment_status,
             'payment_method', en.payment_method,
             'entry_ids', to_jsonb(COALESCE(em.ids, '{}')),
             'owed_cents', v.owed,
             'desk_paid_cents', round(COALESCE(en.paid_amount, 0) * 100)::bigint,
             'desk_refunded_cents', round(COALESCE(en.refund_amount, 0) * 100)::bigint,
             'desk_cash_cents', COALESCE(l.cash, 0),
             'desk_check_cents', COALESCE(l.chk, 0),
             'desk_no_method_cents', v.desk_net - COALESCE(l.net, 0),
             'card_collected_cents', COALESCE(em.card_collected, 0),
             'card_refunded_cents', COALESCE(em.card_refunded, 0),
             'card_order_refunded_cents', COALESCE(em.card_refunded, 0) + COALESCE(o.unmatched, 0),
             'card_held_cents', COALESCE(em.card_collected, 0) - COALESCE(em.card_refunded, 0)
                                - COALESCE(o.unmatched, 0),
             'club_refunded_cents', COALESCE(em.club_refunded, 0),
             'marked_paid_online', COALESCE(en.payment_status = 'paid_online', false),
             'outstanding_cents',
               CASE WHEN en.payment_status = 'paid_online' THEN 0
                    ELSE GREATEST(v.owed - v.desk_net - COALESCE(em.card_covered, 0), 0) END
           ) AS r_json
      FROM public.enrollments en
      LEFT JOIN public.people p ON p.id = en.handler_id
      LEFT JOIN entry_money em ON em.u_form = en.id
      LEFT JOIN ledger l ON l.u_form = en.id
      LEFT JOIN orders o ON o.o_form = en.id
      CROSS JOIN LATERAL (
        SELECT COALESCE(en.total_amount, 0)::bigint AS owed,
               round((COALESCE(en.paid_amount, 0) - COALESCE(en.refund_amount, 0)) * 100)::bigint
                 AS desk_net
      ) v
     WHERE en.show_id = p_show_id
  )
  SELECT jsonb_build_object(
           'forms', COALESCE((SELECT jsonb_agg(r.r_json ORDER BY r.r_last NULLS LAST,
                                                r.r_first NULLS LAST, r.r_conf, r.r_form)
                                FROM result r), '[]'::jsonb),
           'unmatched_refund_cents',
             COALESCE((SELECT sum(o.unmatched) FROM orders o WHERE o.o_form IS NULL), 0)::bigint,
           'service_fee_refunded_cents',
             COALESCE((SELECT sum(os.fee_refunded) FROM order_split os), 0)::bigint,
           'formless_entry_ids',
             COALESCE((SELECT jsonb_agg(f.id ORDER BY f.id) FROM formless f), '[]'::jsonb))
    INTO v_result;

  RETURN v_result;
END;
$$;

COMMENT ON FUNCTION public.financial_report_forms(uuid) IS
  'MYK9-2710: the Financial Report''s money as one jsonb payload: forms (one object per entry form of the show: desk money by method with one signed no-method figure, card money collected and refunded, club_refunded_cents the club paid back itself after the payout (MYK9-2303, in no other figure), owed and outstanding floored per form, payer), unmatched_refund_cents, service_fee_refunded_cents, and formless_entry_ids (entries with no form, whose money is not included). Fails (23514) on a form or card-order link it cannot trust. Read only. Site admins and the show''s office managers only (42501 otherwise).';

REVOKE ALL ON FUNCTION public.financial_report_forms(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.financial_report_forms(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- club_show_payout_figures: copied from 20261126183700_myk9_2454_club_show_payout_figures.sql (its
-- only definition; the formulas and who mirrors them are explained there) with
-- club_refunded_cents appended. Dropped first: CREATE OR REPLACE cannot change a RETURNS TABLE.
-- Collected, Refunded, owed and Paid are untouched: the payout is a fact that never moves.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.club_show_payout_figures(uuid);

CREATE FUNCTION public.club_show_payout_figures(p_club_id uuid)
RETURNS TABLE (
  show_id uuid,
  show_name text,
  show_end_date timestamptz,
  show_deleted boolean,
  collected_cents bigint,
  refunded_cents bigint,
  owed_cents bigint,
  payout_id uuid,
  payout_status text,
  payout_amount_cents bigint,
  payout_failure_reason text,
  payout_completed_at timestamptz,
  payout_created_at timestamptz,
  paid_cents bigint,
  club_refunded_cents bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
BEGIN
  IF p_club_id IS NULL THEN
    RAISE EXCEPTION 'club_show_payout_figures: a club is required'
      USING ERRCODE = '42501';
  END IF;

  IF NOT private.can_administer_club(p_club_id) THEN
    RAISE EXCEPTION 'club_show_payout_figures: not authorized for this club'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH club_shows AS (
    SELECT s.id, s.name, s.end_date, s.deleted_at
      FROM public.shows s
     WHERE s.club_id = p_club_id
  ),
  money AS (
    SELECT e.show_id AS money_show_id,
           SUM(round(COALESCE(e.entry_fee, 0) * 100))::bigint AS collected,
           SUM(round(COALESCE(e.refund_amount, 0) * 100))::bigint AS refunded,
           SUM(GREATEST(0, round(COALESCE(e.entry_fee, 0) * 100)
                           - round(COALESCE(e.refund_amount, 0) * 100)))::bigint AS owed,
           SUM(round(e.club_refunded_amount * 100))::bigint AS club_refunded
      FROM public.entries e
      JOIN club_shows cs ON cs.id = e.show_id
     WHERE e.payment_method = 'online'
       AND e.payment_status IN ('paid', 'refunded')
     GROUP BY e.show_id
  ),
  -- pickCanonicalPayout: completed > processing > not yet sent > failed, then newest.
  canonical AS (
    SELECT DISTINCT ON (sp.show_id)
           sp.show_id AS payout_show_id,
           sp.id AS canonical_id,
           sp.status AS canonical_status,
           sp.amount_cents::bigint AS canonical_amount_cents,
           sp.failure_reason AS canonical_failure_reason,
           sp.completed_at AS canonical_completed_at,
           sp.created_at AS canonical_created_at
      FROM public.show_payouts sp
      JOIN club_shows cs ON cs.id = sp.show_id
     ORDER BY sp.show_id,
              CASE
                WHEN sp.status = 'completed' THEN 3
                WHEN sp.status = 'processing' THEN 2
                WHEN sp.status IN ('pending', 'awaiting_approval', 'approved', 'held') THEN 1
                ELSE 0
              END DESC,
              sp.created_at DESC NULLS LAST,
              sp.id DESC
  )
  SELECT cs.id,
         cs.name::text,
         cs.end_date,
         cs.deleted_at IS NOT NULL,
         COALESCE(m.collected, 0)::bigint,
         COALESCE(m.refunded, 0)::bigint,
         COALESCE(m.owed, 0)::bigint,
         c.canonical_id,
         c.canonical_status,
         c.canonical_amount_cents,
         c.canonical_failure_reason,
         c.canonical_completed_at,
         c.canonical_created_at,
         CASE
           WHEN c.canonical_status = 'completed' AND c.canonical_amount_cents > 0
             THEN c.canonical_amount_cents
           ELSE 0
         END::bigint,
         COALESCE(m.club_refunded, 0)::bigint
    FROM club_shows cs
    LEFT JOIN money m ON m.money_show_id = cs.id
    LEFT JOIN canonical c ON c.payout_show_id = cs.id
   WHERE m.money_show_id IS NOT NULL
      OR c.payout_show_id IS NOT NULL
   ORDER BY cs.end_date DESC NULLS LAST, cs.id;
END;
$$;

COMMENT ON FUNCTION public.club_show_payout_figures(uuid) IS
  'MYK9-2454: per show of a club, online Collected, Refunded and owed cents (the payout run''s formula, payoutCalc.ts) and the canonical payout row; paid_cents counts only a completed payout above $0. club_refunded_cents (MYK9-2303) is what the club paid back itself after the payout; it is in none of the other figures. Site admin or club-wide club admin only (private.can_administer_club); 42501 otherwise.';

REVOKE ALL ON FUNCTION public.club_show_payout_figures(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.club_show_payout_figures(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- hard_delete_show, restated from its latest definition
-- (20261119043500_myk9_2161_substitute_judge_emails.sql) with one manifest row added:
-- club_settled_refunds_show_id_fkey (RESTRICT, retain: money evidence, like
-- show_payments_show_id_fkey). A show with club refund records is never hard-deleted.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hard_delete_show(p_show_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  -- Regenerate from pg_constraint when the drift check names an edge. A new
  -- edge is 'retain' unless a reviewer can say why its rows are not
  -- participant, money, delivery or audit evidence. Every 'disposable' edge
  -- must be ON DELETE CASCADE from shows, trials or classes.
  v_fk_manifest CONSTANT pg_catalog.jsonb := $manifest$
  [
    {"constraint_schema" : "public", "constraint_name" : "announcements_show_id_fkey", "child_schema" : "public", "child_table" : "announcements", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "armbands_show_id_fkey", "child_schema" : "public", "child_table" : "armbands", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "calendar_feed_tokens_show_id_fkey", "child_schema" : "public", "child_table" : "calendar_feed_tokens", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "club_settled_refunds_show_id_fkey", "child_schema" : "public", "child_table" : "club_settled_refunds", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "RESTRICT", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "dog_favorites_show_id_fkey", "child_schema" : "public", "child_table" : "dog_favorites", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "dogs_created_from_show_id_fkey", "child_schema" : "public", "child_table" : "dogs", "child_column" : "created_from_show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "SET NULL", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "email_log_show_id_fkey", "child_schema" : "public", "child_table" : "email_log", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "SET NULL", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "registrations_show_id_fkey", "child_schema" : "public", "child_table" : "enrollments", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "entries_show_id_fkey", "child_schema" : "public", "child_table" : "entries", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "entry_carts_show_id_fkey", "child_schema" : "public", "child_table" : "entry_carts", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "entry_form_notes_show_id_fkey", "child_schema" : "public", "child_table" : "entry_form_notes", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "entry_payment_links_show_id_fkey", "child_schema" : "public", "child_table" : "entry_payment_links", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "judge_assignments_show_id_fkey", "child_schema" : "public", "child_table" : "judge_assignments", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "disposable"},
    {"constraint_schema" : "public", "constraint_name" : "paperwork_prints_show_id_fkey", "child_schema" : "public", "child_table" : "paperwork_prints", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "people_created_from_show_id_fkey", "child_schema" : "public", "child_table" : "people", "child_column" : "created_from_show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "SET NULL", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "premium_generation_attempts_show_id_fkey", "child_schema" : "public", "child_table" : "premium_generation_attempts", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "premium_generations_show_id_fkey", "child_schema" : "public", "child_table" : "premium_generations", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "refund_requests_show_id_fkey", "child_schema" : "public", "child_table" : "refund_requests", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "SET NULL", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "result_submissions_show_id_fkey", "child_schema" : "public", "child_table" : "result_submissions", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "ringside_sessions_show_id_fkey", "child_schema" : "public", "child_table" : "ringside_sessions", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "role_requests_show_id_fkey", "child_schema" : "public", "child_table" : "role_requests", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "SET NULL", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "secretary_tasks_show_id_fkey", "child_schema" : "public", "child_table" : "secretary_tasks", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "SET NULL", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "show_announcements_show_id_fkey", "child_schema" : "public", "child_table" : "show_announcements", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "show_close_notes_show_id_fkey", "child_schema" : "public", "child_table" : "show_close_notes", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "disposable"},
    {"constraint_schema" : "public", "constraint_name" : "show_committee_members_show_id_fkey", "child_schema" : "public", "child_table" : "show_committee_members", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "disposable"},
    {"constraint_schema" : "public", "constraint_name" : "show_eve_nudge_log_show_id_fkey", "child_schema" : "public", "child_table" : "show_eve_nudge_log", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "show_incidents_show_id_fkey", "child_schema" : "public", "child_table" : "show_incidents", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "show_judge_supplies_show_id_fkey", "child_schema" : "public", "child_table" : "show_judge_supplies", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "disposable"},
    {"constraint_schema" : "public", "constraint_name" : "show_lifecycle_email_jobs_show_id_fkey", "child_schema" : "public", "child_table" : "show_lifecycle_email_jobs", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "show_lifecycle_email_steps_show_id_fkey", "child_schema" : "public", "child_table" : "show_lifecycle_email_steps", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "disposable"},
    {"constraint_schema" : "public", "constraint_name" : "show_message_threads_show_id_fkey", "child_schema" : "public", "child_table" : "show_message_threads", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "show_messages_show_id_fkey", "child_schema" : "public", "child_table" : "show_messages", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "show_money_locks_show_id_fkey", "child_schema" : "public", "child_table" : "show_money_locks", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "show_officials_show_id_fkey", "child_schema" : "public", "child_table" : "show_officials", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "disposable"},
    {"constraint_schema" : "public", "constraint_name" : "show_passcodes_show_id_fkey", "child_schema" : "public", "child_table" : "show_passcodes", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "disposable"},
    {"constraint_schema" : "public", "constraint_name" : "show_payments_show_id_fkey", "child_schema" : "public", "child_table" : "show_payments", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "RESTRICT", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "show_payouts_show_id_fkey", "child_schema" : "public", "child_table" : "show_payouts", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "show_visibility_settings_show_id_fkey", "child_schema" : "public", "child_table" : "show_visibility_settings", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "disposable"},
    {"constraint_schema" : "public", "constraint_name" : "stripe_orders_show_id_fkey", "child_schema" : "public", "child_table" : "stripe_orders", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "RESTRICT", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "support_tickets_show_id_fkey", "child_schema" : "public", "child_table" : "support_tickets", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "SET NULL", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "trial_packet_generation_claims_show_id_fkey", "child_schema" : "public", "child_table" : "trial_packet_generation_claims", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "trial_packet_print_reminders_show_id_fkey", "child_schema" : "public", "child_table" : "trial_packet_print_reminders", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "trial_packet_snapshots_show_id_fkey", "child_schema" : "public", "child_table" : "trial_packet_snapshots", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "RESTRICT", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "trials_show_id_fkey", "child_schema" : "public", "child_table" : "trials", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "disposable"},
    {"constraint_schema" : "public", "constraint_name" : "user_roles_show_id_fkey", "child_schema" : "public", "child_table" : "user_roles", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "disposable"},
    {"constraint_schema" : "public", "constraint_name" : "volunteer_general_assignments_show_id_fkey", "child_schema" : "public", "child_table" : "volunteer_general_assignments", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "volunteers_show_id_fkey", "child_schema" : "public", "child_table" : "volunteers", "child_column" : "show_id", "parent_schema" : "public", "parent_table" : "shows", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "activity_log_trial_id_fkey", "child_schema" : "public", "child_table" : "activity_log", "child_column" : "trial_id", "parent_schema" : "public", "parent_table" : "trials", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "announcements_trial_id_fkey", "child_schema" : "public", "child_table" : "announcements", "child_column" : "trial_id", "parent_schema" : "public", "parent_table" : "trials", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "armbands_trial_id_fkey", "child_schema" : "public", "child_table" : "armbands", "child_column" : "trial_id", "parent_schema" : "public", "parent_table" : "trials", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "classes_trial_id_fkey", "child_schema" : "public", "child_table" : "classes", "child_column" : "trial_id", "parent_schema" : "public", "parent_table" : "trials", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "disposable"},
    {"constraint_schema" : "public", "constraint_name" : "entries_trial_id_fkey", "child_schema" : "public", "child_table" : "entries", "child_column" : "trial_id", "parent_schema" : "public", "parent_table" : "trials", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "judge_assignments_trial_id_fkey", "child_schema" : "public", "child_table" : "judge_assignments", "child_column" : "trial_id", "parent_schema" : "public", "parent_table" : "trials", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "disposable"},
    {"constraint_schema" : "public", "constraint_name" : "paperwork_prints_trial_id_fkey", "child_schema" : "public", "child_table" : "paperwork_prints", "child_column" : "trial_id", "parent_schema" : "public", "parent_table" : "trials", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "result_submissions_trial_id_fkey", "child_schema" : "public", "child_table" : "result_submissions", "child_column" : "trial_id", "parent_schema" : "public", "parent_table" : "trials", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "show_incidents_trial_id_fkey", "child_schema" : "public", "child_table" : "show_incidents", "child_column" : "trial_id", "parent_schema" : "public", "parent_table" : "trials", "parent_column" : "id", "delete_action" : "SET NULL", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "trial_checklist_state_trial_id_fkey", "child_schema" : "public", "child_table" : "trial_checklist_state", "child_column" : "trial_id", "parent_schema" : "public", "parent_table" : "trials", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "trial_lunch_orders_trial_id_fkey", "child_schema" : "public", "child_table" : "trial_lunch_orders", "child_column" : "trial_id", "parent_schema" : "public", "parent_table" : "trials", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "disposable"},
    {"constraint_schema" : "public", "constraint_name" : "trial_visibility_overrides_trial_id_fkey", "child_schema" : "public", "child_table" : "trial_visibility_overrides", "child_column" : "trial_id", "parent_schema" : "public", "parent_table" : "trials", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "disposable"},
    {"constraint_schema" : "public", "constraint_name" : "volunteer_general_assignments_trial_id_fkey", "child_schema" : "public", "child_table" : "volunteer_general_assignments", "child_column" : "trial_id", "parent_schema" : "public", "parent_table" : "trials", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "cart_spot_holds_class_id_fkey", "child_schema" : "public", "child_table" : "cart_spot_holds", "child_column" : "class_id", "parent_schema" : "public", "parent_table" : "classes", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "class_judge_departures_class_id_fkey", "child_schema" : "public", "child_table" : "class_judge_departures", "child_column" : "class_id", "parent_schema" : "public", "parent_table" : "classes", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "disposable"},
    {"constraint_schema" : "public", "constraint_name" : "class_visibility_overrides_class_id_fkey", "child_schema" : "public", "child_table" : "class_visibility_overrides", "child_column" : "class_id", "parent_schema" : "public", "parent_table" : "classes", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "disposable"},
    {"constraint_schema" : "public", "constraint_name" : "entries_class_id_fkey", "child_schema" : "public", "child_table" : "entries", "child_column" : "class_id", "parent_schema" : "public", "parent_table" : "classes", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "entry_cart_items_class_id_fkey", "child_schema" : "public", "child_table" : "entry_cart_items", "child_column" : "class_id", "parent_schema" : "public", "parent_table" : "classes", "parent_column" : "id", "delete_action" : "NO ACTION", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "judge_assignments_class_id_fkey", "child_schema" : "public", "child_table" : "judge_assignments", "child_column" : "class_id", "parent_schema" : "public", "parent_table" : "classes", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "disposable"},
    {"constraint_schema" : "public", "constraint_name" : "paperwork_prints_class_id_fkey", "child_schema" : "public", "child_table" : "paperwork_prints", "child_column" : "class_id", "parent_schema" : "public", "parent_table" : "classes", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "show_incidents_class_id_fkey", "child_schema" : "public", "child_table" : "show_incidents", "child_column" : "class_id", "parent_schema" : "public", "parent_table" : "classes", "parent_column" : "id", "delete_action" : "SET NULL", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "volunteer_class_assignments_class_id_fkey", "child_schema" : "public", "child_table" : "volunteer_class_assignments", "child_column" : "class_id", "parent_schema" : "public", "parent_table" : "classes", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "waitlist_entries_class_id_fkey", "child_schema" : "public", "child_table" : "waitlist_entries", "child_column" : "class_id", "parent_schema" : "public", "parent_table" : "classes", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "show_lifecycle_email_jobs_step_id_fkey", "child_schema" : "public", "child_table" : "show_lifecycle_email_jobs", "child_column" : "step_id", "parent_schema" : "public", "parent_table" : "show_lifecycle_email_steps", "parent_column" : "id", "delete_action" : "CASCADE", "disposition" : "retain"},
    {"constraint_schema" : "public", "constraint_name" : "ringside_sessions_show_passcode_id_fkey", "child_schema" : "public", "child_table" : "ringside_sessions", "child_column" : "show_passcode_id", "parent_schema" : "public", "parent_table" : "show_passcodes", "parent_column" : "id", "delete_action" : "SET NULL", "disposition" : "retain"}
  ]
  $manifest$::pg_catalog.jsonb;
  v_edge record;
  v_fk_drift text;
  v_orders integer;
  v_has_retained_child boolean;
  v_parent_scope text;
BEGIN
  IF NOT (SELECT public.is_platform_admin()) THEN
    RAISE EXCEPTION 'Permission denied: only site administrators can permanently delete shows'
      USING ERRCODE = '42501';
  END IF;

  PERFORM public.require_recent_reauth();

  PERFORM pg_catalog.set_config('lock_timeout', '2s', true);

  -- SHARE UPDATE EXCLUSIVE conflicts with itself and with ADD FOREIGN KEY on
  -- the referenced table, but not with ordinary DML: two permanent deletes
  -- serialize, and the FK graph cannot change under the check below.
  LOCK TABLE public.classes IN SHARE UPDATE EXCLUSIVE MODE;
  LOCK TABLE public.trials IN SHARE UPDATE EXCLUSIVE MODE;
  LOCK TABLE public.shows IN SHARE UPDATE EXCLUSIVE MODE;
  -- Every other table the cascade sweeps, read from the manifest so a new
  -- disposable edge is locked too: otherwise a foreign key added to, say,
  -- show_passcodes could commit after the catalog check and the cascade would
  -- follow an unreviewed edge. A table missing from the catalog is skipped
  -- here and reported by the drift check below.
  FOR v_edge IN
    SELECT DISTINCT manifest.child_schema, manifest.child_table
    FROM pg_catalog.jsonb_to_recordset(v_fk_manifest) AS manifest(
      child_schema text, child_table text, disposition text
    )
    WHERE manifest.disposition = 'disposable'
      AND manifest.child_table NOT IN ('shows', 'trials', 'classes')
      AND pg_catalog.to_regclass(
        pg_catalog.format('%I.%I', manifest.child_schema, manifest.child_table)
      ) IS NOT NULL
    ORDER BY manifest.child_schema, manifest.child_table
  LOOP
    EXECUTE pg_catalog.format(
      'LOCK TABLE %I.%I IN SHARE UPDATE EXCLUSIVE MODE', v_edge.child_schema, v_edge.child_table
    );
  END LOOP;

  PERFORM 1 FROM public.shows WHERE id = p_show_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Show not found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM 1 FROM public.trials WHERE show_id = p_show_id ORDER BY id FOR UPDATE;
  PERFORM 1
  FROM public.classes AS c
  JOIN public.trials AS t ON t.id = c.trial_id
  WHERE t.show_id = p_show_id
  ORDER BY c.id
  FOR UPDATE OF c;

  -- Both directions, so a missing, extra, renamed, retargeted, re-columned or
  -- action-changed constraint refuses before any row is read or deleted. The
  -- parents checked are shows/trials/classes plus every table a disposable
  -- edge sweeps, so a table hanging off a swept table is covered too.
  WITH reviewed AS (
    SELECT * FROM pg_catalog.jsonb_to_recordset(v_fk_manifest) AS manifest(
      constraint_schema text, constraint_name text, child_schema text, child_table text,
      child_column text, parent_schema text, parent_table text, parent_column text,
      delete_action text, disposition text
    )
  ), swept AS (
    SELECT pg_catalog.to_regclass('public.shows') AS rel
    UNION SELECT pg_catalog.to_regclass(pg_catalog.format('%I.%I', child_schema, child_table))
    FROM reviewed WHERE disposition = 'disposable'
  ), actual AS (
    SELECT constraint_ns.nspname AS constraint_schema, c.conname AS constraint_name,
           child_ns.nspname AS child_schema, child.relname AS child_table,
           child_col.attname AS child_column, parent_ns.nspname AS parent_schema,
           parent.relname AS parent_table, parent_col.attname AS parent_column,
           CASE c.confdeltype WHEN 'a' THEN 'NO ACTION' WHEN 'r' THEN 'RESTRICT'
             WHEN 'c' THEN 'CASCADE' WHEN 'n' THEN 'SET NULL'
             WHEN 'd' THEN 'SET DEFAULT' END AS delete_action
    FROM pg_catalog.pg_constraint AS c
    JOIN pg_catalog.pg_namespace AS constraint_ns ON constraint_ns.oid = c.connamespace
    JOIN pg_catalog.pg_class AS child ON child.oid = c.conrelid
    JOIN pg_catalog.pg_namespace AS child_ns ON child_ns.oid = child.relnamespace
    JOIN pg_catalog.pg_class AS parent ON parent.oid = c.confrelid
    JOIN pg_catalog.pg_namespace AS parent_ns ON parent_ns.oid = parent.relnamespace
    CROSS JOIN LATERAL pg_catalog.unnest(c.conkey) WITH ORDINALITY AS child_key(attnum, ordinality)
    JOIN LATERAL pg_catalog.unnest(c.confkey) WITH ORDINALITY AS parent_key(attnum, ordinality)
      ON parent_key.ordinality = child_key.ordinality
    JOIN pg_catalog.pg_attribute AS child_col
      ON child_col.attrelid = child.oid AND child_col.attnum = child_key.attnum
    JOIN pg_catalog.pg_attribute AS parent_col
      ON parent_col.attrelid = parent.oid AND parent_col.attnum = parent_key.attnum
    WHERE c.contype = 'f'
      AND c.confrelid IN (SELECT rel FROM swept WHERE rel IS NOT NULL)
  ), delta AS (
    (SELECT constraint_schema, constraint_name, child_schema, child_table, child_column,
            parent_schema, parent_table, parent_column, delete_action FROM actual
     EXCEPT
     SELECT constraint_schema, constraint_name, child_schema, child_table, child_column,
            parent_schema, parent_table, parent_column, delete_action FROM reviewed)
    UNION ALL
    (SELECT constraint_schema, constraint_name, child_schema, child_table, child_column,
            parent_schema, parent_table, parent_column, delete_action FROM reviewed
     EXCEPT
     SELECT constraint_schema, constraint_name, child_schema, child_table, child_column,
            parent_schema, parent_table, parent_column, delete_action FROM actual)
    UNION ALL
    -- A disposable edge is swept by the cascade from a show, trial or class;
    -- anything else would leave rows behind or fail at the final DELETE.
    SELECT constraint_schema, constraint_name, child_schema, child_table, child_column,
           parent_schema, parent_table, parent_column, delete_action
    FROM reviewed
    WHERE disposition = 'disposable'
      AND (delete_action <> 'CASCADE' OR parent_table NOT IN ('shows', 'trials', 'classes'))
  )
  SELECT pg_catalog.string_agg(
    DISTINCT constraint_schema || '.' || constraint_name, ', '
    ORDER BY constraint_schema || '.' || constraint_name
  ) INTO v_fk_drift
  FROM delta;

  IF v_fk_drift IS NOT NULL THEN
    RAISE EXCEPTION 'Permanent deletion is refused: foreign key(s) % changed since hard_delete_show was last reviewed. No data was deleted.', v_fk_drift
      USING ERRCODE = 'MK615',
            HINT = 'Classify the edge in the hard_delete_show manifest before deleting.';
  END IF;

  -- MYK9-527's readable refusal, kept verbatim: either column alone ties an
  -- order to this show.
  SELECT pg_catalog.count(*) INTO v_orders
  FROM public.stripe_orders AS so
  WHERE so.show_id = p_show_id
     OR so.enrollment_id IN (SELECT e.id FROM public.enrollments AS e WHERE e.show_id = p_show_id);

  IF v_orders > 0 THEN
    RAISE EXCEPTION
      'This show has % Stripe order(s); refunds and reconciliation still reference them. Permanent deletion is refused. Resolve or reassign those orders first.', v_orders
      USING ERRCODE = 'MK615';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.entries AS e
    WHERE e.show_id IS DISTINCT FROM p_show_id
      AND (e.trial_id IN (SELECT t.id FROM public.trials AS t WHERE t.show_id = p_show_id)
        OR e.class_id IN (
          SELECT c.id FROM public.classes AS c
          JOIN public.trials AS t ON t.id = c.trial_id WHERE t.show_id = p_show_id
        )
        OR e.registration_id IN (SELECT r.id FROM public.enrollments AS r WHERE r.show_id = p_show_id))
  ) THEN
    RAISE EXCEPTION 'Permanent deletion is refused: an entry in another show points at this show''s trials, classes or enrollments.'
      USING ERRCODE = 'MK615';
  END IF;

  IF EXISTS (SELECT 1 FROM public.enrollments AS r WHERE r.show_id = p_show_id)
     OR EXISTS (
       SELECT 1 FROM public.entries AS e
       WHERE e.show_id = p_show_id
          OR e.trial_id IN (SELECT t.id FROM public.trials AS t WHERE t.show_id = p_show_id)
          OR e.class_id IN (
            SELECT c.id FROM public.classes AS c
            JOIN public.trials AS t ON t.id = c.trial_id WHERE t.show_id = p_show_id
          )
     ) THEN
    RAISE EXCEPTION 'This show has entries or enrollments, so it cannot be permanently deleted. Permanent deletion is limited to unused shows; keep it in the trash instead.'
      USING ERRCODE = 'MK615';
  END IF;

  -- Money and delivery rows that name the show without a foreign key, so
  -- pg_constraint cannot see them.
  IF EXISTS (SELECT 1 FROM public.cart_fulfillments AS f WHERE f.show_id = p_show_id)
     OR EXISTS (
       SELECT 1 FROM public.cart_fulfillment_lines AS l
       WHERE l.trial_id IN (SELECT t.id FROM public.trials AS t WHERE t.show_id = p_show_id)
          OR l.class_id IN (
            SELECT c.id FROM public.classes AS c
            JOIN public.trials AS t ON t.id = c.trial_id WHERE t.show_id = p_show_id
          )
     ) THEN
    RAISE EXCEPTION 'This show has checkout fulfillment records in public.cart_fulfillments that must be kept for reconciliation, so it cannot be permanently deleted.'
      USING ERRCODE = 'MK615';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.show_lifecycle_email_job_requests AS q WHERE q.show_id = p_show_id
  ) THEN
    RAISE EXCEPTION 'This show has email delivery records in public.show_lifecycle_email_job_requests that must be kept, so it cannot be permanently deleted.'
      USING ERRCODE = 'MK615';
  END IF;
  -- "Results Posted" push state, keyed by class with no foreign key: a delete
  -- would orphan it and private.retry_class_results_push would keep retrying.
  IF EXISTS (
    SELECT 1 FROM private.class_results_push AS p
    WHERE p.class_id IN (
      SELECT c.id FROM public.classes AS c
      JOIN public.trials AS t ON t.id = c.trial_id WHERE t.show_id = p_show_id
    )
  ) THEN
    RAISE EXCEPTION 'This show has results push delivery records in private.class_results_push that must be kept, so it cannot be permanently deleted.'
      USING ERRCODE = 'MK615';
  END IF;

  -- Identifiers come only from the constant manifest (already proven equal to
  -- the catalog) and pass through %I; the show id is bound with USING.
  FOR v_edge IN
    SELECT * FROM pg_catalog.jsonb_to_recordset(v_fk_manifest) AS manifest(
      constraint_schema text, constraint_name text, child_schema text, child_table text,
      child_column text, parent_schema text, parent_table text, parent_column text,
      delete_action text, disposition text
    )
    WHERE disposition = 'retain'
    ORDER BY parent_table, child_table, constraint_name
  LOOP
    IF v_edge.parent_table = 'shows' THEN
      v_parent_scope := 'SELECT $1';
    ELSIF v_edge.parent_table = 'trials' THEN
      v_parent_scope := 'SELECT target_trial.id FROM public.trials AS target_trial '
        'WHERE target_trial.show_id = $1';
    ELSIF v_edge.parent_table = 'classes' THEN
      v_parent_scope := 'SELECT target_class.id FROM public.classes AS target_class '
        'JOIN public.trials AS target_trial ON target_trial.id = target_class.trial_id '
        'WHERE target_trial.show_id = $1';
    ELSE
      -- A swept configuration table: the parent rows in scope are the ones its
      -- disposable edges would cascade away.
      SELECT pg_catalog.format(
        'SELECT swept.%I FROM %I.%I AS swept WHERE %s',
        v_edge.parent_column, v_edge.parent_schema, v_edge.parent_table,
        pg_catalog.string_agg(
          pg_catalog.format('swept.%I IN (%s)', d.child_column,
            CASE d.parent_table
              WHEN 'shows' THEN 'SELECT $1'
              WHEN 'trials' THEN 'SELECT t.id FROM public.trials AS t WHERE t.show_id = $1'
              ELSE 'SELECT c.id FROM public.classes AS c JOIN public.trials AS t '
                   'ON t.id = c.trial_id WHERE t.show_id = $1'
            END),
          ' OR ' ORDER BY d.constraint_name)
      ) INTO v_parent_scope
      FROM pg_catalog.jsonb_to_recordset(v_fk_manifest) AS d(
        constraint_name text, child_schema text, child_table text, child_column text,
        parent_table text, disposition text
      )
      WHERE d.disposition = 'disposable'
        AND d.child_schema = v_edge.parent_schema
        AND d.child_table = v_edge.parent_table;
    END IF;

    EXECUTE pg_catalog.format(
      'SELECT EXISTS (SELECT 1 FROM %I.%I AS child WHERE child.%I IN (%s))',
      v_edge.child_schema, v_edge.child_table, v_edge.child_column, v_parent_scope
    ) INTO v_has_retained_child USING p_show_id;

    IF v_has_retained_child THEN
      RAISE EXCEPTION 'This show has records in %.% that must be kept for history and reconciliation, so it cannot be permanently deleted. Permanent deletion is limited to unused shows.',
        v_edge.child_schema, v_edge.child_table
        USING ERRCODE = 'MK615',
              DETAIL = pg_catalog.format('Blocking foreign key: %s.%s', v_edge.constraint_schema, v_edge.constraint_name);
    END IF;
  END LOOP;

  -- Classes first so their cascades run while the trials still exist; the
  -- show's own delete then sweeps the remaining disposable configuration.
  DELETE FROM public.classes AS c
  USING public.trials AS t
  WHERE t.id = c.trial_id AND t.show_id = p_show_id;
  DELETE FROM public.trials WHERE show_id = p_show_id;
  DELETE FROM public.shows WHERE id = p_show_id;
EXCEPTION
  WHEN deadlock_detected THEN
    RAISE;
  WHEN lock_not_available THEN
    RAISE EXCEPTION
      'The show could not be deleted because the database was busy; no data was deleted. Try again in a quiet moment.'
      USING ERRCODE = '55P03';
END;
$$;

REVOKE ALL ON FUNCTION public.hard_delete_show(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hard_delete_show(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
