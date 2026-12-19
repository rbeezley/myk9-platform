-- MYK9-3260: the inline copies stay equal to the functions they replaced.
--
-- 20261219214700_myk9_3260_inline_entry_results_helpers.sql writes three helpers inline for
-- speed (their SET clause keeps Postgres from inlining them, so each ran as a call per row):
--   * view_authenticated_entry_results.awaiting_registration_number
--       = public.entry_awaiting_registration_number(dog_id, class_id, entry_status, deleted_at)
--   * view_authenticated_entry_results.is_finished
--       = private.entry_is_accounted(is_scored, result_status)
--   * entry_queue_places_for_classes' held check, with normalize_registry_organization() inline:
--       a waiting dog with a run order gets a place exactly when the function says it is not held.
--
-- The fixture crosses the inputs those predicates read: registry spellings (full names, the
-- "(...)" suffix, case and spaces, unknown bodies, blank), a blank number, a dog with
-- no registration, a conformation puppy class,
-- every lifecycle the held check excludes, a deleted entry and a NULL dog. Run with
-- psql -X -v ON_ERROR_STOP=1 against a migrated local database; everything rolls back.

begin;

insert into public.clubs (id, name)
values ('00000000-0000-0000-0000-000003260001', 'MYK9-3260 Club');
-- A show is sanctioned by one registry, so each registry has its own show.
insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
values
  ('00000000-0000-0000-0000-000003260002', 'MYK9-3260 AKC Show', 'AKC',
    current_date, current_date, '00000000-0000-0000-0000-000003260001', 'published'),
  ('00000000-0000-0000-0000-000003260003', 'MYK9-3260 UKC Show', 'UKC',
    current_date, current_date, '00000000-0000-0000-0000-000003260001', 'published'),
  ('00000000-0000-0000-0000-000003260004', 'MYK9-3260 ASCA Show', 'ASCA',
    current_date, current_date, '00000000-0000-0000-0000-000003260001', 'published');

-- Trials: AKC, UKC, ASCA, and conformation.
-- A blank registry cannot be stored (enforce_show_registry_on_trial), so it is not a case here.
insert into public.trials (id, show_id, name, date, registry_id, trial_type)
values
  ('00000000-0000-0000-0000-0000032600a1', '00000000-0000-0000-0000-000003260002',
    'MYK9-3260 AKC', current_date, 'AKC', 'scent_work'),
  ('00000000-0000-0000-0000-0000032600a2', '00000000-0000-0000-0000-000003260003',
    'MYK9-3260 UKC', current_date, 'UKC', 'scent_work'),
  ('00000000-0000-0000-0000-0000032600a4', '00000000-0000-0000-0000-000003260004',
    'MYK9-3260 ASCA', current_date, 'ASCA', 'scent_work'),
  ('00000000-0000-0000-0000-0000032600a5', '00000000-0000-0000-0000-000003260002',
    'MYK9-3260 Conformation', current_date, 'AKC', 'Conformation');

-- One class per trial, plus a puppy class in the conformation trial (never held).
insert into public.classes (id, trial_id, name, element, level, status)
values
  ('00000000-0000-0000-0000-0000032600c1', '00000000-0000-0000-0000-0000032600a1',
    'MYK9-3260 AKC Class', 'Containers', 'Novice', 'upcoming'),
  ('00000000-0000-0000-0000-0000032600c2', '00000000-0000-0000-0000-0000032600a2',
    'MYK9-3260 UKC Class', 'Interior', 'Novice', 'upcoming'),
  ('00000000-0000-0000-0000-0000032600c4', '00000000-0000-0000-0000-0000032600a4',
    'MYK9-3260 ASCA Class', 'Vehicles', 'Novice', 'upcoming'),
  ('00000000-0000-0000-0000-0000032600c5', '00000000-0000-0000-0000-0000032600a5',
    'MYK9-3260 Puppy Class', 'Breed', '6-9 Month Puppy', 'upcoming'),
  ('00000000-0000-0000-0000-0000032600c6', '00000000-0000-0000-0000-0000032600a5',
    'MYK9-3260 Open Class', 'Breed', 'Open', 'upcoming');

