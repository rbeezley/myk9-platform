-- MYK9-2631 (Rule 1, Phase 1b of docs/plan-one-rule-one-place.md): the SQL
-- readers that list running dogs follow the shared TypeScript run-order rule,
-- supabase/functions/_shared/runOrder.ts (toRunOrderRow, compareRunOrder).
--
--   public.entry_queue_places_for_classes  the server's place in line (exhibitor
--                                          "Nth up", show_dogs_limited_view, the
--                                          run-proximity push)
--   public.tv_board_entries                the public TV board
--
-- The saved packet's input (emergency_packet_input) is left alone: its renderer
-- sorts with compareRunOrder itself.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated local database; every
-- fixture rolls back. A clean run prints PASS notices.
--
-- PARITY: the $fixture$ block is the status table of MYK9-2630
-- (apps/myk9show/src/lib/reports/runOrderStatusTable.test.ts, armbands 201-216)
-- plus the cases only a server reader meets: a held dog, a dog with neither run
-- order nor armband, an armband tie that only its label breaks, a tie that only
-- the id breaks, and every result, check-in and in-ring state. The block tagged
-- $expected$ is what each reader must return. runOrderSqlReaders.test.ts (apps/myk9show,
-- lib/reports) parses BOTH blocks and derives $expected$ from the fixture through
-- the TypeScript rule, so neither side can drift without its test going red.
--
-- Row fields mirror `entries` columns. `n` makes the entry id
-- 00000000-0000-0000-2631-<n, 12 digits>, so the id tie-break is the same on both
-- sides. `held` gives the dog no registration number for the trial's registry
-- (MYK9-1162). Rows are inserted in REVERSE so no reader can lean on insertion
-- order. A NULL check_in_status is never written: the column defaults to
-- `no-status`, and every TypeScript adapter reads NULL as `no-status` too.

begin;

