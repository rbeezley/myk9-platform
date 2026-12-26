-- MYK9-2481: record a cash or check payment on a late entry the device saved before it synced.
--
-- THE GAP. A secretary's desk late entry is a replicated INSERT into public.entries with
-- registration_id NULL; the server gives it its entry form when it arrives
-- (trg_zz_entries_attach_entry_form, MYK9-1930). Desk payments are recorded on a form
-- (record_enrollment_payment(p_enrollment_id, ...)) and, since MYK9-2479, through the device's
-- upload queue. A payment typed while the late entry exists only on the device therefore had no
-- form id to name, and the app offered nothing until the entry synced.
--
-- THE SHAPE (docs/plan-offline-desk-payments-queue.md § 2, part 3). The device queues the
-- payment naming the ENTRY, behind the entry's own unsent writes (dependsOn), so it is sent only
-- after the entry exists on the server. This function finds the form the server attached and
-- hands the payment to record_enrollment_payment, so everything that function guarantees holds
-- unchanged: the client payment id is recorded once (a replay writes nothing and answers the
-- form), a replay with a changed date or check number is refused, a deleted show is refused, and
-- the enrollment lock serialises overlapping calls.
--
-- Refusals, in order:
--   22023 'entry % not found'           no such entry (discarded on the device, or deleted).
--   42501 not authorized                the record predicate, restated because SECURITY DEFINER
--                                       drops RLS. Checked before anything else is said about the
--                                       entry, so a caller who may not record money learns only
--                                       that (the device never offers Remove on a 42501).
--   22023 'entry % has no entry form'   the entry landed without one (a dog with no owner, a card
--                                       entry).
--   22023 'a payment saved on a device needs its client payment id'
--                                       the device always sends one; without it a resend could
--                                       record the money twice.
-- Everything else is record_enrollment_payment's own answer.
--
-- No table, column, policy or trigger changes. Payment kind only: refunds and "Payment Due" stay
-- on the form's own controls.

BEGIN;

CREATE OR REPLACE FUNCTION public.record_entry_form_payment(
  p_entry_id uuid,
  p_amount numeric,
  p_method text,
  p_received_on date DEFAULT NULL,
  p_reference text DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_client_payment_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_id uuid;
  v_registration_id uuid;
BEGIN
  SELECT e.show_id, e.registration_id
    INTO v_show_id, v_registration_id
    FROM public.entries e
   WHERE e.id = p_entry_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'entry % not found', p_entry_id USING ERRCODE = '22023';
  END IF;

  IF NOT private.can_record_show_payment(v_show_id) THEN
    RAISE EXCEPTION 'not authorized to record payments for entry %', p_entry_id
      USING ERRCODE = '42501';
  END IF;

  IF v_registration_id IS NULL THEN
    RAISE EXCEPTION 'entry % has no entry form', p_entry_id USING ERRCODE = '22023';
  END IF;

  IF p_client_payment_id IS NULL THEN
    RAISE EXCEPTION 'a payment saved on a device needs its client payment id'
      USING ERRCODE = '22023';
  END IF;

  RETURN public.record_enrollment_payment(
    v_registration_id, 'payment', p_amount, p_method, p_received_on, p_reference, p_note,
    p_client_payment_id
  );
END;
$$;

COMMENT ON FUNCTION public.record_entry_form_payment(uuid, numeric, text, date, text, text, uuid) IS
  'MYK9-2481: a desk cash/check payment named by its ENTRY, for a late entry the device saved before it synced (the device queues it behind the entry''s own writes). Finds the entry form the server attached (MYK9-1930) and records the payment through record_enrollment_payment, so the client payment id is recorded once and every refusal of that function applies. Refuses 22023 for an unknown entry, an entry with no form, or no client payment id; 42501 when the caller may not record payments for the show (checked before the form is looked at).';

REVOKE ALL ON FUNCTION public.record_entry_form_payment(uuid, numeric, text, date, text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_entry_form_payment(uuid, numeric, text, date, text, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.record_entry_form_payment(uuid, numeric, text, date, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_entry_form_payment(uuid, numeric, text, date, text, text, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