-- The caller owns every fixture dog, so the owner-run view admits every row (even deleted ones).
insert into public.people (id, first_name, last_name, auth_user_id)
values ('00000000-0000-0000-0000-000003260011', 'MYK9-3260', 'Owner',
  '00000000-0000-0000-0000-000003260111');

create function pg_temp.fx_id(k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' ||
    lpad(to_hex(('x' || substr(md5(k), 1, 8))::bit(32)::bigint), 12, '0'))::uuid
$$;

-- Dogs and their registrations: `regs` is a list of [organization, number]; [] = none.
create temp table fx_dogs as
select d.key, d.regs
from jsonb_to_recordset($dogs$
[
  {"key": "none",        "regs": []},
  {"key": "akc",         "regs": [["AKC", "SR1"]]},
  {"key": "akc_full",    "regs": [["American Kennel Club", "SR2"]]},
  {"key": "akc_suffix",  "regs": [["AKC (American Kennel Club)", "SR3"]]},
  {"key": "akc_spaces",  "regs": [["  akc  ", "SR4"]]},
  {"key": "akc_blank_n", "regs": [["AKC", "   "]]},
  {"key": "ukc",         "regs": [["United Kennel Club (UKC)", "U1"]]},
  {"key": "ukc_lower",   "regs": [["ukc", "U2"]]},
  {"key": "asca",        "regs": [["ASCA", "A1"]]},
  {"key": "ckc_fci",     "regs": [["Canadian Kennel Club", "C1"], ["Federation Cynologique Internationale", "F1"]]},
  {"key": "other",       "regs": [["UKI", "X1"], ["", "X2"]]},
  {"key": "akc_and_ukc", "regs": [["AKC", "SR5"], ["UKC", "U3"]]}
]
$dogs$::jsonb) as d(key text, regs jsonb);

insert into public.dogs (id, name, call_name, breed, owner_id)
select pg_temp.fx_id('dog-' || key), 'MYK9-3260 ' || key, key, 'Beagle',
  '00000000-0000-0000-0000-000003260011'
from fx_dogs;

insert into public.dog_registrations (dog_id, organization, registration_number, is_primary)
select pg_temp.fx_id('dog-' || d.key), r.value ->> 0, r.value ->> 1, r.ordinality = 1
from fx_dogs d
cross join lateral jsonb_array_elements(d.regs) with ordinality as r(value, ordinality);

-- Held entries reach the table through a trial manager's insert; the fixture owner has no
-- caller identity, so the entry trigger is off for the fixture only (as in the MYK9-1162 tests).
alter table public.entries disable trigger trg_entries_require_dog_registration;

-- Every dog in every class, live and waiting with a run order: the registry cross product.
insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status,
  payment_status, entry_fee, armband, run_order, check_in_status, result_status)
select pg_temp.fx_id(d.key || '-' || c.id::text), pg_temp.fx_id('dog-' || d.key), c.id,
  t.show_id, c.trial_id, 'confirmed', 'pending', 25,
  (100 + row_number() over (partition by c.id order by d.key))::text,
  row_number() over (partition by c.id order by d.key), 'checked-in', 'pending'
from fx_dogs d
cross join public.classes c
join public.trials t on t.id = c.trial_id
where c.id::text like '00000000-0000-0000-0000-0000032600c%';

