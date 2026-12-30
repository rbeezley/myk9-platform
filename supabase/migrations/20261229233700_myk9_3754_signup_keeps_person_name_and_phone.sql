-- =============================================================================
-- Migration 20261229233700: a sign-up keeps the name and phone already on file
-- (MYK9-3754)
--
-- handle_new_user() runs when the auth.users row is inserted, which for an email
-- sign-up is before the address is confirmed. When it attached an existing
-- person it replaced that person's name and phone with whatever was typed.
-- Now the sign-up details only fill blanks.
--
-- Re-emitted from 20260805120000, the latest definition. Only the three
-- assignments changed.
-- =============================================================================

begin;

create or replace function public.handle_new_user()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
DECLARE
  existing_person_id UUID;
  new_person_id      UUID;
  exhibitor_role_id  UUID;
BEGIN
  -- Anonymous users are transient ringside passcode device sessions (enabled for
  -- offline at-show scoring), NOT people/exhibitors. Skip all person/profile/role/
  -- role-request creation so they don't pollute core tables and remain cascade-
  -- deletable. See migration 20260625000000 for the full rationale.
  IF NEW.is_anonymous THEN
    RETURN NEW;
  END IF;

  SELECT id INTO exhibitor_role_id
    FROM public.roles
    WHERE name = 'exhibitor';

  SELECT id INTO existing_person_id
    FROM public.people
    WHERE LOWER(email) = LOWER(NEW.email)
      AND auth_user_id IS NULL
      AND deleted_at IS NULL
    LIMIT 1;

  IF existing_person_id IS NOT NULL THEN
    UPDATE public.people SET
      auth_user_id    = NEW.id,
      -- MYK9-3754: the record the secretary made wins; sign-up details only
      -- fill blanks. This runs before the address is confirmed.
      first_name      = COALESCE(NULLIF(btrim(first_name), ''), NEW.raw_user_meta_data->>'first_name', first_name),
      last_name       = COALESCE(NULLIF(btrim(last_name), ''), NEW.raw_user_meta_data->>'last_name', last_name),
      phone           = COALESCE(NULLIF(btrim(phone), ''), NEW.raw_user_meta_data->>'phone', phone),
      agreed_to_tos_at = COALESCE(agreed_to_tos_at, NOW()),
      updated_at      = now()
    WHERE id = existing_person_id
      -- Re-checked under the row lock: the person must still be unlinked and
      -- must still carry the address we matched on. MYK9-136.
      AND auth_user_id IS NULL
      AND LOWER(email) = LOWER(NEW.email)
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
      COALESCE(NEW.raw_user_meta_data->>'first_name', 'Unknown'),
      COALESCE(NEW.raw_user_meta_data->>'last_name', 'User'),
      NEW.email,
      NEW.raw_user_meta_data->>'phone',
      NEW.id,
      NOW()
    )
    RETURNING id INTO new_person_id;
  END IF;

  INSERT INTO public.exhibitor_profiles (person_id, auth_user_id)
  VALUES (new_person_id, NEW.id)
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
    NEW.id,
    new_person_id,
    COALESCE(NEW.raw_user_meta_data->'intended_roles', '[]'::jsonb)
  );

  RETURN NEW;
END;
$function$;

revoke all on function public.handle_new_user() from public;
revoke all on function public.handle_new_user() from anon;
revoke all on function public.handle_new_user() from authenticated;

commit;
