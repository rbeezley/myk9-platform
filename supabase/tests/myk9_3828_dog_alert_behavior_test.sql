-- MYK9-3828: dogs.alert_behavior reaches show staff and the entry's own people through both
-- result views, and nobody else.
begin;

insert into public.clubs (id, name)
values ('00000000-0000-0000-0000-000000382801', 'MYK9-3828 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
values ('00000000-0000-0000-0000-000000382802', 'MYK9-3828 Show', 'AKC',
  current_date, current_date, '00000000-0000-0000-0000-000000382801', 'published');
insert into public.trials (id, show_id, name, date, registry_id)
values ('00000000-0000-0000-0000-000000382803', '00000000-0000-0000-0000-000000382802',
  'MYK9-3828 Trial', current_date, 'AKC');
insert into public.classes (id, trial_id, name, status)
values ('00000000-0000-0000-0000-000000382804', '00000000-0000-0000-0000-000000382803',
  'Container Novice', 'upcoming');

-- An exhibitor (owner of the dogs) and a club-scoped secretary.
insert into public.people (id, first_name, last_name, email, auth_user_id)
values
  ('00000000-0000-0000-0000-000000382811', 'MYK9-3828', 'Owner', 'myk9-3828-owner@example.test', null),
  ('00000000-0000-0000-0000-000000382812', 'MYK9-3828', 'Secretary', 'myk9-3828-secretary@example.test', null),
  ('00000000-0000-0000-0000-000000382813', 'MYK9-3828', 'Fellow', 'myk9-3828-fellow@example.test', null);
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
values
  ('00000000-0000-0000-0000-000000382891', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3828-owner@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000382892', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3828-secretary@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000382893', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3828-fellow@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
update public.people
   set auth_user_id = case email
     when 'myk9-3828-owner@example.test' then '00000000-0000-0000-0000-000000382891'::uuid
     when 'myk9-3828-secretary@example.test' then '00000000-0000-0000-0000-000000382892'::uuid
     when 'myk9-3828-fellow@example.test' then '00000000-0000-0000-0000-000000382893'::uuid
   end
 where email like 'myk9-3828-%@example.test';
insert into public.user_roles (user_id, role_id, is_active, granted_by, auth_user_id, club_id)
select '00000000-0000-0000-0000-000000382812', id, true,
  '00000000-0000-0000-0000-000000382812', '00000000-0000-0000-0000-000000382892',
  '00000000-0000-0000-0000-000000382801'
from public.roles where name = 'secretary';

-- One dog per case, so no case can lean on another's row. Entry n = ...00003828 3nn, dog 2nn.
create function pg_temp.entry_id(n integer) returns uuid language sql as $$
  select ('00000000-0000-0000-0000-00038283' || lpad(n::text, 4, '0'))::uuid;
$$;
create function pg_temp.dog_id(n integer) returns uuid language sql as $$
  select ('00000000-0000-0000-0000-00038282' || lpad(n::text, 4, '0'))::uuid;
$$;

insert into public.dogs (id, name, call_name, breed, owner_id)
select pg_temp.dog_id(n), 'MYK9-3828 Dog ' || n, 'Dog', 'Beagle',
  '00000000-0000-0000-0000-000000382811'
from generate_series(1, 40) n;
insert into public.dog_registrations (dog_id, organization, registration_number, is_primary)
select pg_temp.dog_id(n), 'AKC (American Kennel Club)', 'SR3828' || lpad(n::text, 2, '0'), true
from generate_series(1, 40) n;

create function pg_temp.new_entry(n integer, p_status text, p_check_in text default 'no-status')
returns uuid language plpgsql as $$
begin
  insert into public.entries (id, dog_id, class_id, show_id, trial_id, handler_id,
    entry_status, payment_status, entry_fee, check_in_status)
  values (pg_temp.entry_id(n), pg_temp.dog_id(n), '00000000-0000-0000-0000-000000382804',
    '00000000-0000-0000-0000-000000382802', '00000000-0000-0000-0000-000000382803',
    '00000000-0000-0000-0000-000000382811', p_status, 'pending', 25, p_check_in);
  return pg_temp.entry_id(n);
end;
$$;

create function pg_temp.act_as(p_auth text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_auth, true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_auth, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

-- Two exhibitors' entries in one class, so the fellow can see the first one's row.
do $$
declare
  v_id uuid := pg_temp.new_entry(1, 'confirmed');
  v_other uuid;
  v_got text;
  v_replica text;
  v_rows integer;
  v_case record;
begin
  update public.dogs set owner_id = '00000000-0000-0000-0000-000000382813'
   where id = pg_temp.dog_id(2);
  v_other := pg_temp.new_entry(2, 'confirmed');
  update public.entries set handler_id = '00000000-0000-0000-0000-000000382813'
   where id = v_other;

  update public.dogs set alert_behavior = 'Sits' where id = pg_temp.dog_id(1);

  for v_case in
    select * from (values
      ('owner', '00000000-0000-0000-0000-000000382891', 'Sits'),
      ('secretary', '00000000-0000-0000-0000-000000382892', 'Sits'),
      ('fellow exhibitor', '00000000-0000-0000-0000-000000382893', null)
    ) as c(who, auth, want)
  loop
    perform pg_temp.act_as(v_case.auth);
    select count(*), max(dog_alert_behavior) into v_rows, v_got
      from public.view_authenticated_entry_results where id = v_id;
    select max(dog_alert_behavior) into v_replica
      from public.view_authenticated_entry_results_replication where id = v_id;
    reset role;
    if v_rows <> 1 or v_got is distinct from v_case.want or v_replica is distinct from v_case.want then
      raise exception 'FAIL %: % row, read % / %', v_case.who, v_rows, v_got, v_replica;
    end if;
  end loop;

  begin
    update public.dogs set alert_behavior = repeat('x', 201) where id = pg_temp.dog_id(1);
    raise exception 'FAIL a 201 character alert was stored';
  exception when check_violation then null;
  end;

  if has_column_privilege('anon', 'public.dogs', 'alert_behavior', 'SELECT') then
    raise exception 'FAIL anon can read dogs.alert_behavior';
  end if;

  raise notice 'PASS the alert reaches staff and the owner only';
end;
$$;

rollback;
