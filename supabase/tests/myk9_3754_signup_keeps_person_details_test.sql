-- MYK9-3754: signing up with an existing person's email never replaces the name
-- or phone already on file. Behavioral test for
-- 20261229233700_myk9_3754_signup_keeps_person_name_and_phone.sql.
--
-- Run with psql -X -v ON_ERROR_STOP=1 after migrations. All fixtures roll back.

begin;

insert into public.people (id, first_name, last_name, email, phone)
values
  ('00000000-0000-0000-0000-000037540011', 'Paula', 'Paper', 'myk9-3754-paper@example.test', '111'),
  ('00000000-0000-0000-0000-000037540012', 'Blank', '', 'myk9-3754-blank@example.test', null);

create function pg_temp.sign_up(p_id uuid, p_email text)
returns void language sql as $$
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
    is_super_admin, is_sso_user, is_anonymous
  )
  values (p_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    p_email, 'hash', null, now(), now(), '{}',
    '{"first_name":"Typed","last_name":"Name","phone":"999"}', false, false, false);
$$;

create function pg_temp.check_that(p_label text, p_ok boolean)
returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'FAIL %', p_label; end if;
  raise notice 'PASS %', p_label;
end;
$$;

select pg_temp.sign_up('00000000-0000-0000-0000-000037540101', 'MYK9-3754-Paper@example.test');
select pg_temp.check_that('sign-up keeps the name and phone on file',
  (select auth_user_id = '00000000-0000-0000-0000-000037540101'
          and first_name = 'Paula' and last_name = 'Paper' and phone = '111'
     from public.people where id = '00000000-0000-0000-0000-000037540011'));

select pg_temp.sign_up('00000000-0000-0000-0000-000037540102', 'myk9-3754-blank@example.test');
select pg_temp.check_that('sign-up fills only the blanks',
  (select first_name = 'Blank' and last_name = 'Name' and phone = '999'
     from public.people where id = '00000000-0000-0000-0000-000037540012'));

rollback;
