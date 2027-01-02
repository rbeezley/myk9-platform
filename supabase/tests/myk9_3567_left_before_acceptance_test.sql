-- MYK9-3567: entries.left_before_acceptance says a withdrawn or scratched entry left before anyone
-- accepted it, so the AKC and UKC reports and fees leave it out. Stamped only by
-- stamp_entry_withdrawn_at(); executes the installed functions as the real roles.
-- Run with psql -X -v ON_ERROR_STOP=1 after migrations. All fixtures roll back.
begin;

insert into public.clubs (id, name)
values ('00000000-0000-0000-0000-000000356701', 'MYK9-3567 Club');
-- MYK9-3918: these clubs are approved, so their staff may enter any dog.
UPDATE public.clubs SET authorized_at = now() WHERE authorized_at IS NULL;
insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
values ('00000000-0000-0000-0000-000000356702', 'MYK9-3567 Show', 'AKC',
  current_date, current_date, '00000000-0000-0000-0000-000000356701', 'published');
insert into public.trials (id, show_id, name, date, registry_id)
values ('00000000-0000-0000-0000-000000356703', '00000000-0000-0000-0000-000000356702',
  'MYK9-3567 Trial', current_date, 'AKC');
insert into public.classes (id, trial_id, name, status)
values ('00000000-0000-0000-0000-000000356704', '00000000-0000-0000-0000-000000356703',
  'Container Novice', 'upcoming');

