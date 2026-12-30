-- MYK9-3770: confirming a self sign-up clears the password typed before the
-- address was proven. Behavioral test for
-- 20261229235700_myk9_3770_password_after_confirm.sql.
--
-- Run with psql -X -v ON_ERROR_STOP=1 after migrations. All fixtures roll back.

begin;

create function pg_temp.account(p_id uuid, p_email text, p_sent timestamptz, p_invited timestamptz)
returns void language sql as $$
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, confirmation_sent_at,
    invited_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
    is_super_admin, is_sso_user, is_anonymous
  )
  values (p_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    p_email, 'hash', p_sent, p_invited, now(), now(), '{}', '{}', false, false, false);
$$;

create function pg_temp.confirm(p_id uuid)
returns void language sql as $$
  update auth.users set email_confirmed_at = now() where id = p_id;
$$;

create function pg_temp.check_password(p_label text, p_id uuid, p_expected text)
returns void language plpgsql as $$
begin
  if (select encrypted_password from auth.users where id = p_id) is distinct from p_expected then
    raise exception 'FAIL %', p_label;
  end if;
  raise notice 'PASS %', p_label;
end;
$$;

select pg_temp.account('00000000-0000-0000-0000-000037700101', 'myk9-3770-self@example.test', now(), null);
select pg_temp.account('00000000-0000-0000-0000-000037700102', 'myk9-3770-admin@example.test', null, null);
select pg_temp.account('00000000-0000-0000-0000-000037700103', 'myk9-3770-invite@example.test', null, now());

select pg_temp.confirm('00000000-0000-0000-0000-000037700101');
select pg_temp.confirm('00000000-0000-0000-0000-000037700102');
select pg_temp.confirm('00000000-0000-0000-0000-000037700103');

select pg_temp.check_password('a confirmed self sign-up has no password',
  '00000000-0000-0000-0000-000037700101', '');
select pg_temp.check_password('an admin-created account keeps its password',
  '00000000-0000-0000-0000-000037700102', 'hash');
-- Someone may have signed up with the address before it was invited.
select pg_temp.check_password('accepting an invitation keeps no earlier password',
  '00000000-0000-0000-0000-000037700103', '');

-- A password chosen after confirming survives later updates.
update auth.users set encrypted_password = 'chosen', email_confirmed_at = now()
 where id = '00000000-0000-0000-0000-000037700101';
select pg_temp.check_password('the chosen password is kept',
  '00000000-0000-0000-0000-000037700101', 'chosen');

rollback;
