-- =============================================================================
-- Migration 20261229235700: a self sign-up keeps no password from before its
-- address was proven (MYK9-3770)
--
-- GoTrue stores the password at sign-up, before the email is confirmed, and a
-- repeat sign-up on an unconfirmed address does not replace it. When a sign-up
-- is confirmed, the stored password is now cleared; the person chooses one on
-- /set-password with the session the confirmation link gives them.
--
-- Scope: only an account GoTrue emailed a confirmation or an invitation
-- (confirmation_sent_at, invited_at). Both arrive at a screen that sets a new
-- password. Admin-created accounts (createUser with email_confirm) are sent
-- neither and keep their password. Google and Apple accounts have none.
--
-- DEPLOY ORDER: the front end with /set-password must be live first.
-- =============================================================================

begin;

create or replace function public.handle_sign_up_password_reset()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
BEGIN
  NEW.encrypted_password := '';
  RETURN NEW;
END;
$function$;

revoke all on function public.handle_sign_up_password_reset() from public;
revoke all on function public.handle_sign_up_password_reset() from anon;
revoke all on function public.handle_sign_up_password_reset() from authenticated;

drop trigger if exists clear_unproven_password_on_confirm on auth.users;
create trigger clear_unproven_password_on_confirm
  before update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null
        and new.email_confirmed_at is not null
        and (new.confirmation_sent_at is not null or new.invited_at is not null)
        and new.is_anonymous is not true)
  execute function public.handle_sign_up_password_reset();

commit;
