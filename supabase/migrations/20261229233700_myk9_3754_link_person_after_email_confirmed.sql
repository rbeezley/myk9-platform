-- =============================================================================
-- Migration 20261229233700: attach an existing person only to a proven email
-- (MYK9-3754)
--
-- handle_new_user() runs when the auth.users row is INSERTED, which for an email
-- sign-up is before the address is confirmed. It attached any unlinked person
-- with that address at once.
--
-- Now:
--   * a sign-up that matches an existing person links it when the address is
--     confirmed (auth.users.email_confirmed_at is set), not before;
--   * a sign-up that matches nobody creates its person at once, as before;
--   * an admin invitation links at once, as before (see the invite trigger);
--   * when a person is linked, the name and phone already on file are kept;
--   * which person the sign-up is waiting for is recorded
--     (private.pending_person_links), so a person deleted or merged away in the
--     meantime is not recreated by the confirmation, and a removed person never
--     claims somebody else's pending sign-up;
--   * until then, the site-admin status read, invite, password reset and
--     permanent delete still find the pending sign-up
--     (pending_sign_up_for_person).
--
-- This rests on the hosted project requiring email confirmation: with it off,
-- GoTrue stamps email_confirmed_at without any proof.
--
-- GoTrue sets email_confirmed_at with an UPDATE after the INSERT on every path
-- (email link, Google, autoconfirm, admin createUser), so the confirmation
-- trigger covers all of them.
--
-- The link body is the one from 20260805120000 (the latest definition of
-- handle_new_user), moved into private.link_person_to_auth_user().
-- =============================================================================

begin;

-- One row per sign-up that is waiting for confirmation. person_id has no foreign
-- key on purpose: the row must outlive a hard-deleted person, or confirming
-- would recreate them.
create table if not exists private.pending_person_links (
  auth_user_id uuid primary key references auth.users (id) on delete cascade,
  person_id    uuid not null,
  created_at   timestamptz not null default now()
);
alter table private.pending_person_links enable row level security;
revoke all on table private.pending_person_links from public, anon, authenticated;

