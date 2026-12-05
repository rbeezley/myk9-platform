-- MYK9-2725: the entries cascade keeps an entry paid while the form's desk money covers it
-- (allocation-aware cascade). Option (a) of MYK9-2724; the owner released it 2026-12-05.
--
-- THE BUG. private.cascade_enrollment_entry_payment_status gave every entry on a form the
-- form's coarse status. A part-paid form is 'pending', so a desk payment that leaves the form
-- part-paid set every entry pending, including one the desk had just been paid for: Add entry
-- with Cash received on a part-paid form (submit_show_entries -> record_enrollment_payment_core)
-- read pending, and so did a paid entry after any later part payment. The form balance was
-- right; only the entries' status was wrong.
--
-- THE RULE. On a cascade to 'pending' (a part payment, or "Payment Due"), an entry already
-- 'paid' stays paid while the form's desk money (paid_amount - refund_amount) covers it.
-- Paid entries are covered oldest first (created_at, then id); one the money no longer covers
-- is set pending with the rest. Comped entries cost nothing. A part payment never promotes a
-- pending entry: it pays the entries it was taken for, and a sibling it was not for stays
-- pending. "Payment Due" nets the desk money to zero, so nothing is covered and every desk
-- entry is pending, as before. The 'paid' and 'refunded' cascades are unchanged.
--
-- Card money is not in the capacity: card-paid entries are the card's (MYK9-1637) and the
-- cascade never touches them.
--
-- Add entry with Cash received: submit_show_entries now inserts the entries a received
-- payment is for as 'paid' (it inserted them 'pending') and names them to the cascade, which
-- covers them before any older paid entry. The payment is exactly their fees, so the money
-- covers them.
--
-- BACKFILL. After this migration a paid desk entry on a pending form means the form's desk
-- money covers it, which Entry Management now shows as paid. Stamps written before it carry
-- no such promise, so every pending form runs the 'pending' cascade once: a paid desk entry
-- its money does not cover is set pending. No money column moves, and no status a screen
-- showed changes (Entry Management read every such entry as pending through its form).
--
-- MONEY. Nothing here creates or queues a refund, calls Stripe, or writes paid_amount,
-- refund_amount, refund_requests or a payout. Only entries.payment_status moves.