insert into public.clubs (id, name)
values ('00000000-0000-0000-0000-000002631001', 'MYK9-2631 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
values ('00000000-0000-0000-0000-000002631002', 'MYK9-2631 Show', 'AKC',
  current_date, current_date, '00000000-0000-0000-0000-000002631001', 'published');
insert into public.trials (id, show_id, name, date, registry_id)
values ('00000000-0000-0000-0000-000002631003', '00000000-0000-0000-0000-000002631002',
  'MYK9-2631 Trial', current_date, 'AKC');
insert into public.classes (id, trial_id, name, element, level, status)
values ('00000000-0000-0000-0000-000002631004', '00000000-0000-0000-0000-000002631003',
  'MYK9-2631 Class', 'Exterior', 'Excellent', 'in_progress');
insert into public.people (id, first_name, last_name)
values ('00000000-0000-0000-0000-000002631005', 'MYK9-2631', 'Owner');

create temp table fixture as
select r.*, ('00000000-0000-0000-2631-' || lpad(r.n::text, 12, '0'))::uuid as entry_id
from jsonb_array_elements($fixture$
[
  {"n": 1,  "key": "201",   "armband": "201", "run_order": 3},
  {"n": 2,  "key": "202",   "armband": "202", "run_order": 1,    "check_in_status": "checked-in"},
  {"n": 3,  "key": "203",   "armband": "203", "run_order": null},
  {"n": 4,  "key": "204",   "armband": "204", "run_order": 0},
  {"n": 5,  "key": "205",   "armband": "205", "run_order": 3},
  {"n": 6,  "key": "211",   "armband": "211", "run_order": 2,    "is_scored": true, "result_status": "qualified"},
  {"n": 7,  "key": "206",   "armband": "206", "run_order": 4,    "entry_status": "withdrawn", "check_in_status": "pulled"},
  {"n": 8,  "key": "207",   "armband": "207", "run_order": 5,    "entry_status": "absent", "check_in_status": "pulled"},
  {"n": 9,  "key": "208",   "armband": "208", "run_order": 6,    "entry_status": "submitted", "check_in_status": "pulled"},
  {"n": 10, "key": "209",   "armband": "209", "run_order": 7,    "entry_status": "scratched"},
  {"n": 11, "key": "215",   "armband": "215", "run_order": 8,    "entry_status": "paid"},
  {"n": 12, "key": "212",   "armband": "212", "run_order": 10,   "result_status": "absent"},
  {"n": 13, "key": "213",   "armband": "213", "run_order": 11,   "entry_status": "moved"},
  {"n": 14, "key": "214",   "armband": "214", "run_order": 12,   "entry_status": "not_accepted"},
  {"n": 15, "key": "216",   "armband": "216", "run_order": 9,    "held": true},
  {"n": 16, "key": "none",  "armband": null,  "run_order": null},
  {"n": 17, "key": "12A",   "armband": "12A", "run_order": 20},
  {"n": 18, "key": "12",    "armband": "12",  "run_order": 20},
  {"n": 19, "key": "excd",  "armband": "219", "run_order": 13,   "result_status": "excused"},
  {"n": 20, "key": "dq",    "armband": "220", "run_order": 14,   "result_status": "disqualified"},
  {"n": 21, "key": "ci-done", "armband": "221", "run_order": 15, "check_in_status": "completed"},
  {"n": 22, "key": "ci-ring", "armband": "222", "run_order": 16, "check_in_status": "in-ring"},
  {"n": 23, "key": "flag-ring", "armband": "223", "run_order": 17, "is_in_ring": true},
  {"n": 24, "key": "scored-ring", "armband": "224", "run_order": 18, "is_scored": true, "is_in_ring": true, "result_status": "qualified"},
  {"n": 25, "key": "res-wd", "armband": "225", "run_order": 19,  "result_status": "withdrawn"},
  {"n": 26, "key": "moveup", "armband": "226", "run_order": 21,  "entry_status": "move-up-requested"},
  {"n": 27, "key": "lc-done", "armband": "227", "run_order": 22, "entry_status": "completed"},
  {"n": 28, "key": "lc-ring", "armband": "228", "run_order": 23, "entry_status": "in-ring"},
  {"n": 30, "key": "tie-hi", "armband": null,  "run_order": 24},
  {"n": 29, "key": "tie-lo", "armband": null,  "run_order": 24},
  {"n": 31, "key": "signed", "armband": "+5",  "run_order": null},
  {"n": 32, "key": "held-pend", "armband": "232", "run_order": 25, "entry_status": "submitted", "held": true},
  {"n": 33, "key": "done-ring", "armband": "233", "run_order": 26, "is_scored": true, "is_in_ring": true, "check_in_status": "completed", "result_status": "qualified"}
]
$fixture$::jsonb) as f(row)
cross join lateral jsonb_to_record(f.row) as r(
  n integer, key text, armband text, run_order integer, is_scored boolean,
  is_in_ring boolean, check_in_status text, entry_status text, result_status text,
  held boolean
);

-- What each reader returns, by fixture key. `places`: every key that gets a
-- place (others get none). `tv`: the board's rows in order, `tv_in_ring` the
-- ones it shows in the ring.
create temp table expected as
select $expected$
{
  "places": {"202": 1, "201": 2, "205": 3, "12": 4, "12A": 5, "moveup": 6, "lc-done": 7, "lc-ring": 8, "tie-lo": 9, "tie-hi": 10},
  "tv": ["202", "201", "205", "ci-ring", "flag-ring", "scored-ring", "12", "12A", "moveup", "lc-done", "lc-ring", "tie-lo", "tie-hi", "done-ring", "203", "204", "none", "signed"],
  "tv_in_ring": ["ci-ring", "flag-ring", "scored-ring", "done-ring"]
}
$expected$::jsonb as doc;

-- One dog per row (entries_dog_class_unique_idx). A held row's dog has no
-- registration number for the trial's registry; every other dog has one.
insert into public.dogs (id, name, call_name, breed, owner_id)
select ('00000000-0000-0000-2632-' || lpad(n::text, 12, '0'))::uuid, 'MYK9-2631 ' || key, key,
  'Beagle', '00000000-0000-0000-0000-000002631005'
from fixture;
insert into public.dog_registrations (dog_id, organization, registration_number, is_primary)
select ('00000000-0000-0000-2632-' || lpad(n::text, 12, '0'))::uuid,
  'AKC (American Kennel Club)', 'SR2631-' || n, true
from fixture
where not coalesce(held, false);

-- Inserted as the fixture owner with no caller identity, so the entry trigger
-- would refuse the held (unregistered) dogs; disable it for the fixture only, as
-- myk9_1162_held_entries_packet_test.sql does. The rollback restores it.
alter table public.entries disable trigger trg_entries_require_dog_registration;

insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status,
  payment_status, entry_fee, armband, run_order, is_scored, is_in_ring, check_in_status,
  result_status)