create or replace function private.link_person_to_auth_user(
  p_auth_user_id    uuid,
  p_email           text,
  p_meta            jsonb,
  p_email_confirmed boolean
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
DECLARE
  existing_person_id UUID;
  new_person_id      UUID;
  exhibitor_role_id  UUID;
  awaited_person_id  UUID;
BEGIN
  SELECT id INTO exhibitor_role_id
    FROM public.roles
    WHERE name = 'exhibitor';

  SELECT id INTO existing_person_id
    FROM public.people
    WHERE LOWER(email) = LOWER(p_email)
      AND auth_user_id IS NULL
      AND deleted_at IS NULL
    LIMIT 1;

  -- MYK9-3754: a person who already exists is attached only to a proven
  -- address. Until then nothing is created (the address is unique on people);
  -- the confirmation trigger below finishes the job.
  IF existing_person_id IS NOT NULL AND NOT p_email_confirmed THEN
    INSERT INTO private.pending_person_links (auth_user_id, person_id)
    VALUES (p_auth_user_id, existing_person_id)
    ON CONFLICT (auth_user_id) DO UPDATE SET person_id = excluded.person_id;
    RETURN;
  END IF;

  DELETE FROM private.pending_person_links
   WHERE auth_user_id = p_auth_user_id
   RETURNING person_id INTO awaited_person_id;

  -- The sign-up was waiting for a person who has since been deleted or merged
  -- away, and nobody else holds the address: create nothing. If that person is
  -- still here under a corrected address, this is an ordinary new sign-up.
  IF awaited_person_id IS NOT NULL
     AND existing_person_id IS NULL
     AND (
       EXISTS (SELECT 1 FROM public.people
                WHERE LOWER(email) = LOWER(p_email) AND deleted_at IS NULL)
       OR NOT EXISTS (SELECT 1 FROM public.people
                       WHERE id = awaited_person_id AND deleted_at IS NULL)
     )
  THEN
    RETURN;
  END IF;

  IF existing_person_id IS NOT NULL THEN
    UPDATE public.people SET
      auth_user_id    = p_auth_user_id,
      -- The record the secretary made wins; sign-up details only fill blanks.
      first_name      = COALESCE(NULLIF(btrim(first_name), ''), p_meta->>'first_name', first_name),
      last_name       = COALESCE(NULLIF(btrim(last_name), ''), p_meta->>'last_name', last_name),
      phone           = COALESCE(NULLIF(btrim(phone), ''), p_meta->>'phone', phone),
      agreed_to_tos_at = COALESCE(agreed_to_tos_at, NOW()),
      updated_at      = now()
    WHERE id = existing_person_id
      -- Re-checked under the row lock: the person must still be unlinked and
      -- must still carry the address we matched on. MYK9-136.
      AND auth_user_id IS NULL
      AND LOWER(email) = LOWER(p_email)
      AND deleted_at IS NULL;

    IF FOUND THEN
      new_person_id := existing_person_id;
    ELSE
      -- Adopted or renamed under us. Treat it as no match.
      existing_person_id := NULL;
    END IF;
  END IF;

  IF existing_person_id IS NULL THEN
    INSERT INTO public.people (
      first_name,
      last_name,
      email,
      phone,
      auth_user_id,
      agreed_to_tos_at
    ) VALUES (
      COALESCE(p_meta->>'first_name', 'Unknown'),
      COALESCE(p_meta->>'last_name', 'User'),
      p_email,
      p_meta->>'phone',
      p_auth_user_id,
      NOW()
    )
    RETURNING id INTO new_person_id;
  END IF;

  INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
  VALUES (new_person_id, p_auth_user_id)
  ON CONFLICT (auth_user_id) DO NOTHING;

  IF exhibitor_role_id IS NOT NULL THEN
    UPDATE public.user_roles
      SET is_active = true
      WHERE user_id  = new_person_id
        AND role_id  = exhibitor_role_id
        AND club_id  IS NULL
        AND show_id  IS NULL;

    IF NOT FOUND THEN
      INSERT INTO public.user_roles (user_id, role_id, is_active)
      VALUES (new_person_id, exhibitor_role_id, true);
    END IF;
  END IF;

  PERFORM public.insert_signup_role_requests(
    p_auth_user_id,
    new_person_id,
    COALESCE(p_meta->'intended_roles', '[]'::jsonb)
  );
END;
$function$;

revoke all on function private.link_person_to_auth_user(uuid, text, jsonb, boolean) from public;
revoke all on function private.link_person_to_auth_user(uuid, text, jsonb, boolean) from anon;
revoke all on function private.link_person_to_auth_user(uuid, text, jsonb, boolean) from authenticated;

create or replace function public.handle_new_user()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
BEGIN
  -- Anonymous users are transient ringside passcode device sessions, not
  -- people. See migration 20260625000000.
  IF NEW.is_anonymous THEN
    RETURN NEW;
  END IF;

  PERFORM private.link_person_to_auth_user(
    NEW.id, NEW.email, NEW.raw_user_meta_data, NEW.email_confirmed_at IS NOT NULL
  );
  RETURN NEW;
END;
$function$;

revoke all on function public.handle_new_user() from public;
revoke all on function public.handle_new_user() from anon;
revoke all on function public.handle_new_user() from authenticated;

create or replace function public.handle_user_email_confirmed()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.people WHERE auth_user_id = NEW.id) THEN
    PERFORM private.link_person_to_auth_user(
      NEW.id, NEW.email, NEW.raw_user_meta_data, true
    );
  END IF;
  RETURN NEW;
END;
$function$;

revoke all on function public.handle_user_email_confirmed() from public;
revoke all on function public.handle_user_email_confirmed() from anon;
revoke all on function public.handle_user_email_confirmed() from authenticated;

