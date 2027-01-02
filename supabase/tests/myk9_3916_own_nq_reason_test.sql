-- MYK9-3916: a posted NQ reason reaches the dog's owner, co-owner, handler and show staff
-- through both result views. Another exhibitor never reads it, even on public results, and nothing shows before posting.
begin;

insert into public.clubs (id, name)
values ('00000000-0000-0000-0000-000000391601', 'MYK9-3916 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
values ('00000000-0000-0000-0000-000000391602', 'MYK9-3916 Show', 'AKC',
  current_date, current_date, '00000000-0000-0000-0000-000000391601', 'published');
insert into public.trials (id, show_id, name, date, registry_id)
values ('00000000-0000-0000-0000-000000391603', '00000000-0000-0000-0000-000000391602',
  'MYK9-3916 Trial', current_date, 'AKC');
insert into public.classes (id, trial_id, name, status)
values ('00000000-0000-0000-0000-000000391604', '00000000-0000-0000-0000-000000391603',
  'Container Novice', 'upcoming');

-- An owner of the dogs, a club-scoped secretary, another exhibitor, a co-owner and a handler.
insert into public.people (id, first_name, last_name, email, auth_user_id)
values
  ('00000000-0000-0000-0000-000000391611', 'MYK9-3916', 'Owner', 'myk9-3916-owner@example.test', null),
  ('00000000-0000-0000-0000-000000391612', 'MYK9-3916', 'Secretary', 'myk9-3916-secretary@example.test', null),
  ('00000000-0000-0000-0000-000000391613', 'MYK9-3916', 'Fellow', 'myk9-3916-fellow@example.test', null),
  ('00000000-0000-0000-0000-000000391614', 'MYK9-3916', 'CoOwner', 'myk9-3916-coowner@example.test', null),
  ('00000000-0000-0000-0000-000000391615', 'MYK9-3916', 'Handler', 'myk9-3916-handler@example.test', null);
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
values
  ('00000000-0000-0000-0000-000000391691', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3916-owner@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000391692', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3916-secretary@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000391693', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3916-fellow@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000391694', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3916-coowner@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000391695', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3916-handler@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
update public.people
   set auth_user_id = case email
     when 'myk9-3916-owner@example.test' then '00000000-0000-0000-0000-000000391691'::uuid
     when 'myk9-3916-secretary@example.test' then '00000000-0000-0000-0000-000000391692'::uuid
     when 'myk9-3916-fellow@example.test' then '00000000-0000-0000-0000-000000391693'::uuid
     when 'myk9-3916-coowner@example.test' then '00000000-0000-0000-0000-000000391694'::uuid
     when 'myk9-3916-handler@example.test' then '00000000-0000-0000-0000-000000391695'::uuid
   end
 where email like 'myk9-3916-%@example.test';
insert into public.user_roles (user_id, role_id, is_active, granted_by, auth_user_id, club_id)
select '00000000-0000-0000-0000-000000391612', id, true,
  '00000000-0000-0000-0000-000000391612', '00000000-0000-0000-0000-000000391692',
  '00000000-0000-0000-0000-000000391601'
from public.roles where name = 'secretary';

-- One dog per case, so no case can lean on another's row. Entry n = ...00003916 3nn, dog 2nn.
create function pg_temp.entry_id(n integer) returns uuid language sql as $$
  select ('00000000-0000-0000-0000-00039163' || lpad(n::text, 4, '0'))::uuid;
$$;
create function pg_temp.dog_id(n integer) returns uuid language sql as $$
  select ('00000000-0000-0000-0000-00039162' || lpad(n::text, 4, '0'))::uuid;
$$;

insert into public.dogs (id, name, call_name, breed, owner_id)
select pg_temp.dog_id(n), 'MYK9-3916 Dog ' || n, 'Dog', 'Beagle',
  '00000000-0000-0000-0000-000000391611'
from generate_series(1, 40) n;
insert into public.dog_registrations (dog_id, organization, registration_number, is_primary)
select pg_temp.dog_id(n), 'AKC (American Kennel Club)', 'SR3916' || lpad(n::text, 2, '0'), true
from generate_series(1, 40) n;

create function pg_temp.new_entry(n integer, p_status text, p_check_in text default 'no-status')
returns uuid language plpgsql as $$
begin
  insert into public.entries (id, dog_id, class_id, show_id, trial_id, handler_id,
    entry_status, payment_status, entry_fee, check_in_status)
  values (pg_temp.entry_id(n), pg_temp.dog_id(n), '00000000-0000-0000-0000-000000391604',
    '00000000-0000-0000-0000-000000391602', '00000000-0000-0000-0000-000000391603',
    '00000000-0000-0000-0000-000000391611', p_status, 'pending', 25, p_check_in);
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

-- Entry 1 is the owner's NQ, entry 2 another exhibitor's, entry 3 the owner's excusal,
-- entry 4 an NQ whose owner, co-owner and handler are three different people.
do $$
declare
  v_own uuid := pg_temp.new_entry(1, 'confirmed');
  v_other uuid;
  v_excused uuid := pg_temp.new_entry(3, 'confirmed');
  v_shared uuid;
begin
  update public.dogs set owner_id = '00000000-0000-0000-0000-000000391613'
   where id = pg_temp.dog_id(2);
  v_other := pg_temp.new_entry(2, 'confirmed');
  update public.entries set handler_id = '00000000-0000-0000-0000-000000391613'
   where id = v_other;
  update public.entries
     set is_scored = true, result_status = 'nq', disqualification_reason = 'Incorrect Call'
   where id in (v_own, v_other);
  update public.dogs set co_owner_id = '00000000-0000-0000-0000-000000391614'
   where id = pg_temp.dog_id(4);
  v_shared := pg_temp.new_entry(4, 'confirmed');
  update public.entries
     set handler_id = '00000000-0000-0000-0000-000000391615',
         is_scored = true, result_status = 'nq', disqualification_reason = 'Handler Error'
   where id = v_shared;
  update public.entries
     set is_scored = true, result_status = 'excused', disqualification_reason = 'Dog left ring'
   where id = v_excused;
end;
$$;

create function pg_temp.expect_reason(p_label text, p_auth text, p_entry integer, p_want text)
returns void language plpgsql as $$
declare
  v_got text;
  v_replica text;
begin
  perform pg_temp.act_as(p_auth);
  select max(disqualification_reason) into v_got
    from public.view_authenticated_entry_results where id = pg_temp.entry_id(p_entry);
  select max(disqualification_reason) into v_replica
    from public.view_authenticated_entry_results_replication where id = pg_temp.entry_id(p_entry);
  reset role;
  if v_got is distinct from p_want or v_replica is distinct from p_want then
    raise exception 'FAIL %: read % / %', p_label, v_got, v_replica;
  end if;
end;
$$;

-- A public result: the other exhibitor reads the NQ itself, through both views, never why.
create function pg_temp.expect_nq_without_reason(p_label text, p_auth text, p_entry integer)
returns void language plpgsql as $$
declare
  v_seen bigint;
begin
  perform pg_temp.act_as(p_auth);
  select count(*) into v_seen from (
    select result_status, disqualification_reason, results_private
      from public.view_authenticated_entry_results where id = pg_temp.entry_id(p_entry)
    union all
    select result_status, disqualification_reason, results_private
      from public.view_authenticated_entry_results_replication where id = pg_temp.entry_id(p_entry)
  ) v
  where v.result_status = 'nq' and v.disqualification_reason is null and v.results_private is false;
  reset role;
  if v_seen <> 2 then
    raise exception 'FAIL %: % of 2 views show a public NQ with no reason', p_label, v_seen;
  end if;
end;
$$;

do $$
declare
  v_owner text := '00000000-0000-0000-0000-000000391691';
  v_secretary text := '00000000-0000-0000-0000-000000391692';
  v_fellow text := '00000000-0000-0000-0000-000000391693';
  v_coowner text := '00000000-0000-0000-0000-000000391694';
  v_handler text := '00000000-0000-0000-0000-000000391695';
begin
  perform pg_temp.expect_reason('owner before posting', v_owner, 1, null);
  perform pg_temp.expect_reason('secretary before posting', v_secretary, 1, 'Incorrect Call');

  update public.classes set results_released_at = now()
   where id = '00000000-0000-0000-0000-000000391604';

  perform pg_temp.expect_reason('owner after posting', v_owner, 1, 'Incorrect Call');
  perform pg_temp.expect_reason('owner, another dog', v_owner, 2, null);
  perform pg_temp.expect_reason('fellow exhibitor', v_fellow, 1, null);
  perform pg_temp.expect_reason('owner, excusal', v_owner, 3, null);
  perform pg_temp.expect_reason('secretary, excusal', v_secretary, 3, 'Dog left ring');
  perform pg_temp.expect_reason('co-owner', v_coowner, 4, 'Handler Error');
  perform pg_temp.expect_reason('handler', v_handler, 4, 'Handler Error');
  perform pg_temp.expect_reason('owner of the shared dog', v_owner, 4, 'Handler Error');

  -- Results go public only when every tied person has opted in.
  update public.exhibitor_profiles set results_public = true
   where auth_user_id = v_fellow::uuid;
  perform pg_temp.expect_nq_without_reason('another exhibitor, public result', v_owner, 2);

  raise notice 'PASS the NQ reason reaches staff and the dog''s own people only';
end;
$$;

rollback;