-- An exhibitor (owner of the dogs) and a club-scoped secretary.
insert into public.people (id, first_name, last_name, email, auth_user_id)
values
  ('00000000-0000-0000-0000-000000356711', 'MYK9-3567', 'Owner', 'myk9-3567-owner@example.test', null),
  ('00000000-0000-0000-0000-000000356712', 'MYK9-3567', 'Secretary', 'myk9-3567-secretary@example.test', null),
  ('00000000-0000-0000-0000-000000356713', 'MYK9-3567', 'Fellow', 'myk9-3567-fellow@example.test', null);
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
values
  ('00000000-0000-0000-0000-000000356791', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3567-owner@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000356792', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3567-secretary@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000356793', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-3567-fellow@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
update public.people
   set auth_user_id = case email
     when 'myk9-3567-owner@example.test' then '00000000-0000-0000-0000-000000356791'::uuid
     when 'myk9-3567-secretary@example.test' then '00000000-0000-0000-0000-000000356792'::uuid
     when 'myk9-3567-fellow@example.test' then '00000000-0000-0000-0000-000000356793'::uuid
   end
 where email like 'myk9-3567-%@example.test';
insert into public.user_roles (user_id, role_id, is_active, granted_by, auth_user_id, club_id)
select '00000000-0000-0000-0000-000000356712', id, true,
  '00000000-0000-0000-0000-000000356712', '00000000-0000-0000-0000-000000356792',
  '00000000-0000-0000-0000-000000356701'
from public.roles where name = 'secretary';

-- One dog per case, so no case can lean on another's row. Entry n = ...00003567 3nn, dog 2nn.
create function pg_temp.entry_id(n integer) returns uuid language sql as $$
  select ('00000000-0000-0000-0000-00035673' || lpad(n::text, 4, '0'))::uuid;
$$;
create function pg_temp.dog_id(n integer) returns uuid language sql as $$
  select ('00000000-0000-0000-0000-00035672' || lpad(n::text, 4, '0'))::uuid;
$$;

insert into public.dogs (id, name, call_name, breed, owner_id)
select pg_temp.dog_id(n), 'MYK9-3567 Dog ' || n, 'Dog', 'Beagle',
  '00000000-0000-0000-0000-000000356711'
from generate_series(1, 40) n;
insert into public.dog_registrations (dog_id, organization, registration_number, is_primary)
select pg_temp.dog_id(n), 'AKC (American Kennel Club)', 'SR3567' || lpad(n::text, 2, '0'), true
from generate_series(1, 40) n;

create function pg_temp.new_entry(n integer, p_status text, p_check_in text default 'no-status')
returns uuid language plpgsql as $$
begin
  insert into public.entries (id, dog_id, class_id, show_id, trial_id, handler_id,
    entry_status, payment_status, entry_fee, check_in_status)
  values (pg_temp.entry_id(n), pg_temp.dog_id(n), '00000000-0000-0000-0000-000000356704',
    '00000000-0000-0000-0000-000000356702', '00000000-0000-0000-0000-000000356703',
    '00000000-0000-0000-0000-000000356711', p_status, 'pending', 25, p_check_in);
  return pg_temp.entry_id(n);
end;
$$;

create function pg_temp.expect_flag(p_id uuid, p_want boolean, msg text) returns void
language plpgsql as $$
declare
  v_got boolean;
begin
  select left_before_acceptance into v_got from public.entries where id = p_id;
  if v_got is distinct from p_want then
    raise exception 'FAIL %: left_before_acceptance is %, wanted %', msg, v_got, p_want;
  end if;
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

-- The exhibitor's own Withdraw and Pull, from every status that function admits.
do $$
declare
  v_case record;
  v_id uuid;
  v_n integer := 0;
  v_kind text;
  v_version integer;
begin
  for v_case in
    select * from (values
      ('no-status', true), ('draft', true), ('submitted', true), ('paid', true),
      ('pending-payment', true), ('promotion-expired', true), ('waitlisted', true),
      ('confirmed', false), ('move-up-requested', false)
    ) as c(status, never_accepted)
  loop
    foreach v_kind in array array['withdraw', 'pull'] loop
      v_n := v_n + 1;
      v_id := pg_temp.new_entry(v_n, v_case.status);
      perform pg_temp.act_as('00000000-0000-0000-0000-000000356791');
      v_version := public.withdraw_own_entry(
        v_id,
        jsonb_build_object('entry_status',
          case v_kind when 'pull' then 'scratched' else 'withdrawn' end),
        null, v_kind, case v_kind when 'withdraw' then 'judge_change' end);
      reset role;
      perform pg_temp.expect_flag(v_id, v_case.never_accepted,
        format('%s from %s', v_kind, v_case.status));
    end loop;
  end loop;
  raise notice 'PASS the exhibitor''s Withdraw and Pull record whether the entry was ever accepted';
end;
$$;

-- The secretary's direct status write, including the statuses only the desk leaves from.
do $$
declare
  v_id uuid;
begin
  v_id := pg_temp.new_entry(21, 'not_accepted');
  update public.entries set entry_status = 'withdrawn' where id = v_id;
  perform pg_temp.expect_flag(v_id, true, 'a declined entry withdrawn');

  perform pg_temp.new_entry(22, 'paid');
  perform pg_temp.new_entry(23, 'confirmed');
  perform pg_temp.act_as('00000000-0000-0000-0000-000000356792');
  update public.entries set entry_status = 'scratched'
   where id in (pg_temp.entry_id(22), pg_temp.entry_id(23));
  reset role;
  perform pg_temp.expect_flag(pg_temp.entry_id(22), true, 'the secretary scratching a paid entry');
  perform pg_temp.expect_flag(pg_temp.entry_id(23), false, 'the secretary scratching an accepted entry');

  -- A dog checked in at the show was in the class, also when it was flagged pulled afterwards.
  v_id := pg_temp.new_entry(24, 'submitted', 'checked-in');
  update public.entries set entry_status = 'withdrawn' where id = v_id;
  perform pg_temp.expect_flag(v_id, false, 'a checked-in dog on a waiting entry');
  v_id := pg_temp.new_entry(25, 'submitted');
  update public.entries set check_in_status = 'pulled' where id = v_id;
  update public.entries set entry_status = 'scratched' where id = v_id;
  perform pg_temp.expect_flag(v_id, true, 'a waiting entry flagged pulled, never checked in');
  v_id := pg_temp.new_entry(32, 'submitted', 'checked-in');
  update public.entries set check_in_status = 'pulled' where id = v_id;
  update public.entries set entry_status = 'scratched' where id = v_id;
  perform pg_temp.expect_flag(v_id, false, 'a checked-in dog flagged pulled, then scratched');
  v_id := pg_temp.new_entry(33, 'submitted', 'checked-in');
  update public.entries set check_in_status = 'pulled', entry_status = 'scratched' where id = v_id;
  perform pg_temp.expect_flag(v_id, false, 'a checked-in dog pulled and scratched in one write');

  raise notice 'PASS the desk writes record it too';
end;
$$;

-- It holds while the entry stays out, clears when it comes back, and is judged again next time.
do $$
declare
  v_id uuid := pg_temp.new_entry(26, 'submitted');
begin
  update public.entries set entry_status = 'withdrawn' where id = v_id;
  update public.entries set entry_status = 'scratched' where id = v_id;
  update public.entries set withdrawal_reason = 'note' where id = v_id;
  perform pg_temp.expect_flag(v_id, true, 'moving between withdrawn and scratched');

  update public.entries set entry_status = 'confirmed' where id = v_id;
  perform pg_temp.expect_flag(v_id, false, 'an entry put back in');
  update public.entries set entry_status = 'withdrawn' where id = v_id;
  perform pg_temp.expect_flag(v_id, false, 'a second withdrawal, after it was accepted');

  raise notice 'PASS the flag follows the entry out and back in';
end;
$$;

-- Server-owned: no write can plant or clear it.
do $$
declare
  v_accepted uuid := pg_temp.new_entry(27, 'confirmed');
  v_early uuid := pg_temp.new_entry(28, 'submitted');
begin
  update public.entries set left_before_acceptance = true where id = v_accepted;
  perform pg_temp.expect_flag(v_accepted, false, 'planted on a live entry');
  update public.entries set entry_status = 'withdrawn', left_before_acceptance = true
   where id = v_accepted;
  perform pg_temp.expect_flag(v_accepted, false, 'planted with an accepted withdrawal');
  update public.entries set left_before_acceptance = true where id = v_accepted;
  perform pg_temp.expect_flag(v_accepted, false, 'planted after an accepted withdrawal');

  update public.entries set entry_status = 'withdrawn', left_before_acceptance = false
   where id = v_early;
  update public.entries set left_before_acceptance = false where id = v_early;
  perform pg_temp.expect_flag(v_early, true, 'cleared by hand on an early withdrawal');

  insert into public.entries (id, dog_id, class_id, show_id, trial_id, handler_id,
    entry_status, payment_status, entry_fee, check_in_status, left_before_acceptance)
  values (pg_temp.entry_id(29), pg_temp.dog_id(29), '00000000-0000-0000-0000-000000356704',
    '00000000-0000-0000-0000-000000356702', '00000000-0000-0000-0000-000000356703',
    '00000000-0000-0000-0000-000000356711', 'withdrawn', 'pending', 25, 'no-status', true);
  perform pg_temp.expect_flag(pg_temp.entry_id(29), false, 'planted on insert');

  raise notice 'PASS the flag cannot be written by hand';
end;
$$;

-- Both views carry it to the desk, and mask it from an exhibitor who only shares the show.
do $$
declare
  v_id uuid := pg_temp.new_entry(30, 'submitted');
  v_base boolean;
  v_replica boolean;
  v_rows integer;
  v_n_unmasked integer;
begin
  update public.entries set entry_status = 'withdrawn' where id = v_id;
  perform pg_temp.act_as('00000000-0000-0000-0000-000000356792');
  select left_before_acceptance into v_base
    from public.view_authenticated_entry_results where id = v_id;
  select left_before_acceptance into v_replica
    from public.view_authenticated_entry_results_replication where id = v_id;
  reset role;
  if v_base is distinct from true or v_replica is distinct from true then
    raise exception 'FAIL the secretary reads % / % from the views', v_base, v_replica;
  end if;

  -- The fellow exhibitor's own live entry is what lets them see the show's rows.
  update public.dogs set owner_id = '00000000-0000-0000-0000-000000356713'
   where id = pg_temp.dog_id(31);
  perform pg_temp.new_entry(31, 'confirmed');
  update public.entries set handler_id = '00000000-0000-0000-0000-000000356713'
   where id = pg_temp.entry_id(31);
  perform pg_temp.act_as('00000000-0000-0000-0000-000000356793');
  select count(*), count(left_before_acceptance) into v_rows, v_n_unmasked
    from public.view_authenticated_entry_results where id = v_id;
  if v_rows <> 1 or v_n_unmasked <> 0 then
    raise exception 'FAIL fellow exhibitor, base view: % row, % unmasked', v_rows, v_n_unmasked;
  end if;
  select count(*), count(left_before_acceptance) into v_rows, v_n_unmasked
    from public.view_authenticated_entry_results_replication where id = v_id;
  reset role;
  if v_rows <> 1 or v_n_unmasked <> 0 then
    raise exception 'FAIL fellow exhibitor, replication view: % row, % unmasked',
      v_rows, v_n_unmasked;
  end if;

  raise notice 'PASS the views carry it to the desk only';
end;
$$;

rollback;