-- Lifecycle, result and deletion rows: a dog with no registration in the AKC class, so only
-- the lifecycle decides. A dog may enter a class once while live, so each gets its own dog.
create temp table fx_life as
select l.key, l.entry_status, l.result_status, l.is_scored, l.deleted, l.check_in_status
from jsonb_to_recordset($life$
[
  {"key": "withdrawn",    "entry_status": "withdrawn"},
  {"key": "scratched",    "entry_status": "scratched"},
  {"key": "absent",       "entry_status": "absent"},
  {"key": "moved",        "entry_status": "moved"},
  {"key": "not_accepted", "entry_status": "not_accepted"},
  {"key": "null_status",  "entry_status": null},
  {"key": "submitted",    "entry_status": "submitted"},
  {"key": "deleted",      "entry_status": "confirmed", "deleted": true},
  {"key": "scored",       "entry_status": "confirmed", "is_scored": true, "result_status": "qualified"},
  {"key": "res_absent",   "entry_status": "confirmed", "result_status": "absent"},
  {"key": "res_excused",  "entry_status": "confirmed", "result_status": "excused"},
  {"key": "res_dq",       "entry_status": "confirmed", "result_status": "disqualified"},
  {"key": "res_wd",       "entry_status": "confirmed", "result_status": "withdrawn"},
  {"key": "res_nq",       "entry_status": "confirmed", "result_status": "nq"},
  {"key": "res_null",     "entry_status": "confirmed", "result_status": null},
  {"key": "scored_null",  "entry_status": "confirmed", "is_scored": null, "result_status": "pending"},
  {"key": "in_ring",      "entry_status": "confirmed", "check_in_status": "in-ring"}
]
$life$::jsonb) as l(key text, entry_status text, result_status text, is_scored boolean,
  deleted boolean, check_in_status text);

insert into public.dogs (id, name, call_name, breed, owner_id)
select pg_temp.fx_id('life-dog-' || key), 'MYK9-3260 life ' || key, key, 'Beagle',
  '00000000-0000-0000-0000-000003260011'
from fx_life;

insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status,
  payment_status, entry_fee, armband, run_order, is_scored, check_in_status, result_status,
  deleted_at)
select pg_temp.fx_id('life-' || key), pg_temp.fx_id('life-dog-' || key),
  '00000000-0000-0000-0000-0000032600c1', '00000000-0000-0000-0000-000003260002',
  '00000000-0000-0000-0000-0000032600a1', entry_status, 'pending', 25,
  (500 + row_number() over (order by key))::text, 50 + row_number() over (order by key),
  is_scored, coalesce(check_in_status, 'checked-in'), result_status,
  case when deleted then now() end
from fx_life;

-- A NULL dog (an entry whose dog was removed) is never held.
insert into public.entries (id, dog_id, class_id, show_id, trial_id, handler_id, entry_status,
  payment_status, entry_fee, armband, run_order, check_in_status)
values (pg_temp.fx_id('no-dog'), null, '00000000-0000-0000-0000-0000032600c1',
  '00000000-0000-0000-0000-000003260002', '00000000-0000-0000-0000-0000032600a1',
  '00000000-0000-0000-0000-000003260011', 'confirmed', 'pending', 25, '900', 90, 'checked-in');

alter table public.entries enable trigger trg_entries_require_dog_registration;

-- Read the view as the owner into a temp table (the comparison then runs as the test owner,
-- who may call the private and definer functions).
create temp table fx_view (id uuid, awaiting boolean, finished boolean);
grant insert on fx_view to authenticated;
do $$
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', '00000000-0000-0000-0000-000003260111', 'role', 'authenticated')::text,
    true);
  perform set_config('role', 'authenticated', true);
  insert into fx_view
  select v.id, v.awaiting_registration_number, v.is_finished
    from public.view_authenticated_entry_results v
   where v.show_id::text like '00000000-0000-0000-0000-00000326000%';
  reset role;
exception when others then
  reset role;
  raise;
end;
$$;

-- 1. The view admits every fixture entry, and the fixture exercises both answers.
do $$
declare
  n_entries integer;
  n_view integer;
  n_held integer;
  n_not_held integer;
  n_finished integer;
begin
  select count(*) into n_entries from public.entries
   where show_id::text like '00000000-0000-0000-0000-00000326000%';
  select count(*), count(*) filter (where awaiting), count(*) filter (where not awaiting),
         count(*) filter (where finished)
    into n_view, n_held, n_not_held, n_finished
    from fx_view;
  if n_view <> n_entries then
    raise exception 'FAIL view returned % of % fixture entries', n_view, n_entries;
  end if;
  if n_held < 10 or n_not_held < 10 or n_finished < 3 then
    raise exception 'FAIL fixture too thin: held %, not held %, finished %',
      n_held, n_not_held, n_finished;
  end if;
  raise notice 'PASS view admits all % fixture entries (% held, % not, % finished)',
    n_view, n_held, n_not_held, n_finished;
