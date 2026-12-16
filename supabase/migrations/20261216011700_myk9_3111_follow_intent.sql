-- MYK9-3111 (round 3, owner choice 2026-12-16): the exhibitor's pre-ticked "Follow this club" box is honoured by
-- the SERVER, once an entry of hers really exists. The client only records her tick (or untick) for the show
-- before she submits; it never follows on its own. This removes every client timing gap review kept finding:
-- a refused or conflicted checkout files no entry, so nothing follows; a card payer who leaves for Stripe loses
-- nothing, because the follow happens when the service role files the paid entry.
--
--   * public.club_follow_intents    one row per (account, show): "she ticked the box for this show"
--   * public.record_club_follow_intent(show, follow)   records or clears her tick (signed-in, not Ringside)
--   * private.apply_club_follow_intent(show, dog)      consumes the intent when an entry, a wait-list row or a draw
--                                                      request exists for a dog she owns or co-owns; never raises
--   * AFTER INSERT triggers on entries, waitlist_entries and entry_draw_requests call it
-- An intent older than 6 hours is ignored (long enough to finish a checkout and pay, short enough that an abandoned
-- one cannot attach to a later entry), and it is spent only by an entry filed by HER (a signed-in submitter who is
-- someone else, such as a secretary or a co-owner, leaves it alone) or by the service role (card fulfilment). A club that turned following off, or an account at the 200-follow cap,
-- follows nothing. No foreign keys, so the show delete manifest is untouched.
-- Rollback: DROP the three triggers and their functions, record_club_follow_intent and apply_club_follow_intent,
--           then DROP TABLE public.club_follow_intents.

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TABLE public.club_follow_intents (
  auth_user_id uuid NOT NULL,
  show_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (auth_user_id, show_id)
);
COMMENT ON TABLE public.club_follow_intents IS
  'MYK9-3111: an exhibitor ticked "Follow this club" for a show. Consumed by the first entry, wait-list row or draw request she (or the service role, for a paid card cart) files for one of her dogs in that show; ignored after 6 hours. Written only by record_club_follow_intent and the entry triggers.';
CREATE INDEX club_follow_intents_show_idx ON public.club_follow_intents (show_id);

ALTER TABLE public.club_follow_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_follow_intents FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.club_follow_intents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.club_follow_intents TO service_role;
CREATE POLICY club_follow_intents_deny_all ON public.club_follow_intents
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

INSERT INTO private.person_merge_column_map (table_name, column_name, refers_to, rule, note) VALUES
  ('club_follow_intents', 'auth_user_id', 'sign_in', 'stays', 'a short-lived tick that belongs to the sign-in that made it')
ON CONFLICT (table_name, column_name) DO NOTHING;

CREATE FUNCTION public.record_club_follow_intent(p_show_id uuid, p_follow boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL OR COALESCE(((SELECT auth.jwt()) ->> 'is_anonymous')::boolean, false) THEN
    RAISE EXCEPTION 'Sign in to follow a club.' USING ERRCODE = '42501';
  END IF;
  IF p_show_id IS NULL OR p_follow IS NULL THEN
    RAISE EXCEPTION 'Choose a show and on or off.' USING ERRCODE = '22023';
  END IF;

  -- Her own old ticks never pile up.
  DELETE FROM public.club_follow_intents i
   WHERE i.auth_user_id = v_uid AND i.created_at < now() - interval '6 hours';

  IF NOT p_follow THEN
    DELETE FROM public.club_follow_intents i WHERE i.auth_user_id = v_uid AND i.show_id = p_show_id;
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.shows s WHERE s.id = p_show_id) THEN
    RETURN;
  END IF;
  INSERT INTO public.club_follow_intents (auth_user_id, show_id) VALUES (v_uid, p_show_id)
  ON CONFLICT (auth_user_id, show_id) DO UPDATE SET created_at = now();