select entry_id, ('00000000-0000-0000-2632-' || lpad(n::text, 12, '0'))::uuid,
  '00000000-0000-0000-0000-000002631004', '00000000-0000-0000-0000-000002631002',
  '00000000-0000-0000-0000-000002631003', coalesce(entry_status, 'confirmed'), 'pending', 25,
  armband, run_order, coalesce(is_scored, false), coalesce(is_in_ring, false),
  coalesce(check_in_status, 'no-status'), coalesce(result_status, 'pending')
from fixture
order by n desc;

-- The fixture means what it says: the server's own held verdict agrees.
do $$
declare
  bad text;
begin
  select string_agg(f.key, ', ') into bad
    from fixture f
    join public.entries e on e.id = f.entry_id
   where public.entry_awaiting_registration_number(e.dog_id, e.class_id, e.entry_status, e.deleted_at)
         is distinct from coalesce(f.held, false)
     -- a declined or terminal entry is never held, whatever its registrations
     and coalesce(f.entry_status, '') not in ('withdrawn', 'scratched', 'absent', 'moved', 'not_accepted');
  if bad is not null then
    raise exception 'FAIL fixture: held verdict differs for %', bad;
  end if;
  raise notice 'PASS fixture: held rows are exactly the ones the server calls held';
end;
$$;

-- 1. Place in line: exactly the expected places, none for any other dog.
do $$
declare
  want jsonb := (select doc -> 'places' from expected);
  got jsonb;
begin
  select coalesce(jsonb_object_agg(f.key, p.place), '{}'::jsonb) into got
    from public.entry_queue_places_for_classes(array['00000000-0000-0000-0000-000002631004']::uuid[]) p
    join fixture f on f.entry_id = p.entry_id;
  if got is distinct from want then
    raise exception 'FAIL places: expected %, got %', want, got;
  end if;
  raise notice 'PASS places: held, pending and finished dogs hold no place; ties break as runOrder.ts';
end;
$$;

