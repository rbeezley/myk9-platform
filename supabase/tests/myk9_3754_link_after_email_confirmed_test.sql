-- MYK9-3754: a person who already exists is attached to a sign-up only once its
-- email is confirmed (or an admin invites it). Behavioral test for
-- 20261229233700_myk9_3754_link_person_after_email_confirmed.sql.
--
-- Run with psql -X -v ON_ERROR_STOP=1 after migrations. All fixtures roll back.

begin;

insert into public.people (id, first_name, last_name, email, phone)
values
  ('00000000-0000-0000-0000-000037540011', 'Paula', 'Paper', 'myk9-3754-paper@example.test', '111'),
  ('00000000-0000-0000-0000-000037540012', 'Ivan', 'Invited', 'myk9-3754-invited@example.test', null),
  ('00000000-0000-0000-0000-000037540013', 'Cora', 'Confirmed', 'myk9-3754-confirmed@example.test', null);

create function pg_temp.sign_up(p_id uuid, p_email text, p_confirmed timestamptz)
returns void language sql as $$
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
    is_super_admin, is_sso_user, is_anonymous
  )
  values (p_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    p_email, 'hash', p_confirmed, now(), now(), '{}',
    '{"first_name":"Typed","last_name":"Name","phone":"999"}', false, false, false);
$$;

create function pg_temp.check_that(p_label text, p_ok boolean)
returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'FAIL %', p_label; end if;
  raise notice 'PASS %', p_label;
end;
$$;

-- An unconfirmed sign-up leaves the existing person alone.
select pg_temp.sign_up('00000000-0000-0000-0000-000037540101', 'MYK9-3754-Paper@example.test', null);

select pg_temp.check_that('unconfirmed sign-up changes nothing on the existing person',
  (select auth_user_id is null and first_name = 'Paula' and last_name = 'Paper' and phone = '111'
     from public.people where id = '00000000-0000-0000-0000-000037540011'));
select pg_temp.check_that('unconfirmed sign-up creates no second person and no profile',
  (select count(*) = 1 from public.people where lower(email) = 'myk9-3754-paper@example.test')
  and not exists (select 1 from public.exhibitor_profiles
                   where auth_user_id = '00000000-0000-0000-0000-000037540101'));

-- The pending sign-up stays visible to the server paths that act for an admin.
select pg_temp.check_that('a pending sign-up is found for the existing person',
  public.pending_sign_up_for_person('00000000-0000-0000-0000-000037540011')
    = '00000000-0000-0000-0000-000037540101');
select pg_temp.check_that('only service_role may look a pending sign-up up',
  has_function_privilege('service_role', 'public.pending_sign_up_for_person(uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.pending_sign_up_for_person(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.pending_sign_up_for_person(uuid)', 'EXECUTE'));

-- A removed person's pending sign-up is still found, so a purge can take it.
update public.people set deleted_at = now()
 where id = '00000000-0000-0000-0000-000037540011';
select pg_temp.check_that('a removed person''s pending sign-up is still found',
  public.pending_sign_up_for_person('00000000-0000-0000-0000-000037540011')
    = '00000000-0000-0000-0000-000037540101');
update public.people set deleted_at = null
 where id = '00000000-0000-0000-0000-000037540011';

-- Confirmation links it, keeping the name and phone on file.
update auth.users set email_confirmed_at = now()
 where id = '00000000-0000-0000-0000-000037540101';

select pg_temp.check_that('confirmation links the existing person and keeps its name and phone',
  (select auth_user_id = '00000000-0000-0000-0000-000037540101'
          and first_name = 'Paula' and last_name = 'Paper' and phone = '111'
     from public.people where id = '00000000-0000-0000-0000-000037540011'));
select pg_temp.check_that('confirmation creates the exhibitor profile and role',
  exists (select 1 from public.exhibitor_profiles
           where auth_user_id = '00000000-0000-0000-0000-000037540101'
             and person_id = '00000000-0000-0000-0000-000037540011')
  and exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
               where ur.user_id = '00000000-0000-0000-0000-000037540011'
                 and r.name = 'exhibitor' and ur.is_active
                 and ur.auth_user_id = '00000000-0000-0000-0000-000037540101'));

select pg_temp.check_that('a linked person has no pending sign-up',
  public.pending_sign_up_for_person('00000000-0000-0000-0000-000037540011') is null);