drop trigger if exists on_auth_user_email_confirmed on auth.users;
create trigger on_auth_user_email_confirmed
  after update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null
        and new.email_confirmed_at is not null
        and new.is_anonymous is not true)
  execute function public.handle_user_email_confirmed();

-- Only an admin can invite. GoTrue sets invited_at with an UPDATE after the
-- INSERT. The admin chose the address, so the person is linked now and shows as
-- invited. A password left on a never-confirmed account was never proven to be
-- the invitee's, so it is cleared; accepting the invitation sets a new one.
create or replace function public.handle_user_invited()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
BEGIN
  UPDATE auth.users SET encrypted_password = ''
   WHERE id = NEW.id AND COALESCE(encrypted_password, '') <> '';

  IF NOT EXISTS (SELECT 1 FROM public.people WHERE auth_user_id = NEW.id) THEN
    PERFORM private.link_person_to_auth_user(
      NEW.id, NEW.email, NEW.raw_user_meta_data, true
    );
  END IF;
  RETURN NEW;
END;
$function$;

revoke all on function public.handle_user_invited() from public;
revoke all on function public.handle_user_invited() from anon;
revoke all on function public.handle_user_invited() from authenticated;

drop trigger if exists on_auth_user_invited on auth.users;
create trigger on_auth_user_invited
  after update of invited_at on auth.users
  for each row
  when (old.invited_at is null
        and new.invited_at is not null
        and new.email_confirmed_at is null)
  execute function public.handle_user_invited();

-- Deferring the link must not hide the sign-up from a site admin (MYK9-2559):
-- the person page, the invite and the password reset all need to see it, or an
-- invitation would be sent over a sign-up that is still waiting.
create or replace function public.pending_sign_up_for_person(p_person_id uuid)
returns uuid
language sql
stable
security definer
set search_path to ''
as $function$
  SELECT u.id
    FROM public.people p
    JOIN private.pending_person_links l
      -- A live person is matched by the address on file, which is unique among
      -- them. A removed one only by its own record, so that purging it can never
      -- take a newer person's sign-up.
      ON p.deleted_at IS NOT NULL AND l.person_id = p.id
      OR p.deleted_at IS NULL
    JOIN auth.users u ON u.id = l.auth_user_id AND lower(u.email) = lower(p.email)
   WHERE p.id = p_person_id
     AND p.auth_user_id IS NULL
     AND u.email_confirmed_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.people live
                      WHERE live.id <> p.id AND live.deleted_at IS NULL
                        AND lower(live.email) = lower(p.email))
   ORDER BY u.created_at DESC
   LIMIT 1;
$function$;

revoke all on function public.pending_sign_up_for_person(uuid) from public;
revoke all on function public.pending_sign_up_for_person(uuid) from anon;
revoke all on function public.pending_sign_up_for_person(uuid) from authenticated;
grant execute on function public.pending_sign_up_for_person(uuid) to service_role;

-- Re-emitted from 20261130054300 (latest definition); only the account it reads
-- changed.
CREATE OR REPLACE FUNCTION public.get_person_sign_in_status(p_person_id uuid)
RETURNS TABLE (
  has_account boolean,
  email_confirmed_at timestamptz,
  last_sign_in_at timestamptz,
  account_status text,
  invited_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller uuid := auth.uid();
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  -- is_site_admin() checks is_active and expires_at, keyed on auth.uid().
  IF NOT public.is_site_admin() THEN
    RAISE EXCEPTION 'Unauthorized: requires site_admin role' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    u.id IS NOT NULL,
    u.email_confirmed_at,
    u.last_sign_in_at,
    p.status::text,
    u.invited_at
  FROM public.people p
  LEFT JOIN auth.users u ON u.id = COALESCE(p.auth_user_id, public.pending_sign_up_for_person(p.id))
  WHERE p.id = p_person_id
    AND p.deleted_at IS NULL;
END;
$$;

revoke all on function public.get_person_sign_in_status(uuid) from public, anon;
grant execute on function public.get_person_sign_in_status(uuid) to authenticated;

commit;
