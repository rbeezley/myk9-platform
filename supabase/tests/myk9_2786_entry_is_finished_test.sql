-- MYK9-2786: view_authenticated_entry_results.is_finished says a dog is done in its class
-- (scored, or a recorded absent / excused / disqualified result) without saying
-- which outcome, so another exhibitor in the show reads it while result_status is withheld
-- from them. Executes the views as the real roles. Run with psql -X -v ON_ERROR_STOP=1 after
-- migrations. All fixtures roll back.
begin;

insert into public.clubs (id, name)
values ('00000000-0000-0000-0000-000000278601', 'MYK9-2786 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
values ('00000000-0000-0000-0000-000000278602', 'MYK9-2786 Show', 'AKC',
  current_date, current_date, '00000000-0000-0000-0000-000000278601', 'published');
insert into public.trials (id, show_id, name, date, registry_id)
values ('00000000-0000-0000-0000-000000278603', '00000000-0000-0000-0000-000000278602',
  'MYK9-2786 Trial', current_date, 'AKC');
insert into public.classes (id, trial_id, name, status)
values ('00000000-0000-0000-0000-000000278604', '00000000-0000-0000-0000-000000278603',
  'Container Novice', 'in_progress');

-- Owner A owns the six dogs under test; owner B is another exhibitor in the same show.
insert into public.people (id, first_name, last_name, email, auth_user_id)
values
  ('00000000-0000-0000-0000-000000278611', 'MYK9-2786', 'OwnerA', 'myk9-2786-a@example.test', null),
  ('00000000-0000-0000-0000-000000278612', 'MYK9-2786', 'OwnerB', 'myk9-2786-b@example.test', null);
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
values
  ('00000000-0000-0000-0000-000000278691', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2786-a@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000278692', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2786-b@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);
update public.people
   set auth_user_id = case email
     when 'myk9-2786-a@example.test' then '00000000-0000-0000-0000-000000278691'::uuid
     when 'myk9-2786-b@example.test' then '00000000-0000-0000-0000-000000278692'::uuid
   end
 where email in ('myk9-2786-a@example.test', 'myk9-2786-b@example.test');

-- Dogs 1-6 belong to A, dog 7 to B.
insert into public.dogs (id, name, call_name, breed, owner_id)
select ('00000000-0000-0000-0000-00000027862' || n)::uuid, 'MYK9-2786 Dog ' || n, 'Dog', 'Beagle',
  case when n = 7 then '00000000-0000-0000-0000-000000278612'::uuid
       else '00000000-0000-0000-0000-000000278611'::uuid end
from generate_series(1, 7) n;
insert into public.dog_registrations (dog_id, organization, registration_number, is_primary)
select ('00000000-0000-0000-0000-00000027862' || n)::uuid, 'AKC (American Kennel Club)',
  'SR27862' || n, true
from generate_series(1, 7) n;
insert into public.entries (id, dog_id, class_id, show_id, trial_id, handler_id,
  entry_status, payment_status, entry_fee, check_in_status)
select ('00000000-0000-0000-0000-00000027863' || n)::uuid,
  ('00000000-0000-0000-0000-00000027862' || n)::uuid,
  '00000000-0000-0000-0000-000000278604', '00000000-0000-0000-0000-000000278602',
  '00000000-0000-0000-0000-000000278603',
  case when n = 7 then '00000000-0000-0000-0000-000000278612'::uuid
       else '00000000-0000-0000-0000-000000278611'::uuid end,
  'confirmed', 'paid', 25, 'checked-in'
from generate_series(1, 7) n;

-- 1 waiting; 2 absent, 3 excused, 4 disqualified, none scored; 5 a withdrawn result, which
-- stays in line until MYK9-2770 changes the run order; 6 scored.
update public.entries set result_status = 'absent'
 where id = '00000000-0000-0000-0000-000000278632';
update public.entries set result_status = 'excused'
 where id = '00000000-0000-0000-0000-000000278633';
update public.entries set result_status = 'disqualified'
 where id = '00000000-0000-0000-0000-000000278634';
update public.entries set result_status = 'withdrawn'
 where id = '00000000-0000-0000-0000-000000278635';
update public.entries set result_status = 'qualified', is_scored = true
 where id = '00000000-0000-0000-0000-000000278636';

create function pg_temp.fail_if(cond boolean, msg text) returns void
language plpgsql as $$
begin
  if cond then raise exception 'FAIL %', msg; end if;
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

-- The dog's own exhibitor, on both views: finished for 2-4 and 6, not for 1 or 5.
do $$
declare
  v_inner text;
  v_replica text;
begin
  perform pg_temp.act_as('00000000-0000-0000-0000-000000278691');
  select string_agg(right(id::text, 1) || ':' || coalesce(is_finished::text, 'null'), ',' order by id)
    into v_inner
    from public.view_authenticated_entry_results
   where show_id = '00000000-0000-0000-0000-000000278602'
     and handler_id = '00000000-0000-0000-0000-000000278611';
  select string_agg(right(id::text, 1) || ':' || coalesce(is_finished::text, 'null'), ',' order by id)
    into v_replica
    from public.view_authenticated_entry_results_replication
   where show_id = '00000000-0000-0000-0000-000000278602'
     and handler_id = '00000000-0000-0000-0000-000000278611';
  reset role;
  perform pg_temp.fail_if(v_inner is distinct from '1:false,2:true,3:true,4:true,5:false,6:true',
    'the inner view read ' || coalesce(v_inner, 'NULL'));
  perform pg_temp.fail_if(v_replica is distinct from v_inner,
    'the replication view read ' || coalesce(v_replica, 'NULL'));
  raise notice 'PASS the owner reads which dogs are finished on both views';
end;
$$;

-- Another exhibitor in the show: results private (nobody opted in), so result_status is
-- withheld, while is_finished still says the dog is done.
do $$
declare
  v_result text;
  v_finished boolean;
  v_private boolean;
begin
  perform pg_temp.act_as('00000000-0000-0000-0000-000000278692');
  select result_status, is_finished, results_private
    into v_result, v_finished, v_private
    from public.view_authenticated_entry_results
   where id = '00000000-0000-0000-0000-000000278632';
  reset role;
  perform pg_temp.fail_if(v_private is distinct from true,
    'the fixture expected the absent dog''s results private to owner B');
  perform pg_temp.fail_if(v_result is not null,
    'owner B read the withheld result ' || coalesce(v_result, 'NULL'));
  perform pg_temp.fail_if(v_finished is distinct from true,
    'owner B did not read is_finished on the absent dog');
  raise notice 'PASS is_finished is readable while the outcome is withheld';
end;
$$;

-- Both views stay owner-run (CREATE OR REPLACE resets reloptions).
do $$
declare
  v_options text[];
  v_view regclass;
begin
  for v_view in select unnest(array[
    'public.view_authenticated_entry_results'::regclass,
    'public.view_authenticated_entry_results_replication'::regclass
  ]) loop
    select c.reloptions into v_options from pg_class c where c.oid = v_view;
    perform pg_temp.fail_if(not (coalesce(v_options, '{}') @> array['security_invoker=false']),
      v_view::regclass::text || ' lost its explicit security_invoker=false');
  end loop;
  raise notice 'PASS both views stay owner-run';
end;
$$;

rollback;