END;
$$;
REVOKE ALL ON FUNCTION public.record_club_follow_intent(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_club_follow_intent(uuid, boolean) TO authenticated, service_role;

CREATE FUNCTION private.apply_club_follow_intent(p_show_id uuid, p_dog_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  r record;
BEGIN
  IF p_show_id IS NULL OR p_dog_id IS NULL THEN
    RETURN;
  END IF;
  -- The common case, no tick for this show, costs one index probe.
  IF NOT EXISTS (SELECT 1 FROM public.club_follow_intents i WHERE i.show_id = p_show_id) THEN
    RETURN;
  END IF;
  BEGIN
    FOR r IN
      DELETE FROM public.club_follow_intents i
       USING public.dogs d, public.people p
       WHERE i.show_id = p_show_id
         AND d.id = p_dog_id
         AND p.id IN (d.owner_id, d.co_owner_id)
         AND p.auth_user_id = i.auth_user_id
         AND (
           auth.uid() = i.auth_user_id
           -- Card fulfilment has no signed-in user. Then only the account whose
           -- cart is being fulfilled right now for this dog (an earlier paid cart does not count) spends its tick,
           -- never a co-owner's tick who abandoned their own checkout.
           OR (auth.uid() IS NULL AND EXISTS (
                 SELECT 1
                   FROM public.entry_carts ec
                   JOIN public.exhibitor_profiles ep ON ep.id = ec.exhibitor_id
                   JOIN public.entry_cart_items eci ON eci.cart_id = ec.id
                  WHERE ep.auth_user_id = i.auth_user_id
                    AND ec.show_id = p_show_id
                    AND ec.status = 'fulfilling'
                    AND eci.dog_id = p_dog_id))
         )
      RETURNING i.auth_user_id, i.created_at
    LOOP
      CONTINUE WHEN r.created_at < now() - interval '6 hours';
      INSERT INTO public.club_follows (auth_user_id, club_id)
      SELECT r.auth_user_id, s.club_id
        FROM public.shows s
        JOIN public.club_follow_settings st ON st.club_id = s.club_id AND st.enabled
        JOIN public.clubs c ON c.id = s.club_id AND c.deleted_at IS NULL
       WHERE s.id = p_show_id
         AND (SELECT count(*) FROM public.club_follows f WHERE f.auth_user_id = r.auth_user_id) < 200
      ON CONFLICT (auth_user_id, club_id) DO NOTHING;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    -- A nicety must never stop an entry from being filed.
    NULL;
  END;
END;
$$;
REVOKE ALL ON FUNCTION private.apply_club_follow_intent(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.apply_club_follow_intent(uuid, uuid) TO service_role;

CREATE FUNCTION private.entries_apply_club_follow_intent()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.apply_club_follow_intent(
    COALESCE(NEW.show_id, (SELECT t.show_id FROM public.trials t WHERE t.id = NEW.trial_id)),
    NEW.dog_id);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.entries_apply_club_follow_intent() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.waitlist_apply_club_follow_intent()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.apply_club_follow_intent(
    (SELECT t.show_id FROM public.classes c JOIN public.trials t ON t.id = c.trial_id WHERE c.id = NEW.class_id),
    NEW.dog_id);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.waitlist_apply_club_follow_intent() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.draw_request_apply_club_follow_intent()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.apply_club_follow_intent(NEW.show_id, NEW.dog_id);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.draw_request_apply_club_follow_intent() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER entries_apply_club_follow_intent
  AFTER INSERT ON public.entries
  FOR EACH ROW EXECUTE FUNCTION private.entries_apply_club_follow_intent();
CREATE TRIGGER waitlist_entries_apply_club_follow_intent
  AFTER INSERT ON public.waitlist_entries
  FOR EACH ROW EXECUTE FUNCTION private.waitlist_apply_club_follow_intent();
CREATE TRIGGER entry_draw_requests_apply_club_follow_intent
  AFTER INSERT ON public.entry_draw_requests
  FOR EACH ROW EXECUTE FUNCTION private.draw_request_apply_club_follow_intent();

COMMIT;
