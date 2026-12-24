-- MYK9-3435: a role on a club myK9Show has not approved sets up that club and its draft
-- shows, and nothing else (owner decision, Richard, 2026-12-23: "Set up club and drafts only").
--
-- * The "any club" forms of is_trial_secretary() / is_club_admin() / has_role() /
--   is_any_secretary() count only approved clubs. Their club-scoped forms are unchanged, so a
--   founder still runs her own draft show. is_show_manager(), is_show_secretary() and every
--   policy and function that calls a no-club form follow.
-- * may_write_for_person(person) is the one rule for writing a shared record against a person.
-- * Looking an account up by email waits for approval.
--
-- Function bodies are copied from the latest migration that defines each one; the changes are
-- the blocks tagged MYK9-3435. Outside mail is gated in the edge functions.

BEGIN;

CREATE OR REPLACE FUNCTION private.club_is_approved(p_club_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.clubs c
    WHERE c.id = p_club_id
      AND c.deleted_at IS NULL
      AND c.authorized_at IS NOT NULL
  );
$$;

COMMENT ON FUNCTION private.club_is_approved(uuid) IS
  'MYK9-3435: true for a live club myK9Show has approved. Called only from SECURITY DEFINER code.';

REVOKE ALL ON FUNCTION private.club_is_approved(uuid) FROM PUBLIC, anon, authenticated;