end;
$$;

-- 2. awaiting_registration_number equals the function for every row.
do $$
declare
  bad text;
begin
  select string_agg(format('%s: view %s, function %s', e.id, v.awaiting,
           public.entry_awaiting_registration_number(e.dog_id, e.class_id, e.entry_status, e.deleted_at)),
         E'\n  ')
    into bad
    from fx_view v
    join public.entries e on e.id = v.id
   where v.awaiting is distinct from
         public.entry_awaiting_registration_number(e.dog_id, e.class_id, e.entry_status, e.deleted_at);
  if bad is not null then
    raise exception E'FAIL awaiting_registration_number differs from the function:\n  %', bad;
  end if;
  raise notice 'PASS awaiting_registration_number equals entry_awaiting_registration_number()';
end;
$$;

-- 3. is_finished equals private.entry_is_accounted for every row.
do $$
declare
  bad text;
begin
  select string_agg(format('%s: view %s, function %s', e.id, v.finished,
           private.entry_is_accounted(e.is_scored, e.result_status)), E'\n  ')
    into bad
    from fx_view v
    join public.entries e on e.id = v.id
   where v.finished is distinct from private.entry_is_accounted(e.is_scored, e.result_status);
  if bad is not null then
    raise exception E'FAIL is_finished differs from entry_is_accounted():\n  %', bad;
  end if;
  raise notice 'PASS is_finished equals entry_is_accounted()';
end;
$$;

-- 4. The queue's inline held check: a waiting dog with a run order has a place exactly when
--    entry_awaiting_registration_number() says it is not held.
do $$
declare
  bad text;
  n_placed integer;
  n_held_waiting integer;
begin
  with placed as (
    select q.entry_id
      from public.entry_queue_places_for_classes(array(
        select c.id from public.classes c
         where c.id::text like '00000000-0000-0000-0000-0000032600c%')) q
  ),
  expected as (
    select e.id,
           coalesce(private.run_order_line_state(e.entry_status, e.check_in_status,
             e.result_status, e.is_scored, e.is_in_ring, false) = 'waiting', false)
           and coalesce(e.run_order, 0) <> 0
           and not coalesce(public.entry_awaiting_registration_number(
             e.dog_id, e.class_id, e.entry_status, e.deleted_at), false) as gets_place
      from public.entries e
     where e.show_id::text like '00000000-0000-0000-0000-00000326000%'
       and e.deleted_at is null
  )
  select string_agg(format('%s: expected place %s', x.id, x.gets_place), E'\n  ')
    into bad
    from expected x
    left join placed p on p.entry_id = x.id
   where x.gets_place is distinct from (p.entry_id is not null);
  if bad is not null then
    raise exception E'FAIL queue held check differs from the function:\n  %', bad;
  end if;

  select count(*) into n_placed
    from public.entry_queue_places_for_classes(array(
      select c.id from public.classes c
       where c.id::text like '00000000-0000-0000-0000-0000032600c%'));
  select count(*) into n_held_waiting
    from public.entries e
   where e.show_id::text like '00000000-0000-0000-0000-00000326000%'
     and e.deleted_at is null
     and private.run_order_line_state(e.entry_status, e.check_in_status, e.result_status,
           e.is_scored, e.is_in_ring, false) = 'waiting'
     and public.entry_awaiting_registration_number(e.dog_id, e.class_id, e.entry_status, e.deleted_at);
  if n_placed < 10 or n_held_waiting < 10 then
    raise exception 'FAIL queue fixture too thin: % placed, % held while waiting',
      n_placed, n_held_waiting;
  end if;
  raise notice 'PASS queue held check equals the function (% placed, % held while waiting)',
    n_placed, n_held_waiting;
end;
$$;

rollback;