-- ---------------------------------------------------------------------------
-- The entries cascade, from 20261114013900_myk9_1961_refunded_fee_not_owed.sql (latest
-- definition). Changed: the 'pending' cascade skips the paid entries the desk money covers.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.cascade_enrollment_entry_payment_status(
  p_enrollment_id uuid,
  p_entry_status text,
  p_reopen_refunded boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_desk_cents numeric := 0;
  v_covered uuid[] := '{}';
  v_reserved uuid[] := '{}';
BEGIN
  IF p_entry_status IS NULL OR p_entry_status NOT IN ('paid', 'pending', 'refunded') THEN
    RAISE EXCEPTION 'unsupported entry payment status: %', p_entry_status USING ERRCODE = '22023';
  END IF;

  -- MYK9-2725: a cascade to 'pending' keeps the paid desk entries the form's desk money
  -- covers. The entries a payment taken with a submission was for
  -- (myk9.cascade_reserved_entry_ids, set by submit_show_entries for this call only) are
  -- covered first, then the rest oldest first, so an older entry marked paid with no desk
  -- money behind it ("Paid in Full: Online") never takes the money just received for a new
  -- one. The callers hold the form's row lock, so the money read here is the money the
  -- cascade's own write is judged on. "Payment Due" (p_reopen_refunded) has just netted the
  -- desk money to zero and covers nothing, not even a $0 entry: every desk entry is
  -- pending, as before.
  IF p_entry_status = 'pending' AND NOT p_reopen_refunded THEN
    v_reserved := COALESCE(
      string_to_array(NULLIF(current_setting('myk9.cascade_reserved_entry_ids', true), ''), ',')::uuid[],
      '{}');

    SELECT GREATEST((COALESCE(en.paid_amount, 0) - COALESCE(en.refund_amount, 0)) * 100, 0)
      INTO v_desk_cents
      FROM public.enrollments en
     WHERE en.id = p_enrollment_id;

    SELECT COALESCE(array_agg(paid.id), '{}')
      INTO v_covered
      FROM (
        SELECT e.id,
               sum(CASE WHEN e.comped IS TRUE THEN 0 ELSE round(e.entry_fee * 100) END)
                 OVER (ORDER BY (e.id = ANY (v_reserved)) DESC, e.created_at, e.id)
                 AS running_cents
          FROM public.entries e
         WHERE e.registration_id = p_enrollment_id
           AND e.deleted_at IS NULL
           AND e.payment_status = 'paid'
           AND NOT private.entry_is_card_paid(e.id, e.refund_amount)
      ) paid
     WHERE paid.running_cents <= COALESCE(v_desk_cents, 0);
  END IF;

  -- The entries cascade: every entry of the enrollment takes the coarse status
  -- (paid_* -> 'paid', pending -> 'pending', refunds -> 'refunded'), except
  -- 'waived' ones, entries already 'refunded', and (MYK9-2725) on 'pending' the paid
  -- entries the desk money covers.
  --
  -- MYK9-1961 (owner, 2026-11-13): a payment covers only what it is for, so it never
  -- reopens a refunded entry. "Payment Due" (p_reopen_refunded) undoes the refund too, so
  -- an entry the ENROLLMENT refunded (refund_origin = 'enrollment', MYK9-773) follows it.
  -- An entry refunded on its own ('entry') or before the origin was recorded (NULL) never
  -- does, and neither does one carrying an entry-level refund stamp, whatever its origin
  -- says. A refund leaves every already-refunded entry, and its origin, alone.
  --
  -- The enrollment-refund flag is raised for THIS statement only, so the
  -- trigger stamps 'enrollment' on exactly the entries this refund turns.
  IF p_entry_status = 'refunded' THEN
    PERFORM set_config('myk9.entry_refund_origin', 'enrollment', true);
  END IF;

  -- MYK9-1637: an entry a succeeded Stripe order paid for (and Stripe has not refunded)
  -- is paid by card whatever happens to the desk money, so the desk never relabels it.
  UPDATE public.entries
     SET payment_status = p_entry_status,
         updated_at = now()
   WHERE registration_id = p_enrollment_id
     AND NOT private.entry_is_card_paid(id, refund_amount)
     AND NOT (id = ANY (v_covered))
     AND (
       payment_status NOT IN ('refunded', 'waived')
       OR (p_reopen_refunded
           AND p_entry_status <> 'refunded'
           AND payment_status = 'refunded'
           AND refund_origin = 'enrollment'
           AND refund_amount IS NULL
           AND refunded_at IS NULL)
     );

  PERFORM set_config('myk9.entry_refund_origin', '', true);
END;
$$;

REVOKE ALL ON FUNCTION private.cascade_enrollment_entry_payment_status(uuid, text, boolean) FROM PUBLIC;

COMMENT ON FUNCTION private.cascade_enrollment_entry_payment_status(uuid, text, boolean) IS
  'MYK9-773/1637/1961/2725: the entries cascade of a desk payment, refund or Payment Due. Entries take the form''s coarse status, except waived, refunded (reopened only by Payment Due, for entries the form refunded) and card-paid ones; on ''pending'' the paid entries the form''s desk money (paid_amount - refund_amount) covers, oldest first, stay paid.';

-- ---------------------------------------------------------------------------
-- submit_show_entries, from 20261204031700_myk9_2753_waitlist_handler_name.sql (latest
-- definition). Changed: an entry a received payment (p_payment) is for is inserted 'paid'.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_show_entries(p_show_id uuid, p_registration_id uuid, p_entries jsonb, p_submission_id uuid, p_payment_method text, p_payment jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_entry              jsonb;
  v_dog_id             uuid;
  v_class_id           uuid;
  v_handler_name       text;
  v_handler_person_id  uuid;
  v_dog_owner_id       uuid;
  v_caller_person_id   uuid;
  v_exhibitor_profile_id uuid;
  v_client_cents       int;
  v_junior_override    boolean;
  v_priced             record;
  v_submission_source  text;
  v_entry_status       text;

  -- timestamptz, NOT date: `shows.start_date` is a timestamptz stored at
  -- midnight UTC, and assigning it into a `date` casts through the session
  -- TimeZone. The UTC calendar date is the value every other reader of this
  -- column uses, so take it explicitly below instead of inheriting a GUC.
  v_show_start    timestamptz;
  v_server_fee    numeric;
  v_server_cents  int;

  v_show_club_id  uuid;
  v_show_open     timestamptz;
  v_show_close    timestamptz;
  -- MYK9-2675: the wall-clock times, and the two instants they resolve to in
  -- the show's zone (private.show_entry_window).
  v_show_open_time  time;
  v_show_close_time time;
  v_window_opens  timestamptz;
  v_window_closes timestamptz;
  v_show_tz       text;
  v_is_official   boolean;
  v_is_day_of_show boolean;
  v_online_entries boolean;

  v_trial_id      uuid;
  v_class_status  text;
  v_class_name    text;
  v_trial_name    text;
  v_class_running boolean;
  v_class_label   text;
  v_entry_id      uuid;
  v_capacity      record;
  v_entry_pairs   jsonb[] := '{}';
  v_outcomes      jsonb[] := '{}';

  v_result        jsonb;

  -- MYK9-677: the money received with this submission.
  v_created_cents   int := 0;
  v_pay_method      text;
  v_pay_received_on date;

  -- MYK9-1048: this entry's run position (NULL while its class has no order).
  v_run_order     int;

  -- MYK9-1010: the owner's address an AKC entry prints in the catalog.
  v_dog_label     text;
  v_has_owner     boolean;
  v_missing_parts text[];
  v_parts_text    text;
BEGIN
  SELECT s.start_date, s.club_id,
         s.entry_open_date, s.entry_close_date, s.online_entries_enabled,
         s.entry_open_time, s.entry_close_time,
         COALESCE(
           (SELECT t.timezone
              FROM public.trials t
             WHERE t.show_id = s.id
             ORDER BY t.date NULLS LAST, t.id
             LIMIT 1),
           'America/New_York'
         )
  INTO   v_show_start, v_show_club_id,
         v_show_open, v_show_close, v_online_entries,
         v_show_open_time, v_show_close_time, v_show_tz
  FROM   public.shows s
  WHERE  s.id = p_show_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'show % not found', p_show_id
      USING ERRCODE = '22023';
  END IF;

  -- MYK9-642 round 1. `trials.timezone` is plain text with no CHECK, so a bad
  -- value is storable, and `AT TIME ZONE <bad>` raises 22023 rather than
  -- degrading. The COALESCE above only covers NULL. Resolve the zone against
  -- public.timezone_names ONCE, here, so every expression below -- the entry-open
  -- and entry-close guards as well as the day-of rule -- is given a zone Postgres
  -- recognizes. Without it the two sides disagreed about what a malformed zone
  -- means: the client's `getTrialTimezone` (features/registries/helpers.ts)
  -- degrades and reports to Sentry, while this function aborted the whole
  -- submission at the desk.
  --
  -- The two are now closer but NOT identical, deliberately recorded rather than
  -- over-claimed: this match is case-sensitive and exact, while `AT TIME ZONE`
  -- and the client's `Intl.DateTimeFormat` both accept a differently-cased name
  -- (and `AT TIME ZONE` also accepts abbreviations like 'EDT'). So a stored
  -- 'america/chicago' would work before this line and falls back after it. No
  -- live row is affected -- `public.trials.timezone` holds only 'America/Chicago'
  -- (13) and 'America/New_York' (6), both exact -- and an exact IANA name is the
  -- only thing the app ever writes. Widen to `lower(n.name) = lower(v_show_tz)`
  -- if that ever stops being true.
  v_show_tz := COALESCE(
    (SELECT n.name FROM public.timezone_names n WHERE n.name = v_show_tz),
    'America/New_York'
  );

  v_is_official := (
    public.is_site_admin()
    OR public.is_show_secretary(p_show_id)
    OR public.is_show_club_admin(p_show_id)
  );

  -- MYK9-2520: money the desk says it already has is recorded only by a caller who may record
  -- money on this show. Anyone else is told so in plain words, before the ownership check and
  -- before anything is written, instead of a developer message (or, for a show official without
  -- the secretary role, money recorded where the ledger would refuse it). A client fee that is
  -- missing counts as above zero; one that understates the server's price is refused in the loop.
  IF (
       p_payment IS NOT NULL
       OR (
         p_payment_method IN ('secretary_paid', 'group_payment')
         AND EXISTS (
           SELECT 1
             FROM jsonb_array_elements(p_entries) e
            WHERE COALESCE((e->>'client_fee_cents')::int, 1) > 0
         )
       )
     )
     AND NOT private.can_record_show_payment(p_show_id) THEN
    RAISE EXCEPTION 'You can''t record a payment for this club''s show.'
      USING ERRCODE = '42501', HINT = 'desk_payment_not_allowed';
  END IF;

  SELECT p.id INTO v_caller_person_id
  FROM public.people p
  WHERE p.auth_user_id = auth.uid();

  SELECT ep.id
  INTO v_exhibitor_profile_id
  FROM public.enrollments en
  JOIN public.exhibitor_profiles ep ON ep.person_id = en.handler_id
  WHERE en.id = p_registration_id
    AND en.show_id = p_show_id
    AND (v_is_official OR en.handler_id = v_caller_person_id)
  LIMIT 1;

  IF NOT v_is_official AND v_exhibitor_profile_id IS NULL THEN
    RAISE EXCEPTION 'registration % does not belong to the caller', p_registration_id
      USING ERRCODE = '42501';
  END IF;

  -- MYK9-677 (Codex round 10). The check above ties the enrollment to this show
  -- only for an exhibitor; an official of show A could pass an enrollment of
  -- show B and have A's entries (and, with p_payment, money) written onto it.
  -- Every write below touches this enrollment, so it must be THIS show's, for
  -- everyone. Locked here, before any write, so it cannot move under us.
  IF p_registration_id IS NOT NULL THEN
    PERFORM 1 FROM public.enrollments en
     WHERE en.id = p_registration_id AND en.show_id = p_show_id
       FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'registration % is not an enrollment on show %', p_registration_id, p_show_id
        USING ERRCODE = '42501';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('entrysubmission:' || p_submission_id::text));

  SELECT es.result INTO v_result
  FROM public.entry_submissions es
  WHERE es.id = p_submission_id;

  IF FOUND THEN
    IF v_result->>'registration_id' IS DISTINCT FROM p_registration_id::text THEN
      RAISE EXCEPTION 'submission % belongs to another registration', p_submission_id
        USING ERRCODE = '42501';
    END IF;
    RETURN v_result;
  END IF;

  -- MYK9-2675: exhibitors are held to the opening and closing MOMENTS, not the
  -- calendar days (docs/plan-entry-window-times.md section 2): the wall-clock
  -- time on the stored day in the show's zone, resolved to an instant. A
  -- displayed 5:00 PM close accepts through 17:00:59 and refuses from 17:01:00.
  -- With the backfilled 00:00 / 23:59 this is the old whole-day rule exactly.
  -- Officials stay exempt. The day-of rule below deliberately keeps the
  -- calendar-day reading (owner decision D1 (b), 2026-12-01).
  SELECT w.opens_at, w.closes_at
    INTO v_window_opens, v_window_closes
    FROM private.show_entry_window(
           p_show_id, v_show_open, v_show_open_time, v_show_close, v_show_close_time) w;

  IF NOT v_is_official
     AND v_window_opens IS NOT NULL
     AND now() < v_window_opens THEN
    RAISE EXCEPTION 'entry period has not opened for show %', p_show_id
      USING ERRCODE = '42501';
  END IF;

  IF NOT v_is_official
     AND v_window_closes IS NOT NULL
     AND now() >= v_window_closes THEN
    RAISE EXCEPTION 'entry period has closed for show %', p_show_id
      USING ERRCODE = '42501';
  END IF;

  -- MYK9-979: a show with online entries off takes no exhibitor (self-service)
  -- entries at all; exhibitors mail theirs in. Officials (site admin, show
  -- secretary, club admin) are exempt on the same v_is_official predicate as
  -- the window guards above, so mail-in and show-desk entry keep working.
  -- IS NOT TRUE: fail closed on anything but an explicit true.
  IF NOT v_is_official AND v_online_entries IS NOT TRUE THEN
    RAISE EXCEPTION 'online entries are not open for show %', p_show_id
      USING ERRCODE = '42501';
  END IF;

  IF p_payment_method IN ('waived', 'secretary_paid', 'group_payment') AND NOT v_is_official THEN
    RAISE EXCEPTION 'unauthorized payment method: % requires secretary or admin role', p_payment_method
      USING ERRCODE = '42501';
  END IF;

  -- MYK9-677: money already received, recorded in the payments ledger in THIS
  -- transaction, so entries and payment commit or fail together. The record
  -- predicate is the ledger's own (restated: SECURITY DEFINER drops RLS), and
  -- the method must be the one the entries are written with.
  IF p_payment IS NOT NULL THEN
    IF NOT private.can_record_show_payment(p_show_id) THEN
      RAISE EXCEPTION 'not authorized to record payments for show %', p_show_id
        USING ERRCODE = '42501';
    END IF;
    v_pay_method := p_payment->>'method';
    IF v_pay_method IS NULL OR v_pay_method NOT IN ('cash', 'check')
       OR v_pay_method IS DISTINCT FROM p_payment_method THEN
      RAISE EXCEPTION 'a received payment is cash or check, matching the entries (got %, entries %)',
        v_pay_method, p_payment_method USING ERRCODE = '22023';
    END IF;
    IF p_registration_id IS NULL THEN
      RAISE EXCEPTION 'a received payment needs an enrollment' USING ERRCODE = '22023';
    END IF;
    v_pay_received_on := NULLIF(p_payment->>'received_on', '')::date;
  END IF;

  -- MYK9-642. ONE rule, evaluated once per submission so every entry in the
  -- same call lands in the same registry bucket even if the clock crosses
  -- midnight mid-loop. See the header for the rulebook citations and for why
  -- this is the entry-close deadline rather than the fee's old start-date test.
  --
  -- Placed HERE, after the replay short-circuit, so a submission that was
  -- already recorded returns its cached result without re-deriving anything.
  -- It is deliberately NOT relied on for timezone safety: the entry-open and
  -- entry-close guards above are `NOT v_is_official`-gated, so for an official
  -- this would be the FIRST `AT TIME ZONE v_show_tz` in the function and moving
  -- it below them buys nothing. The zone is validated against public.timezone_names
  -- where it is read instead, which is what actually makes a bad value safe --
  -- for the exhibitor guards too, which never had that protection.
  v_is_day_of_show := (
    (
      v_show_close IS NOT NULL
      AND (now() AT TIME ZONE v_show_tz)::date > (v_show_close AT TIME ZONE 'UTC')::date
    )
    OR (
      v_show_start IS NOT NULL
      AND (now() AT TIME ZONE v_show_tz)::date >= (v_show_start AT TIME ZONE 'UTC')::date
    )
  );

  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_entries)
  LOOP
    v_dog_id       := (v_entry->>'dog_id')::uuid;
    v_class_id     := (v_entry->>'class_id')::uuid;
    v_handler_name := v_entry->>'handler_name';
    v_handler_person_id := NULLIF(v_entry->>'handler_id', '')::uuid;
    v_client_cents := (v_entry->>'client_fee_cents')::int;
    -- MYK9-878: optional, default false, so older clients behave as before.
    -- Only a show secretary / site admin may set it (private.price_entry_fee
    -- raises 42501 for anyone else).
    v_junior_override := COALESCE((v_entry->>'junior_fee_override')::boolean, false);
    v_submission_source := COALESCE(
      NULLIF(v_entry->>'submission_source', ''),
      CASE WHEN v_is_official THEN 'organizer' ELSE 'self_service' END
    );

    IF v_submission_source NOT IN ('self_service', 'organizer', 'show_desk') THEN
      RAISE EXCEPTION 'invalid submission source: %', v_submission_source
        USING ERRCODE = '22023';
    END IF;

    IF v_submission_source IN ('organizer', 'show_desk') AND NOT v_is_official THEN
      RAISE EXCEPTION 'submission source % requires a show official', v_submission_source
        USING ERRCODE = '42501';
    END IF;

    IF v_handler_person_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.people p WHERE p.id = v_handler_person_id
    ) THEN
      RAISE EXCEPTION 'handler % not found', v_handler_person_id
        USING ERRCODE = '22023';
    END IF;

    IF NOT v_is_official AND v_handler_person_id IS NOT NULL AND NOT EXISTS (
      SELECT 1
      FROM public.dogs d
      WHERE d.id = v_dog_id
        AND v_handler_person_id IN (d.owner_id, d.co_owner_id)
    ) THEN
      RAISE EXCEPTION 'caller cannot assign handler % for dog %', v_handler_person_id, v_dog_id
        USING ERRCODE = '42501';
    END IF;

    -- MYK9-824: a typed handler with no person match must never fall back to
    -- whoever is AT THE KEYBOARD. For a show official taking a mail-in or desk
    -- entry on someone else's behalf, that is staff, not a party to the entry
    -- -- defaulting to them silently reattributed the dog to the secretary
    -- (MYK9-819 dress rehearsal). Default to the dog's OWNER instead, which is
    -- also NULL-safe: `dogs.owner_id` is nullable, and a dog with no owner on
    -- file simply leaves `entries.handler_id` unset, which is what the
    -- acceptance criteria (and MYK9-665's decision to leave `handler_id` alone
    -- rather than invent a person) both call for.
    --
    -- The non-official branch is UNCHANGED: an exhibitor submitting their own
    -- entry with no explicit handler already has `v_caller_person_id` proven
    -- to equal the dog's owner by the ownership guard a few lines below, so
    -- this fallback was never the bug for that caller.
    IF v_handler_person_id IS NULL THEN
      IF v_is_official THEN
        SELECT d.owner_id INTO v_dog_owner_id FROM public.dogs d WHERE d.id = v_dog_id;
        v_handler_person_id := v_dog_owner_id;
      ELSE
        v_handler_person_id := v_caller_person_id;
      END IF;
    END IF;

    -- MYK9-841: staff keying an entry ON BEHALF of someone else is the
    -- reviewer, so the entry is accepted here instead of landing in her own
    -- review lane. Decided from v_is_official (the same caller-manages-the-
    -- show check every other staff-only branch above uses) plus dog
    -- OWNERSHIP -- not the resolved handler. A secretary can key HER OWN
    -- dog with an alternate handler as the handler_id (e.g. entering a dog
    -- she shows for someone else on paper); that is still her own entry,
    -- not one she is reviewing for someone else, so comparing
    -- v_handler_person_id to v_caller_person_id wrongly auto-accepted it.
    -- "Own" is dogs.owner_id = v_caller_person_id, the SAME rule the
    -- self-service authorization check below this loop uses (there via a
    -- people/auth.uid() join to the same owner_id column) -- deliberately
    -- NOT co_owner_id (Codex round 2, P1: an earlier revision of this
    -- classification counted co-owners too, so the two ownership rules in
    -- this function disagreed about what "own dog" means):
    --   - v_is_official = false                          -> exhibitor
    --     self-entry, unchanged ('submitted').
    --   - v_is_official = true, caller owns the dog       -> staff entering
    --     THEIR OWN dog, unchanged ('submitted') -- she is not reviewing
    --     herself, whoever the handler is.
    --   - v_is_official = true, caller does not own the
    --     dog                                             -> on-behalf-of,
    --     auto-accepted ('confirmed').
    -- Never derived from any client-supplied field.
    v_entry_status := CASE
      WHEN v_is_official AND NOT EXISTS (
        SELECT 1 FROM public.dogs d
        WHERE d.id = v_dog_id
          AND d.owner_id = v_caller_person_id
      )
        THEN 'confirmed'
      ELSE 'submitted'
    END;

    IF NOT v_is_official AND NOT EXISTS (
      SELECT 1
      FROM public.dogs d
      JOIN public.people p ON p.id = d.owner_id
      WHERE d.id = v_dog_id
        AND p.auth_user_id = auth.uid()
    ) THEN
      RAISE EXCEPTION 'caller does not own dog %', v_dog_id
        USING ERRCODE = '42501';
    END IF;

    SELECT t.id, c.status, c.name, t.name
    INTO   v_trial_id, v_class_status, v_class_name, v_trial_name
    FROM   public.classes c
    JOIN   public.trials t ON t.id = c.trial_id
    WHERE  c.id = v_class_id
      AND  t.show_id = p_show_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'class % does not belong to show %', v_class_id, p_show_id
        USING ERRCODE = '22023';
    END IF;

    -- MYK9-516. Entry close is a DATE guard (entry_close_date, above). A class's
    -- own status is a separate axis: on show day the judge starts running a
    -- class and its status moves to 'in_progress', then 'completed', while the
    -- close date may still be days away. Without this the wizard could commit an
    -- entry into a ring that is already running -- a refund and a secretary
    -- phone call, on the money path.
    --
    -- Officials are exempt, on the same v_is_official predicate the entry-open,
    -- entry-close and payment-method guards already use: a secretary taking a
    -- gate entry for a class in the ring is the normal late-entry case. (Product
    -- rule assumed pending Richard's confirmation -- recorded on MYK9-516.)
    --
    -- ERRCODE 42501 matches the sibling non-official guards in this function, so
    -- PostgREST answers 403 and the RAISE message -- not a generic one -- is
    -- what the wizard shows: `submitShowEntries` wraps the PostgREST error with
    -- `createDatabaseError`, which keeps `message`, and `submitPaymentStep`
    -- toasts `getErrorMessage(error)`. The message is therefore exhibitor-facing
    -- prose, deliberately, and is asserted verbatim by
    -- supabase/tests/submit_entries_started_class_test.sql.
    -- Which class, in words. One stale cart line otherwise fails the whole
    -- submission with a message naming nothing, and the exhibitor has to guess
    -- which of five chips to remove.
    v_class_label := COALESCE(NULLIF(v_class_name, ''), 'This class')
      || COALESCE(' (' || NULLIF(v_trial_name, '') || ')', '');

    -- `classes.status` LAGS. `refresh_class_scoring_state` writes 'in_progress'
    -- only once the first score lands, so from the moment dogs are in the ring
    -- until somebody scores one the column still reads 'upcoming' -- the exact
    -- window an exhibitor is most likely to be entering a class being judged.
    -- Ringside never trusts the column alone either (`getEffectiveClassStatus`
    -- derives it from `is_in_ring` and scoring state), so neither does this.
    --
    -- The scored predicate is `is_scored = true`, copied from the LATEST
    -- definition of public.refresh_class_scoring_state
    -- (20260904160000_exclude_absent_entries_from_class_rollup.sql), not invented
    -- here: two notions of "this class has been scored" would drift.
    SELECT EXISTS (
      SELECT 1
      FROM   public.entries e
      WHERE  e.class_id = v_class_id
        AND  e.deleted_at IS NULL
        AND  (e.is_in_ring IS TRUE OR e.is_scored IS TRUE)
    )
    INTO v_class_running;

    -- No NOT v_is_official here, deliberately. A cancelled class is not running
    -- late, it is not happening: no ring, no judge, no paperwork. The official
    -- carve-out below exists for a desk entry into a class that IS running and
    -- has nothing to offer here, so nobody may buy an entry into a cancelled
    -- class. (Assumed product rule, recorded on MYK9-516 with the other one.)
    IF v_class_status = 'cancelled' THEN
      RAISE EXCEPTION 'This class was cancelled, so it can no longer be entered: %', v_class_label
        USING ERRCODE = '42501';
    END IF;

    IF NOT v_is_official AND (v_class_status = 'in_progress' OR v_class_running) THEN
      RAISE EXCEPTION 'This class has already started, so it can no longer be entered online. Contact the show secretary about a late entry: %', v_class_label
        USING ERRCODE = '42501';
    END IF;

    IF NOT v_is_official AND v_class_status = 'completed' THEN
      RAISE EXCEPTION 'This class has finished, so it can no longer be entered: %', v_class_label
        USING ERRCODE = '42501';
    END IF;

    -- MYK9-1010 (header §1-§4): an AKC class needs the owner's full address.
    -- Resolved per trial, a blank registry being AKC, as the registration
    -- trigger and the client's getTrialRegistry resolve it.
    IF (
      SELECT coalesce(nullif(btrim(t.registry_id), ''), 'AKC')
      FROM public.trials t
      WHERE t.id = v_trial_id
    ) = 'AKC' THEN
      SELECT coalesce(nullif(btrim(d.call_name), ''), nullif(btrim(d.name), ''), 'This dog'),
             p.id IS NOT NULL,
             array_remove(ARRAY[
               CASE WHEN btrim(coalesce(p.street_address, '')) = '' THEN 'street address' END,
               CASE WHEN btrim(coalesce(p.city, '')) = '' THEN 'city' END,
               CASE WHEN btrim(coalesce(p.state, '')) = '' THEN 'state or province' END,
               CASE WHEN btrim(coalesce(p.zip_code, '')) = '' THEN 'ZIP or postal code' END
             ], NULL)
      INTO   v_dog_label, v_has_owner, v_missing_parts
      FROM   public.dogs d
      LEFT JOIN public.people p ON p.id = d.owner_id
      WHERE  d.id = v_dog_id;

      IF FOUND AND NOT v_has_owner THEN
        RAISE EXCEPTION '% has no owner on file. AKC prints the owner''s name and address in the marked catalog, so add the owner before entering an AKC trial.', v_dog_label
          USING ERRCODE = '23514', HINT = 'owner_address_required';
      END IF;

      IF FOUND AND cardinality(v_missing_parts) > 0 THEN
        -- "a", "a and b", "a, b and c" -- the client's formatPartList.
        v_parts_text := CASE
          WHEN cardinality(v_missing_parts) = 1 THEN v_missing_parts[1]
          ELSE array_to_string(v_missing_parts[1:cardinality(v_missing_parts) - 1], ', ')
               || ' and ' || v_missing_parts[cardinality(v_missing_parts)]
        END;
        RAISE EXCEPTION 'Add the owner''s % to enter % in an AKC trial. AKC prints the owner''s address in the marked catalog.', v_parts_text, v_dog_label
          USING ERRCODE = '23514', HINT = 'owner_address_required';
      END IF;
    END IF;

    -- MYK9-878: the fee comes from the ONE pricing function (the day-of /
    -- pre-entry / class fee chain that used to live here moved into it
    -- verbatim, with its comments). It also decides whether this entry is
    -- charged the show's junior handler fee; see the header.
    SELECT * INTO v_priced
      FROM private.price_entry_fee(
        p_show_id, v_class_id, v_is_day_of_show, v_junior_override
      );
    v_server_fee := v_priced.fee;

    v_server_cents := ROUND(v_server_fee * 100)::int;
    IF v_client_cents IS NOT NULL AND v_client_cents < v_server_cents THEN
      RAISE EXCEPTION 'fee mismatch: client sent % cents, server requires % cents',
        v_client_cents, v_server_cents
        USING ERRCODE = '22023';
    END IF;

    SELECT *
    INTO v_capacity
    FROM public.evaluate_entry_capacity(
      v_class_id,
      v_dog_id,
      v_exhibitor_profile_id,
      v_handler_person_id,
      v_submission_source,
      v_is_official,
      -- MYK9-2753: a line the full class waitlists keeps the typed handler name.
      v_handler_name
    );

    IF v_capacity.outcome = 'waitlisted' THEN
      v_outcomes := array_append(v_outcomes, jsonb_build_object(
        'dog_id', v_dog_id,
        'class_id', v_class_id,
        'outcome', 'waitlisted',
        'entry_id', NULL,
        'waitlist_entry_id', v_capacity.waitlist_entry_id,
        'waitlist_position', v_capacity.waitlist_position,
        'fee_cents', 0,
        'capacity_override', false,
        'denial_reason', NULL
      ));
      CONTINUE;
    END IF;

    IF v_capacity.outcome = 'denied' THEN
      v_outcomes := array_append(v_outcomes, jsonb_build_object(
        'dog_id', v_dog_id,
        'class_id', v_class_id,
        'outcome', 'denied',
        'entry_id', NULL,
        'waitlist_entry_id', NULL,
        'waitlist_position', NULL,
        'fee_cents', 0,
        'capacity_override', false,
        'denial_reason', v_capacity.denial_reason
      ));
      CONTINUE;
    END IF;

    -- MYK9-1048: an entry into a class that already has a run order joins the
    -- END of that order, as the offline late-entry writer does (#2815). A class
    -- with no order yet stays unset. Computed here, after the capacity decision,
    -- so a waitlisted or denied line consumes no position; and computed per
    -- line, so a second dog into the same class in this submission sees the
    -- first one's row (same transaction) and takes the next position.
    v_run_order := private.next_entry_run_order(v_class_id);

    INSERT INTO public.entries (
      show_id,
      trial_id,
      class_id,
      dog_id,
      handler,
      handler_id,
      entry_fee,
      entry_status,
      payment_status,
      payment_method,
      submitted_at,
      registration_id,
      capacity_override,
      is_day_of_show,
      junior_fee_override_by,
      run_order
    )
    VALUES (
      p_show_id,
      v_trial_id,
      v_class_id,
      v_dog_id,
      v_handler_name,
      v_handler_person_id,
      v_server_fee,
      v_entry_status,
      CASE
        WHEN p_payment_method IN ('secretary_paid', 'group_payment') THEN 'paid'
        WHEN p_payment_method IN ('waived') THEN 'waived'
        -- MYK9-2725: the money received with this submission is exactly these entries'
        -- fees (recorded below through the ledger core, in this transaction), so they are
        -- paid, and the core's cascade keeps them paid on a form that still owes.
        WHEN p_payment IS NOT NULL THEN 'paid'
        ELSE 'pending'
      END,
      p_payment_method,
      now(),
      p_registration_id,
      COALESCE(v_capacity.capacity_override, false),
      v_is_day_of_show,
      CASE WHEN v_junior_override AND v_priced.junior_fee_applied THEN v_caller_person_id END,
      v_run_order
    )
    RETURNING id INTO v_entry_id;
    v_created_cents := v_created_cents + v_server_cents;

    v_entry_pairs := array_append(v_entry_pairs,
      jsonb_build_object('entry_id', v_entry_id, 'dog_id', v_dog_id));
    v_outcomes := array_append(v_outcomes, jsonb_build_object(
      'dog_id', v_dog_id,
      'class_id', v_class_id,
      'outcome', 'created',
      'entry_id', v_entry_id,
      'waitlist_entry_id', NULL,
      'waitlist_position', NULL,
      'fee_cents', v_server_cents,
      'junior_fee_applied', v_priced.junior_fee_applied,
      'capacity_override', COALESCE(v_capacity.capacity_override, false),
      'denial_reason', NULL
    ));
  END LOOP;

  -- MYK9-1634: the form's total is the database's. trg_entries_refresh_enrollment_total
  -- recomputed it as each entry above was inserted (waived entries never count) and
  -- reopened a settled form the add-on left owing. What is left is the submission's own
  -- status, decided here in the same transaction instead of a second client write.
  IF p_registration_id IS NOT NULL AND cardinality(v_entry_pairs) > 0 THEN
    IF p_payment IS NOT NULL THEN
      -- MYK9-677: the created entries' server fees are the amount received. The ledger
      -- core records the payment and moves paid_amount and payment_status once. Keyed on
      -- the submission id, so the replay branch above (which returns the stored result
      -- before reaching this) and a direct retry of the key can never record it twice.
      IF v_created_cents > 0 THEN
        UPDATE public.enrollments
           SET payment_method = v_pay_method,
               updated_at = now()
         WHERE id = p_registration_id;

        -- MYK9-2725: the payment is for the entries just created, so the core's cascade
        -- covers them first (for this call only).
        PERFORM set_config('myk9.cascade_reserved_entry_ids',
          (SELECT string_agg(pair->>'entry_id', ',') FROM unnest(v_entry_pairs) AS pair), true);
        PERFORM private.record_enrollment_payment_core(
          p_registration_id, 'payment', v_created_cents / 100.0, v_pay_method, v_pay_received_on,
          NULLIF(btrim(p_payment->>'reference'), ''), NULL, p_submission_id
        );
        PERFORM set_config('myk9.cascade_reserved_entry_ids', '', true);
      END IF;
    ELSIF p_payment_method IN ('secretary_paid', 'group_payment') THEN
      -- Paid outside the desk ledger (the entries above went in as 'paid'): the form
      -- records the money, and is paid once the money received (desk and card) covers what it owes.
      UPDATE public.enrollments en
         SET paid_amount = COALESCE(en.paid_amount, 0) + v_created_cents / 100.0,
             payment_status = CASE
               WHEN (COALESCE(en.paid_amount, 0) + v_created_cents / 100.0
                     - COALESCE(en.refund_amount, 0)) * 100 + en.card_covered_cents
                    >= COALESCE(en.total_amount, 0)
               THEN 'paid'
               ELSE 'pending'
             END,
             payment_method = p_payment_method,
             updated_at = now()
       WHERE en.id = p_registration_id;
    ELSIF p_payment_method = 'waived' THEN
      -- A form that owes nothing and holds nothing is waived. A waived add-on onto a form
      -- with money or fees is money-neutral: nothing about the form changes.
      UPDATE public.enrollments en
         SET payment_status = 'waived',
             payment_method = 'waived',
             updated_at = now()
       WHERE en.id = p_registration_id
         AND en.payment_status = 'pending'
         AND COALESCE(en.total_amount, 0) = 0
         AND COALESCE(en.paid_amount, 0) - COALESCE(en.refund_amount, 0) = 0;
    ELSIF p_payment_method IS NOT NULL THEN
      -- How the exhibitor will pay, recorded while the form still owes. A settled form's
      -- method says how its money arrived and is not relabelled. MYK9-2149: an add-on onto a
      -- form that holds money is submitted with no method at all (no money changed hands, so
      -- no channel is named); it leaves the form's recorded method as it is.
      UPDATE public.enrollments en
         SET payment_method = p_payment_method,
             updated_at = now()
       WHERE en.id = p_registration_id
         AND en.payment_status = 'pending'
         AND en.payment_method IS DISTINCT FROM p_payment_method;
    END IF;
  END IF;

  v_result := jsonb_build_object(
    'entries', to_jsonb(v_entry_pairs),
    'outcomes', to_jsonb(v_outcomes),
    'registration_id', p_registration_id,
    'submission_id', p_submission_id
  );

  INSERT INTO public.entry_submissions (id, result)
  VALUES (p_submission_id, v_result);

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_show_entries(uuid, uuid, jsonb, uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_show_entries(uuid, uuid, jsonb, uuid, text, jsonb) TO authenticated, service_role;

-- Backfill (see the header): every pending form's paid desk entries follow the new rule once.
DO $$
DECLARE
  v_form uuid;
BEGIN
  FOR v_form IN
    SELECT en.id FROM public.enrollments en WHERE en.payment_status = 'pending'
  LOOP
    PERFORM private.cascade_enrollment_entry_payment_status(v_form, 'pending');
  END LOOP;
END;
$$;