-- 2. TV board, read as anon (the public board's caller): the same dogs, in the
-- same order, with the in-ring dogs flagged.
do $$
declare
  want_rows jsonb := (select doc -> 'tv' from expected);
  want_ring jsonb := (select doc -> 'tv_in_ring' from expected);
  got_rows jsonb;
  got_ring jsonb;
begin
  perform set_config('role', 'anon', true);
  create temp table board on commit drop as
    select b.id, b.is_in_ring, row_number() over () as pos
      from public.tv_board_entries('00000000-0000-0000-0000-000002631002',
        array['00000000-0000-0000-0000-000002631004']::uuid[]) b;
  reset role;

  select coalesce(jsonb_agg(f.key order by b.pos), '[]'::jsonb),
         coalesce(jsonb_agg(f.key order by b.pos) filter (where b.is_in_ring), '[]'::jsonb)
    into got_rows, got_ring
    from board b join fixture f on f.entry_id = b.id;
  if got_rows is distinct from want_rows then
    raise exception 'FAIL tv rows: expected %, got %', want_rows, got_rows;
  end if;
  if got_ring is distinct from want_ring then
    raise exception 'FAIL tv in ring: expected %, got %', want_ring, got_ring;
  end if;
  raise notice 'PASS tv board: in-line dogs only, in the shared run order';
end;
$$;

-- 3. MYK9-2780: each reader asks for the registration lookup only for a dog
-- still in line; a dog already out of line (scored, absent, withdrawn, Pending)
-- cannot be held out of it again. Counted with the transaction's own function
-- statistics (entry_awaiting_registration_number is SECURITY DEFINER, so never
-- inlined). The in-line counts come from the line rule itself with held = false,
-- so a change to who is in line moves them with it.
set local track_functions = 'all';
do $$
declare
  fn constant regprocedure :=
    'public.entry_awaiting_registration_number(uuid, uuid, text, timestamptz)'::regprocedure;
  total integer := (select count(*) from fixture);
  want_places integer;
  want_tv integer;
  before bigint;
  got bigint;
begin
  select count(*) filter (where private.run_order_line_state(
           e.entry_status, e.check_in_status, e.result_status, e.is_scored, e.is_in_ring, false
         ) = 'waiting'),
         count(*) filter (where private.run_order_line_state(
           e.entry_status, e.check_in_status, e.result_status, e.is_scored, e.is_in_ring, false
         ) is not null
         or (e.is_scored and e.is_in_ring and private.run_order_line_state(
           e.entry_status,
           case when lower(btrim(e.check_in_status)) = 'completed' then null else e.check_in_status end,
           e.result_status, false, true, false
         ) is not null))
    into want_places, want_tv
    from fixture f join public.entries e on e.id = f.entry_id;
  if want_places >= total or want_tv >= total then
    raise exception 'FAIL lookups: the fixture has no dog out of line (% / % of %)',
      want_places, want_tv, total;
  end if;

  before := coalesce(pg_stat_get_xact_function_calls(fn), 0);
  perform count(*) from public.entry_queue_places_for_classes(
    array['00000000-0000-0000-0000-000002631004']::uuid[]);
  got := coalesce(pg_stat_get_xact_function_calls(fn), 0) - before;
  -- MYK9-3199: place in line runs the registration check inline (inside the same CASE, so still
  -- only for a dog in line), not through the SQL function, so the function is not called at all.
  -- What it returns is pinned by the parity blocks above.
  if got <> 0 then
    raise exception 'FAIL lookups: place in line called the registration function % times, expected 0 (inline)',
      got;
  end if;

  before := coalesce(pg_stat_get_xact_function_calls(fn), 0);
  perform count(*) from public.tv_board_entries('00000000-0000-0000-0000-000002631002',
    array['00000000-0000-0000-0000-000002631004']::uuid[]);
  got := coalesce(pg_stat_get_xact_function_calls(fn), 0) - before;
  if got <> want_tv then
    raise exception 'FAIL lookups: TV board looked up % entries, expected % of %',
      got, want_tv, total;
  end if;
  raise notice 'PASS lookups: registration checked inline for place in line and for % (TV) of % dogs, the ones in line',
    want_tv, total;
end;
$$;

-- 4. Grants on the replaced functions and the new helpers.
do $$
declare
  fn text;
begin
  if has_function_privilege('anon', 'public.entry_queue_places_for_classes(uuid[])', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.entry_queue_places_for_classes(uuid[])', 'EXECUTE') then
    raise exception 'FAIL grants: entry_queue_places_for_classes is callable through the API';
  end if;
  if not has_function_privilege('anon', 'public.tv_board_entries(uuid, uuid[])', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.tv_board_entries(uuid, uuid[])', 'EXECUTE') then
    raise exception 'FAIL grants: the public TV board lost tv_board_entries';
  end if;
  foreach fn in array array[
    'private.run_order_armband_key(text)',
    'private.run_order_line_state(text, text, text, boolean, boolean, boolean)'
  ] loop
    if has_function_privilege('anon', fn, 'EXECUTE')
       or has_function_privilege('authenticated', fn, 'EXECUTE')
       or exists (select 1 from pg_proc p, aclexplode(p.proacl) a
                   where p.oid = fn::regprocedure and a.grantee = 0) then
      raise exception 'FAIL grants: % is callable by an API role or PUBLIC', fn;
    end if;
  end loop;
  raise notice 'PASS grants';
end;
$$;

rollback;