-- A sign-up that matches nobody still gets its person at once.
select pg_temp.sign_up('00000000-0000-0000-0000-000037540104', 'myk9-3754-new@example.test', null);
select pg_temp.check_that('unconfirmed sign-up with a new address creates its person at once',
  (select first_name = 'Typed' from public.people
    where auth_user_id = '00000000-0000-0000-0000-000037540104'));
update auth.users set email_confirmed_at = now()
 where id = '00000000-0000-0000-0000-000037540104';
select pg_temp.check_that('confirming it creates no second person',
  (select count(*) = 1 from public.people where lower(email) = 'myk9-3754-new@example.test'));

-- An invitation links at once and drops a password that was never proven.
select pg_temp.sign_up('00000000-0000-0000-0000-000037540102', 'myk9-3754-invited@example.test', null);
update auth.users set invited_at = now()
 where id = '00000000-0000-0000-0000-000037540102';
select pg_temp.check_that('invitation links the existing person',
  (select auth_user_id = '00000000-0000-0000-0000-000037540102' and first_name = 'Ivan'
     from public.people where id = '00000000-0000-0000-0000-000037540012'));
select pg_temp.check_that('invitation clears an unproven password',
  (select encrypted_password = '' from auth.users
    where id = '00000000-0000-0000-0000-000037540102'));

-- An account that arrives already confirmed links on insert.
select pg_temp.sign_up('00000000-0000-0000-0000-000037540103', 'myk9-3754-confirmed@example.test', now());
select pg_temp.check_that('an already-confirmed account links on insert',
  (select auth_user_id = '00000000-0000-0000-0000-000037540103'
     from public.people where id = '00000000-0000-0000-0000-000037540013'));

-- A person removed (deleted or merged away) while a sign-up waits is not
-- recreated when the address is confirmed.
insert into public.people (id, first_name, last_name, email)
values ('00000000-0000-0000-0000-000037540021', 'Rita', 'Removed', 'myk9-3754-reused@example.test');
select pg_temp.sign_up('00000000-0000-0000-0000-000037540121', 'myk9-3754-reused@example.test', null);
update public.people set deleted_at = now()
 where id = '00000000-0000-0000-0000-000037540021';
savepoint removed;
update auth.users set email_confirmed_at = now()
 where id = '00000000-0000-0000-0000-000037540121';
select pg_temp.check_that('confirming does not recreate a removed person',
  not exists (select 1 from public.people
               where lower(email) = 'myk9-3754-reused@example.test' and deleted_at is null)
  and not exists (select 1 from public.exhibitor_profiles
                   where auth_user_id = '00000000-0000-0000-0000-000037540121'));
rollback to removed;

-- An older removed person never claims a newer person's pending sign-up.
delete from auth.users where id = '00000000-0000-0000-0000-000037540121';
insert into public.people (id, first_name, last_name, email)
values ('00000000-0000-0000-0000-000037540022', 'Nia', 'Newer', 'myk9-3754-reused@example.test');
select pg_temp.sign_up('00000000-0000-0000-0000-000037540122', 'myk9-3754-reused@example.test', null);
update public.people set deleted_at = now()
 where id = '00000000-0000-0000-0000-000037540022';
select pg_temp.check_that('a removed person only finds its own pending sign-up',
  public.pending_sign_up_for_person('00000000-0000-0000-0000-000037540021') is null
  and public.pending_sign_up_for_person('00000000-0000-0000-0000-000037540022')
        = '00000000-0000-0000-0000-000037540122');

-- A corrected address releases the old one: confirming the old address is a
-- fresh sign-up and leaves that person alone.
insert into public.people (id, first_name, last_name, email)
values ('00000000-0000-0000-0000-000037540023', 'Tess', 'Typo', 'myk9-3754-typo@example.test');
select pg_temp.sign_up('00000000-0000-0000-0000-000037540123', 'myk9-3754-typo@example.test', null);
update public.people set email = 'myk9-3754-fixed@example.test'
 where id = '00000000-0000-0000-0000-000037540023';
select pg_temp.check_that('a corrected address has no pending sign-up',
  public.pending_sign_up_for_person('00000000-0000-0000-0000-000037540023') is null);
update auth.users set email_confirmed_at = now()
 where id = '00000000-0000-0000-0000-000037540123';
select pg_temp.check_that('confirming the old address leaves the corrected person alone',
  (select auth_user_id is null from public.people
    where id = '00000000-0000-0000-0000-000037540023')
  and (select first_name = 'Typed' from public.people
        where auth_user_id = '00000000-0000-0000-0000-000037540123'));

rollback;