-- Approved staff (or a site admin) write for anyone. Anyone writes for herself. Staff of a club
-- still waiting write for people they typed in who have no account yet (MYK9-3411 read-back).
CREATE OR REPLACE FUNCTION public.may_write_for_person(p_person_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(
    public.can_read_dog_directory()
    OR public.is_platform_admin()
    OR p_person_id = public.get_my_person_id()
    OR (
      public.holds_staff_role()
      AND EXISTS (
        SELECT 1 FROM public.people p
        WHERE p.id = p_person_id
          AND p.deleted_at IS NULL
          AND p.auth_user_id IS NULL
          AND p.created_by = auth.uid()
      )
    ),
    false
  );
$$;

COMMENT ON FUNCTION public.may_write_for_person(uuid) IS
  'MYK9-3435: may the caller add or move a dog under this person, or fill their address?';

REVOKE ALL ON FUNCTION public.may_write_for_person(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.may_write_for_person(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_trial_secretary(check_club_id uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.auth_user_id = auth.uid()
      AND r.name IN ('secretary', 'trial_secretary')
      AND ur.is_active = true
      AND ur.show_id IS NULL
      AND (check_club_id IS NULL OR ur.club_id = check_club_id)
      -- MYK9-3435: "any club" means any approved club.
      AND (check_club_id IS NOT NULL OR private.club_is_approved(ur.club_id))
      AND (ur.expires_at IS NULL OR ur.expires_at > NOW())
  );
$$;

CREATE OR REPLACE FUNCTION public.is_club_admin(check_club_id UUID DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.auth_user_id = auth.uid()
      AND r.name = 'club_admin'
      AND ur.is_active = true
      AND (check_club_id IS NULL OR ur.club_id = check_club_id)
      -- MYK9-3435: "any club" means any approved club.
      AND (check_club_id IS NOT NULL OR private.club_is_approved(ur.club_id))
      AND (ur.expires_at IS NULL OR ur.expires_at > NOW())
  );
$$;

CREATE OR REPLACE FUNCTION public.has_role(role_name TEXT, scope_club_id UUID DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    JOIN public.people p ON p.id = ur.user_id
    WHERE p.auth_user_id = auth.uid()
      AND r.name = role_name
      AND ur.is_active = true
      AND (scope_club_id IS NULL OR ur.club_id = scope_club_id OR ur.club_id IS NULL)
      -- MYK9-3435: with no club given, a club staff role counts only on an approved club.
      -- Other roles (judge, exhibitor, site_admin) are not club staff roles.
      AND (
        scope_club_id IS NOT NULL
        OR r.name NOT IN ('club_admin', 'secretary', 'trial_secretary')
        OR private.club_is_approved(
             coalesce(ur.club_id, (SELECT s.club_id FROM public.shows s WHERE s.id = ur.show_id))
           )
      )
      AND (ur.expires_at IS NULL OR ur.expires_at > NOW())
  );
$$;

CREATE OR REPLACE FUNCTION public.is_any_secretary()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.auth_user_id = auth.uid()
      AND r.name IN ('secretary', 'trial_secretary')
      AND ur.is_active = true
      AND (ur.expires_at IS NULL OR ur.expires_at > NOW())
      -- MYK9-3435: any approved club.
      AND private.club_is_approved(
            coalesce(ur.club_id, (SELECT s.club_id FROM public.shows s WHERE s.id = ur.show_id))
          )
  );
$$;

CREATE OR REPLACE FUNCTION public.create_dog_with_registrations(p_dog jsonb, p_registrations jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_caller_auth uuid;
  v_dog_id      uuid;
  v_owner_id    uuid;
  v_call_name   text;
  v_reg         jsonb;
  v_existing_dog_id uuid;
  v_existing_owner_id uuid;
  v_existing_co_owner_id uuid;
  v_is_privileged boolean;
  v_sibling jsonb;
  v_sibling_org text;
  v_sibling_number text;
  v_sibling_constraint text;
BEGIN
  v_caller_auth := auth.uid();
  IF v_caller_auth IS NULL THEN
    RAISE EXCEPTION 'authentication required'
      USING ERRCODE = '42501';
  END IF;

  v_dog_id   := (p_dog->>'id')::uuid;
  v_owner_id := (p_dog->>'owner_id')::uuid;

  IF v_dog_id IS NULL THEN
    RAISE EXCEPTION 'p_dog must include a non-null id'
      USING ERRCODE = '22023';
  END IF;

  IF v_owner_id IS NULL THEN
    RAISE EXCEPTION 'p_dog must include a non-null owner_id'
      USING ERRCODE = '22023';
  END IF;

  v_call_name := COALESCE(
    NULLIF(btrim(p_dog->>'call_name'), ''),
    NULLIF(btrim(p_dog->>'name'), '')
  );

  IF v_call_name IS NULL THEN
    RAISE EXCEPTION 'p_dog must include a non-empty call_name'
      USING ERRCODE = '22023';
  END IF;

  v_is_privileged := public.is_trial_secretary()
    OR public.is_club_admin()
    OR public.is_site_admin();

  -- Mirror dogs_insert RLS: owner_id is a people.id, not an auth.uid().
  -- MYK9-946: fail closed. get_my_person_id() is NULL for a caller with no
  -- people row (an anonymous ringside-passcode session), so each arm is
  -- coalesced to false and the caller is refused unless the whole
  -- authorization IS TRUE. `IF NOT (NULL)` used to skip the refusal.
  -- The co-owner arm is gone (owner decision): naming yourself as
  -- co_owner_id admitted any owner_id, and co_owner_id is never written.
  IF (
    coalesce(v_owner_id = public.get_my_person_id(), false)
    OR coalesce(v_is_privileged, false)
    -- MYK9-3435: staff of a club not yet approved still add dogs for people they typed in.
    OR coalesce(public.may_write_for_person(v_owner_id), false)
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'not authorized to create a dog for owner %', v_owner_id
      USING ERRCODE = '42501';
  END IF;

  -- Exact duplicate registry identities should point at the existing dog
  -- when the caller owns/manages it. Otherwise the unique index remains the
  -- final guardrail and the app shows a plain duplicate message.
  FOR v_reg IN SELECT value FROM jsonb_array_elements(COALESCE(p_registrations, '[]'::jsonb))
  LOOP
    IF public.normalize_dog_registration_number(v_reg->>'registration_number') = '' THEN
      CONTINUE;
    END IF;

    SELECT d.id, d.owner_id, d.co_owner_id
      INTO v_existing_dog_id, v_existing_owner_id, v_existing_co_owner_id
    FROM public.dog_registrations dr
    JOIN public.dogs d ON d.id = dr.dog_id
    WHERE d.deleted_at IS NULL
      AND public.normalize_dog_registration_organization(dr.organization)
        = public.normalize_dog_registration_organization(COALESCE(NULLIF(v_reg->>'organization', ''), 'AKC'))
      AND public.normalize_dog_registration_number(dr.registration_number)
        = public.normalize_dog_registration_number(v_reg->>'registration_number')
    LIMIT 1;

    IF v_existing_dog_id IS NOT NULL THEN
      IF v_is_privileged
        OR v_existing_owner_id = v_owner_id
        OR v_existing_co_owner_id = v_owner_id
        OR v_existing_owner_id = public.get_my_person_id()
        OR v_existing_co_owner_id = public.get_my_person_id()
      THEN
        -- The early return admits any staff member; writing onto the matched dog is
        -- limited to whoever may write its registrations. A caller outside that set
        -- silently skips the siblings and still gets the existing dog back.
        -- MYK9-3435: the siblings are registration rows, so both conditions of
        -- dog_registrations_insert admit here (can_edit_dog: owner, co-owner, site admin,
        -- creator, show manager; has_role: an approved club's secretary, show-scoped too).
        -- is_trial_secretary() stays for an approved club's trial secretary.
        IF public.can_edit_dog(v_existing_dog_id)
          OR public.has_role('secretary')
          OR public.is_trial_secretary()
        THEN
          FOR v_sibling IN SELECT value FROM jsonb_array_elements(p_registrations)
          LOOP
            v_sibling_org := COALESCE(NULLIF(v_sibling->>'organization', ''), 'AKC');
            v_sibling_number := COALESCE(NULLIF(v_sibling->>'registration_number', ''), '');

            -- The registration that matched is already on the existing dog.
            IF public.normalize_dog_registration_organization(v_sibling_org)
                 = public.normalize_dog_registration_organization(COALESCE(NULLIF(v_reg->>'organization', ''), 'AKC'))
              AND public.normalize_dog_registration_number(v_sibling_number)
                 = public.normalize_dog_registration_number(v_reg->>'registration_number')
            THEN
              CONTINUE;
            END IF;

            -- The dog already has a registration in this organization.
            IF EXISTS (
              SELECT 1 FROM public.dog_registrations dr
              WHERE dr.dog_id = v_existing_dog_id
                AND dr.dog_deleted_at IS NULL
                AND public.normalize_dog_registration_organization(dr.organization)
                  = public.normalize_dog_registration_organization(v_sibling_org)
            ) THEN
              CONTINUE;
            END IF;

            -- The number belongs to another live dog.
            IF public.normalize_dog_registration_number(v_sibling_number) <> ''
              AND EXISTS (
                SELECT 1 FROM public.dog_registrations dr
                WHERE dr.dog_deleted_at IS NULL
                  AND public.normalize_dog_registration_organization(dr.organization)
                    = public.normalize_dog_registration_organization(v_sibling_org)
                  AND public.normalize_dog_registration_number(dr.registration_number)
                    = public.normalize_dog_registration_number(v_sibling_number)
              )
            THEN
              CONTINUE;
            END IF;

            -- The EXISTS checks above race a concurrent merge onto the same dog:
            -- both can pass before either insert commits. Each sibling insert is
            -- its own subtransaction, so the loser of that race skips just this
            -- sibling (as if the check had seen it) instead of failing the whole
            -- create, which the mutation queue would treat as permanent. Only the
            -- three uniqueness constraints the checks stand in for are absorbed;
            -- any other error, including other unique violations, re-raises.
            BEGIN
              INSERT INTO public.dog_registrations (
                dog_id, organization, registered_name, registration_number, breed, status, registration_date, created_at
              ) VALUES (
                v_existing_dog_id,
                v_sibling_org,
                NULLIF(v_sibling->>'registered_name', ''),
                v_sibling_number,
                NULLIF(v_sibling->>'breed', ''),
                COALESCE(NULLIF(v_sibling->>'status', ''), 'pending'),
                NULLIF(v_sibling->>'registration_date', '')::date,
                COALESCE(NULLIF(v_sibling->>'created_at', '')::timestamptz, NOW())
              );
            EXCEPTION WHEN unique_violation THEN
              GET STACKED DIAGNOSTICS v_sibling_constraint = CONSTRAINT_NAME;
              IF v_sibling_constraint NOT IN (
                'dog_registrations_live_org_number_unique',
                'dog_registrations_live_dog_org_unique',
                'dog_registrations_dog_id_organization_key'
              ) THEN
                RAISE;
              END IF;
            END;
          END LOOP;

        END IF;

        RETURN v_existing_dog_id;
      END IF;

      RAISE EXCEPTION 'registration number already belongs to another dog'
        USING ERRCODE = '23505',
              CONSTRAINT = 'dog_registrations_live_org_number_unique';
    END IF;
  END LOOP;

  INSERT INTO public.dogs (
    id, name, breed, date_of_birth, sex, color, weight, height,
    owner_id, microchip_number, image_url, call_name,
    spayed_neutered, deceased, deceased_date, status, updated_at,
    created_from_show_id
  ) VALUES (
    v_dog_id,
    -- Legacy alias only. No longer fed the call name.
    NULLIF(btrim(p_dog->>'name'), ''),
    NULLIF(p_dog->>'breed', ''),
    NULLIF(p_dog->>'date_of_birth', '')::date,
    NULLIF(p_dog->>'sex', ''),
    NULLIF(p_dog->>'color', ''),
    NULLIF(p_dog->>'weight', ''),
    NULLIF(p_dog->>'height', ''),
    v_owner_id,
    NULLIF(p_dog->>'microchip_number', ''),
    NULLIF(p_dog->>'image_url', ''),
    v_call_name,
    NULLIF(p_dog->>'spayed_neutered', '')::boolean,
    COALESCE(NULLIF(p_dog->>'deceased', '')::boolean, FALSE),
    NULLIF(p_dog->>'deceased_date', '')::date,
    COALESCE(NULLIF(p_dog->>'status', ''), 'active'),
    NOW(),
    -- MYK9-1059: the add-entry show. The creation-attribution trigger keeps it
    -- only when the caller can manage that show, and stamps created_by itself.
    NULLIF(p_dog->>'created_from_show_id', '')::uuid
  );

  FOR v_reg IN SELECT value FROM jsonb_array_elements(COALESCE(p_registrations, '[]'::jsonb))
  LOOP
    INSERT INTO public.dog_registrations (
      dog_id, organization, registered_name, registration_number, breed, status, registration_date, created_at
    ) VALUES (
      v_dog_id,
      COALESCE(NULLIF(v_reg->>'organization', ''), 'AKC'),
      NULLIF(v_reg->>'registered_name', ''),
      COALESCE(NULLIF(v_reg->>'registration_number', ''), ''),
      NULLIF(v_reg->>'breed', ''),
      COALESCE(NULLIF(v_reg->>'status', ''), 'pending'),
      NULLIF(v_reg->>'registration_date', '')::date,
      COALESCE(NULLIF(v_reg->>'created_at', '')::timestamptz, NOW())
    );
  END LOOP;

  RETURN v_dog_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_show_managed_dog(
  p_show_id uuid,
  p_owner_id uuid,
  p_name text,
  p_breed text,
  p_call_name text DEFAULT NULL::text,
  p_sex text DEFAULT NULL::text,
  p_microchip_number text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_dog_id    uuid;
  v_call_name text;
BEGIN
  IF NOT public.can_manage_show(p_show_id) THEN
    RAISE EXCEPTION 'Permission denied for show %', p_show_id USING ERRCODE = '42501';
  END IF;

  -- MYK9-3435: running a show does not by itself let you add a dog under any person.
  IF public.may_write_for_person(p_owner_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Permission denied for owner %', p_owner_id USING ERRCODE = '42501';
  END IF;

  v_call_name := COALESCE(NULLIF(btrim(p_call_name), ''), NULLIF(btrim(p_name), ''));

  IF v_call_name IS NULL THEN
    RAISE EXCEPTION 'a call name is required'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.dogs (
    owner_id,
    name,
    breed,
    call_name,
    sex,
    microchip_number,
    status
  )
  VALUES (
    p_owner_id,
    NULLIF(btrim(p_name), ''),
    btrim(p_breed),
    v_call_name,
    NULLIF(btrim(p_sex), ''),
    NULLIF(btrim(p_microchip_number), ''),
    'active'
  )
  RETURNING id INTO v_dog_id;

  RETURN v_dog_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fill_entry_owner_address(
  p_show_id uuid,
  p_dog_id uuid,
  p_street_address text,
  p_city text,
  p_state text,
  p_zip_code text
)
RETURNS TABLE (street_address text, city text, state text, zip_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_owner_id uuid;
  v_street text := NULLIF(btrim(coalesce(p_street_address, '')), '');
  v_city   text := NULLIF(btrim(coalesce(p_city, '')), '');
  v_state  text := NULLIF(btrim(coalesce(p_state, '')), '');
  v_zip    text := NULLIF(btrim(coalesce(p_zip_code, '')), '');
BEGIN
  IF p_show_id IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM public.shows s WHERE s.id = p_show_id AND s.deleted_at IS NULL
     )
     OR NOT public.can_manage_show(p_show_id) THEN
    RAISE EXCEPTION 'Permission denied for show %', p_show_id USING ERRCODE = '42501';
  END IF;

  IF length(v_street) > 200 OR length(v_city) > 200 OR length(v_state) > 200
     OR length(v_zip) > 20 THEN
    RAISE EXCEPTION 'Address part too long' USING ERRCODE = '22023';
  END IF;

  SELECT d.owner_id INTO v_owner_id
  FROM public.dogs d
  JOIN public.people p ON p.id = d.owner_id AND p.deleted_at IS NULL
  WHERE d.id = p_dog_id
    AND d.deleted_at IS NULL;

  IF v_owner_id IS NULL THEN
    RAISE EXCEPTION 'Dog % has no live owner on file', p_dog_id USING ERRCODE = '22023';
  END IF;

  -- MYK9-3435: this fills and returns the owner's address, so the caller must be allowed
  -- to see that person: approved staff, herself, or someone she typed in.
  IF public.may_write_for_person(v_owner_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Permission denied for the owner of dog %', p_dog_id USING ERRCODE = '42501';
  END IF;

  UPDATE public.people p
  SET street_address = coalesce(NULLIF(btrim(p.street_address), ''), v_street, p.street_address),
      city = coalesce(NULLIF(btrim(p.city), ''), v_city, p.city),
      state = coalesce(NULLIF(btrim(p.state), ''), v_state, p.state),
      zip_code = coalesce(NULLIF(btrim(p.zip_code), ''), v_zip, p.zip_code)
  WHERE p.id = v_owner_id
    AND p.deleted_at IS NULL
    AND (
      (NULLIF(btrim(p.street_address), '') IS NULL AND v_street IS NOT NULL)
      OR (NULLIF(btrim(p.city), '') IS NULL AND v_city IS NOT NULL)
      OR (NULLIF(btrim(p.state), '') IS NULL AND v_state IS NOT NULL)
      OR (NULLIF(btrim(p.zip_code), '') IS NULL AND v_zip IS NOT NULL)
    );

  RETURN QUERY
  SELECT p.street_address, p.city, p.state, p.zip_code
  FROM public.people p
  WHERE p.id = v_owner_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.add_club_admin_by_email(
  p_club_id uuid,
  p_email text
)
RETURNS TABLE (
  outcome text,
  person_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_email text := lower(btrim(COALESCE(p_email, '')));
  v_person_id uuid;
BEGIN
  IF NOT private.can_administer_club(p_club_id) THEN
    RAISE EXCEPTION 'Only site admins or this club''s admins can add an admin'
      USING ERRCODE = '42501';
  END IF;

  -- MYK9-3435: adding by email waits for approval.
  IF NOT (public.is_site_admin() OR private.club_is_approved(p_club_id)) THEN
    RAISE EXCEPTION 'You can add other people once myK9Show approves your club.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM public.require_recent_reauth();

  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Enter a valid email address.' USING ERRCODE = '22023';
  END IF;

  -- Same key handle_new_user uses to match a person to an account: lower(email).
  SELECT p.id INTO v_person_id
  FROM public.people p
  WHERE lower(p.email) = v_email
    AND p.deleted_at IS NULL
  ORDER BY (p.auth_user_id IS NOT NULL) DESC, p.created_at
  LIMIT 1;

  IF v_person_id IS NULL OR NOT public.person_can_sign_in(v_person_id) THEN
    RETURN QUERY SELECT 'no_account'::text, NULL::uuid;
    RETURN;
  END IF;

  PERFORM public.grant_club_admin(p_club_id, v_person_id);

  RETURN QUERY SELECT 'added'::text, v_person_id;
END;
$$;

CREATE OR REPLACE FUNCTION private.dogs_guard_owner_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_me uuid;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  -- MYK9-3435: staff who may not add a dog under a person may not move one there either.
  IF public.holds_staff_role()
     AND (
       (NEW.owner_id IS DISTINCT FROM OLD.owner_id
        AND public.may_write_for_person(NEW.owner_id) IS NOT TRUE)
       OR (NEW.co_owner_id IS DISTINCT FROM OLD.co_owner_id
           AND NEW.co_owner_id IS NOT NULL
           AND public.may_write_for_person(NEW.co_owner_id) IS NOT TRUE)
     ) THEN
    RAISE EXCEPTION 'You can only move a dog to yourself or to a person you added.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.dog_has_account_holder(OLD.owner_id, OLD.co_owner_id) THEN
    RETURN NEW;
  END IF;

  v_me := public.get_my_person_id();
  -- NULL-safe: `v_me IN (owner, NULL)` is NULL, not false, for a dog with no co-owner.
  IF (v_me IS NOT NULL AND (v_me = OLD.owner_id OR v_me IS NOT DISTINCT FROM OLD.co_owner_id))
     OR public.is_site_admin() THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Only the dog''s owner can change who owns it.'
    USING ERRCODE = '42501';
END;
$function$;


-- One rule for both ownership columns. The co_owner_id arm of the old policy is not
-- restated: the app never writes co_owner_id on create, and naming yourself there did not
-- make the owner yours to name (MYK9-946).
DROP POLICY IF EXISTS dogs_insert ON public.dogs;
CREATE POLICY dogs_insert ON public.dogs
  FOR INSERT TO authenticated
  WITH CHECK (
    public.may_write_for_person(owner_id)
    AND (co_owner_id IS NULL OR public.may_write_for_person(co_owner_id))
  );

-- Outside mail about a show needs an approved club; this is the follow alert's copy of the
-- rule in supabase/functions/_shared/clubApproval.ts.
CREATE OR REPLACE FUNCTION public.claim_club_follow_alerts(p_limit integer DEFAULT 100)
RETURNS TABLE (
  show_id uuid,
  show_name text,
  club_id uuid,
  club_name text,
  auth_user_id uuid,
  unsubscribe_token uuid,
  opens_at timestamptz,
  closes_at timestamptz,
  tz text,
  start_date date,
  end_date date
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH due AS (
    SELECT s.id AS show_id, s.name AS show_name, s.club_id, c.name AS club_name, f.auth_user_id,
           f.unsubscribe_token, w.opens_at, w.closes_at, w.tz, s.start_date, s.end_date
      FROM public.shows s
      JOIN public.club_follow_settings st ON st.club_id = s.club_id AND st.enabled
      JOIN public.clubs c ON c.id = s.club_id AND c.deleted_at IS NULL
       AND c.authorized_at IS NOT NULL -- MYK9-3435: approval can be revoked
      JOIN public.club_follows f ON f.club_id = s.club_id
      CROSS JOIN LATERAL private.show_entry_window(
        s.id, s.entry_open_date, s.entry_open_time, s.entry_close_date, s.entry_close_time) w
      LEFT JOIN public.notification_preferences np ON np.auth_user_id = f.auth_user_id
     WHERE s.deleted_at IS NULL
       -- The same statuses entries are taken in (request_entry_draw, submit): a show that is running or finished is
       -- not "open for entries" even while its configured window still is.
       AND s.status IN ('published', 'upcoming')
       AND s.online_entries_enabled IS TRUE
       AND w.opens_at IS NOT NULL
       AND w.opens_at <= now()
       AND w.opens_at > now() - interval '2 days'
       AND (w.closes_at IS NULL OR w.closes_at > now())
       AND f.created_at <= w.opens_at
       AND COALESCE(np.email_enabled, true)
       -- Already sent, out of retries, or claimed a moment ago: not due, and must not fill the limit below.
       AND NOT EXISTS (SELECT 1 FROM public.club_follow_alerts a
                        WHERE a.show_id = s.id AND a.auth_user_id = f.auth_user_id
                          AND (a.sent_at IS NOT NULL OR a.attempts >= 3
                               OR a.claimed_at >= now() - interval '15 minutes'))
     LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 100), 500))
  ), claimed AS (
    INSERT INTO public.club_follow_alerts AS a (show_id, auth_user_id, club_id)
    SELECT d.show_id, d.auth_user_id, d.club_id FROM due d
    ON CONFLICT (show_id, auth_user_id) DO UPDATE
      SET claimed_at = now(), attempts = a.attempts + 1
      WHERE a.sent_at IS NULL AND a.claimed_at < now() - interval '15 minutes' AND a.attempts < 3
    RETURNING a.show_id, a.auth_user_id
  )
  SELECT d.show_id, d.show_name, d.club_id, d.club_name, d.auth_user_id, d.unsubscribe_token,
         d.opens_at, d.closes_at, d.tz, d.start_date, d.end_date
    FROM due d
    JOIN claimed k ON k.show_id = d.show_id AND k.auth_user_id = d.auth_user_id;
$$;

CREATE OR REPLACE FUNCTION public.grant_show_official(
  p_person_id uuid,
  p_role_name text,
  p_show_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_club_id           uuid;
  v_existing_id       uuid;
  v_caller_auth       uuid;
  v_caller_person_id  uuid;
BEGIN
  v_caller_auth := auth.uid();
  IF v_caller_auth IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_role_name NOT IN ('secretary', 'chairman', 'steward') THEN
    RAISE EXCEPTION 'role "%" cannot be granted via grant_show_official — only secretary, chairman, steward allowed', p_role_name
      USING ERRCODE = '22023';
  END IF;

  SELECT s.club_id INTO v_club_id FROM public.shows s WHERE s.id = p_show_id;
  IF v_club_id IS NULL THEN
    RAISE EXCEPTION 'show not found' USING ERRCODE = '22023';
  END IF;

  -- Unchanged from migration 146, and still the right check even though this now only
  -- writes a label: who appears on a club's paperwork is the club's business.
  -- is_show_official() stays excluded — letting an official name others would let a
  -- steward escalate a third party.
  IF NOT (
    public.is_site_admin()
    OR public.is_club_admin(v_club_id)
    OR public.is_trial_secretary(v_club_id)
  ) THEN
    RAISE EXCEPTION 'not authorized to grant officials on this show' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.people WHERE id = p_person_id) THEN
    RAISE EXCEPTION 'person not found' USING ERRCODE = '22023';
  END IF;

  -- MYK9-3435: an official's contact details show on the show, so naming one needs the same
  -- right as writing for them.
  IF public.may_write_for_person(p_person_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'You can only name yourself or a person you added until myK9Show approves your club.'
      USING ERRCODE = '42501';
  END IF;

  SELECT id INTO v_caller_person_id
  FROM public.people WHERE auth_user_id = v_caller_auth;

  INSERT INTO public.show_officials (show_id, person_id, role, created_by)
  VALUES (p_show_id, p_person_id, p_role_name, v_caller_person_id)
  ON CONFLICT (show_id, person_id, role) DO UPDATE
    SET created_by = EXCLUDED.created_by
  RETURNING id INTO v_existing_id;

  -- A steward is the exception, and it is not a paperwork exception: naming
  -- someone steward of a show is a ring assignment that has always granted
  -- operational access, MYK9-114 pins it, and both callers of this RPC
  -- (ShowOfficialsEditor and the creation wizard's grantShowOfficials) offer
  -- the role. Only secretary and chairman become label-only here.
  IF p_role_name = 'steward' THEN
    INSERT INTO public.user_roles (user_id, role_id, show_id, club_id, is_active, granted_by, auth_user_id)
    SELECT p_person_id, r.id, p_show_id, v_club_id, true, v_caller_person_id, pe.auth_user_id
    FROM public.roles r
    CROSS JOIN LATERAL (SELECT auth_user_id FROM public.people WHERE id = p_person_id) pe
    WHERE r.name = 'steward'
      AND NOT EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.user_id = p_person_id
          AND ur.role_id = r.id
          AND ur.show_id = p_show_id
      );

    UPDATE public.user_roles ur
    SET is_active = true
    FROM public.roles r
    WHERE r.id = ur.role_id
      AND r.name = 'steward'
      AND ur.user_id = p_person_id
      AND ur.show_id = p_show_id;
  END IF;

  RETURN v_existing_id;
END;
$$;

-- The grants each replaced function already had, stated again (CREATE OR REPLACE keeps them).
REVOKE ALL ON FUNCTION public.is_trial_secretary(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_trial_secretary(uuid) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.is_club_admin(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_club_admin(uuid) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.has_role(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_role(text, uuid) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.is_any_secretary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_any_secretary() TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.create_dog_with_registrations(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_dog_with_registrations(jsonb, jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.create_show_managed_dog(uuid, uuid, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_show_managed_dog(uuid, uuid, text, text, text, text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.fill_entry_owner_address(uuid, uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fill_entry_owner_address(uuid, uuid, text, text, text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.add_club_admin_by_email(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_club_admin_by_email(uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.claim_club_follow_alerts(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_club_follow_alerts(integer) TO service_role;

REVOKE ALL ON FUNCTION public.grant_show_official(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.grant_show_official(uuid, text, uuid) TO authenticated, service_role;

-- MYK9-3435: an emergency packet is stored to be emailed, so it is refused before the upload
-- when the show's club is not approved. The rest is 20260822191000_fix_packet_upload_uuid_shape.
DROP POLICY IF EXISTS "Show managers can upload emergency trial packets" ON storage.objects;
CREATE POLICY "Show managers can upload emergency trial packets"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'trial-packets'
  AND CASE
    WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN (
      (
        (SELECT public.can_manage_show(((storage.foldername(name))[1])::uuid))
        OR (SELECT public.is_show_secretary(((storage.foldername(name))[1])::uuid))
      )
      AND EXISTS (
        SELECT 1
        FROM public.shows s
        JOIN public.clubs c ON c.id = s.club_id
        WHERE s.id = ((storage.foldername(objects.name))[1])::uuid
          AND c.authorized_at IS NOT NULL
      )
    )
    ELSE false
  END
);

NOTIFY pgrst, 'reload schema';

COMMIT;
