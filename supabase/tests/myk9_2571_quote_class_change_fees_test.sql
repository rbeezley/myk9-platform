-- MYK9-2571: behavioral test for public.quote_class_change_fees
-- (20261128225300_myk9_2571_quote_class_change_fees.sql).
--
-- Executes the INSTALLED function as each caller tier. Run with psql -X -v
-- ON_ERROR_STOP=1 against a migrated local database; every fixture rolls back.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/myk9_2571_quote_class_change_fees_test.sql
--
-- Show 1: pre-entry $25, day-of $30, junior $15. Classes: A no fee of its own
-- (the show's), B $40, C $20, D $25, H $8 (below the junior fee), G in another show.
-- Covers: regular, day-of, declared junior, desk-override junior (override set,
-- declared false), an A -> B -> C move chain whose declaration is on the root,
-- a cheaper and an equal class, an unpriced class (show 2 has no fees), a broken
-- (cyclic) chain, another show's class dropped, the owner, co-owner and the
-- club's secretary allowed, an outsider and anon refused, the junior step equal
-- to price_entry_fee(..., true) run as the secretary, price_entry_fee still
-- refusing the override from a non-secretary, the grants on the quote and the
-- pricing core, and that nothing is written.

begin;

create function pg_temp.expect(label text, got text, want text)
returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL %: expected %, got %', label, want, got;
  end if;
  raise notice 'PASS %', label;
end;
$$;

insert into public.clubs (id, name)
values ('00000000-0000-0000-0000-000002571001', 'MYK9-2571 Club');

insert into public.shows (id, name, organization, start_date, end_date, club_id, status,
  pre_entry_fee, day_of_show_fee, junior_handler_fee)
values
  ('00000000-0000-0000-0000-000002571002', 'MYK9-2571 Show', 'AKC', current_date + 7,
   current_date + 7, '00000000-0000-0000-0000-000002571001', 'published', 25, 30, 15),
  ('00000000-0000-0000-0000-000002571003', 'MYK9-2571 No-fee Show', 'AKC', current_date + 7,
   current_date + 7, '00000000-0000-0000-0000-000002571001', 'published', null, null, null);

insert into public.trials (id, show_id, name, date, registry_id)
values
  ('00000000-0000-0000-0000-000002571004', '00000000-0000-0000-0000-000002571002',
   'MYK9-2571 Trial', current_date + 7, 'AKC'),
  ('00000000-0000-0000-0000-000002571005', '00000000-0000-0000-0000-000002571003',
   'MYK9-2571 No-fee Trial', current_date + 7, 'AKC');

-- 11 A (show's fee), 12 B $40, 13 C $20, 14 D $25, 15 E and 16 F unpriced in
-- show 2. G is show 2's F, asked from a show 1 entry, so it must be dropped.
insert into public.classes (id, trial_id, name, status, entry_fee)
values
  ('00000000-0000-0000-0000-000002571011', '00000000-0000-0000-0000-000002571004', 'Container Novice A', 'upcoming', null),
  ('00000000-0000-0000-0000-000002571012', '00000000-0000-0000-0000-000002571004', 'Container Advanced A', 'upcoming', 40),
  ('00000000-0000-0000-0000-000002571013', '00000000-0000-0000-0000-000002571004', 'Container Excellent A', 'upcoming', 20),
  ('00000000-0000-0000-0000-000002571014', '00000000-0000-0000-0000-000002571004', 'Container Master A', 'upcoming', 25),
  ('00000000-0000-0000-0000-000002571015', '00000000-0000-0000-0000-000002571005', 'Interior Novice A', 'upcoming', null),
  ('00000000-0000-0000-0000-000002571016', '00000000-0000-0000-0000-000002571005', 'Interior Advanced A', 'upcoming', null);

-- H $8: below the $15 junior fee on both tiers ($13 day-of), so the junior LEAST
-- picks the class fee here and nowhere else. MYK9-1975 refuses such a class at
-- setup, but its triggers are AFTER INSERT/UPDATE of a fee and leave existing rows
-- alone, so a show already over the limit still prices through the LEAST safety
-- net. The fixture stands in for that row by skipping the setup check for this one
-- insert (rolled back with the file).
alter table public.classes disable trigger trg_classes_junior_fee_limit;
insert into public.classes (id, trial_id, name, status, entry_fee)
values ('00000000-0000-0000-0000-000002571017', '00000000-0000-0000-0000-000002571004',
  'Buried Novice A', 'upcoming', 8);
alter table public.classes enable trigger trg_classes_junior_fee_limit;

-- Persons 1 owner, 2 co-owner, 3 outsider, 4 club secretary.
insert into public.people (id, first_name, last_name, auth_user_id)
select ('00000000-0000-0000-0000-00000257110' || n)::uuid, 'MYK9-2571', 'Person ' || n,
  ('00000000-0000-0000-0000-00000257120' || n)::uuid
from generate_series(1, 4) n;

insert into public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
select '00000000-0000-0000-0000-000002571104', id,
  '00000000-0000-0000-0000-000002571001', true,
  '00000000-0000-0000-0000-000002571204'
from public.roles where name = 'secretary';

-- One dog per entry, owner 1, co-owner 2.
insert into public.dogs (id, name, call_name, breed, owner_id, co_owner_id)
select ('00000000-0000-0000-0000-0000025713' || n)::uuid, 'MYK9-2571 Dog ' || n, 'Dog' || n,
  'Beagle', '00000000-0000-0000-0000-000002571101', '00000000-0000-0000-0000-000002571102'
from generate_series(21, 34) n;

insert into public.dog_registrations (dog_id, organization, registration_number, is_primary)
select ('00000000-0000-0000-0000-0000025713' || n)::uuid, 'AKC (American Kennel Club)',
  'SR2571' || n, true
from generate_series(21, 34) n;

-- 31 regular, 32 day-of, 33 declared junior, 34 desk-override junior (declared
-- false), 35 -> 36 -> 37 a chain (root 35 declared, now in C), 38 in show 2,
-- 39 / 40 a cycle.
insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status,
  payment_status, entry_fee, check_in_status, is_scored, is_day_of_show,
  junior_fee_declared, junior_fee_override_by)
values
  ('00000000-0000-0000-0000-000002571031', '00000000-0000-0000-0000-000002571321', '00000000-0000-0000-0000-000002571011',
   '00000000-0000-0000-0000-000002571002', '00000000-0000-0000-0000-000002571004', 'confirmed', 'pending', 25, 'no-status', false, false, false, null),
  ('00000000-0000-0000-0000-000002571032', '00000000-0000-0000-0000-000002571322', '00000000-0000-0000-0000-000002571011',
   '00000000-0000-0000-0000-000002571002', '00000000-0000-0000-0000-000002571004', 'confirmed', 'pending', 30, 'no-status', false, true, false, null),
  ('00000000-0000-0000-0000-000002571033', '00000000-0000-0000-0000-000002571323', '00000000-0000-0000-0000-000002571011',
   '00000000-0000-0000-0000-000002571002', '00000000-0000-0000-0000-000002571004', 'confirmed', 'pending', 15, 'no-status', false, false, true, null),
  ('00000000-0000-0000-0000-000002571034', '00000000-0000-0000-0000-000002571324', '00000000-0000-0000-0000-000002571011',
   '00000000-0000-0000-0000-000002571002', '00000000-0000-0000-0000-000002571004', 'confirmed', 'pending', 15, 'no-status', false, false, false,
   '00000000-0000-0000-0000-000002571104'),
  ('00000000-0000-0000-0000-000002571035', '00000000-0000-0000-0000-000002571325', '00000000-0000-0000-0000-000002571011',
   '00000000-0000-0000-0000-000002571002', '00000000-0000-0000-0000-000002571004', 'moved', 'pending', 15, 'no-status', false, false, true, null),
  ('00000000-0000-0000-0000-000002571038', '00000000-0000-0000-0000-000002571328', '00000000-0000-0000-0000-000002571015',
   '00000000-0000-0000-0000-000002571003', '00000000-0000-0000-0000-000002571005', 'confirmed', 'pending', 0, 'no-status', false, false, false, null),
  ('00000000-0000-0000-0000-000002571039', '00000000-0000-0000-0000-000002571329', '00000000-0000-0000-0000-000002571011',
   '00000000-0000-0000-0000-000002571002', '00000000-0000-0000-0000-000002571004', 'confirmed', 'pending', 0, 'no-status', false, false, false, null),
  ('00000000-0000-0000-0000-000002571040', '00000000-0000-0000-0000-000002571330', '00000000-0000-0000-0000-000002571011',
   '00000000-0000-0000-0000-000002571002', '00000000-0000-0000-0000-000002571004', 'moved', 'pending', 0, 'no-status', false, false, false, null);

-- 41 declared junior and 42 declared junior day-of, 43 desk override and 44 desk
-- override day-of, all in H ($8), where the junior LEAST keeps the class fee.
insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status,
  payment_status, entry_fee, check_in_status, is_scored, is_day_of_show,
  junior_fee_declared, junior_fee_override_by)
select ('00000000-0000-0000-0000-0000025710' || n)::uuid,
       ('00000000-0000-0000-0000-0000025713' || (n - 10))::uuid,
       '00000000-0000-0000-0000-000002571017', '00000000-0000-0000-0000-000002571002',
       '00000000-0000-0000-0000-000002571004', 'confirmed', 'pending', 8, 'no-status', false,
       n in (42, 44), n in (41, 42),
       case when n in (43, 44) then '00000000-0000-0000-0000-000002571104'::uuid end
from generate_series(41, 44) n;

-- The chain's destinations are money-neutral and carry no declaration, as
-- move_up_entry writes them (it copies is_day_of_show only).
insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status,
  payment_status, entry_fee, check_in_status, is_scored, is_day_of_show,
  junior_fee_declared, moved_from_entry_id)
values
  ('00000000-0000-0000-0000-000002571036', '00000000-0000-0000-0000-000002571326', '00000000-0000-0000-0000-000002571012',
   '00000000-0000-0000-0000-000002571002', '00000000-0000-0000-0000-000002571004', 'moved', 'pending', 0, 'no-status', false, false, false,
   '00000000-0000-0000-0000-000002571035'),
  ('00000000-0000-0000-0000-000002571037', '00000000-0000-0000-0000-000002571327', '00000000-0000-0000-0000-000002571013',
   '00000000-0000-0000-0000-000002571002', '00000000-0000-0000-0000-000002571004', 'confirmed', 'pending', 0, 'no-status', false, false, false,
   '00000000-0000-0000-0000-000002571036');

update public.entries set moved_from_entry_id = '00000000-0000-0000-0000-000002571040'
 where id = '00000000-0000-0000-0000-000002571039';
update public.entries set moved_from_entry_id = '00000000-0000-0000-0000-000002571039'
 where id = '00000000-0000-0000-0000-000002571040';

-- Fixtures written directly can be re-stamped by entry triggers; pin what the
-- cases depend on before reading anything.
select pg_temp.expect('fixture: the desk override is stored',
  (select (junior_fee_override_by is not null and junior_fee_declared = false)::text
     from public.entries where id = '00000000-0000-0000-0000-000002571034'), 'true');
select pg_temp.expect('fixture: the chain root is declared',
  (select junior_fee_declared::text from public.entries
    where id = '00000000-0000-0000-0000-000002571035'), 'true');

-- The quote as `caller`, as {class_id: "from|to"}; NULL fees read as "null".
create function pg_temp.quote(caller uuid, entry uuid, targets uuid[])
returns jsonb language plpgsql as $$
declare
  v jsonb;
begin
  perform set_config('request.jwt.claim.sub', caller::text, true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', caller, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select coalesce(jsonb_object_agg(q.to_class_id::text,
           coalesce(q.from_fee::numeric(10,2)::text, 'null') || '|' ||
           coalesce(q.to_fee::numeric(10,2)::text, 'null')), '{}'::jsonb)
    into v
    from public.quote_class_change_fees(entry, targets) q;
  reset role;
  return v;
exception when others then
  reset role;
  raise;
end;
$$;

create function pg_temp.refused(label text, caller uuid, caller_role text, entry uuid)
returns void language plpgsql as $$
declare
  v_state text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(caller::text, ''), true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', caller, 'role', caller_role)::text, true);
  perform set_config('role', caller_role, true);
  begin
    perform * from public.quote_class_change_fees(entry,
      array['00000000-0000-0000-0000-000002571012'::uuid]);
  exception when others then
    v_state := sqlstate;
  end;
  reset role;
  if v_state is distinct from '42501' then
    raise exception 'FAIL %: expected 42501, got %', label, coalesce(v_state, 'no error');
  end if;
  raise notice 'PASS %', label;
end;
$$;

create temp table before_entries on commit drop as
  select jsonb_object_agg(e.id::text, to_jsonb(e)) as rows
    from public.entries e
   where e.show_id in ('00000000-0000-0000-0000-000002571002', '00000000-0000-0000-0000-000002571003');
create temp table before_refunds on commit drop as
  select count(*) as n from public.refund_requests;

-- B $40, C $20 (cheaper), D $25 (equal to the show's), G another show's class.
create temp table asked on commit drop as
  select array[
    '00000000-0000-0000-0000-000002571012',
    '00000000-0000-0000-0000-000002571013',
    '00000000-0000-0000-0000-000002571014',
    '00000000-0000-0000-0000-000002571016'
  ]::uuid[] as ids;

-- ---- Regular ---------------------------------------------------------------
select pg_temp.expect('regular: dearer, cheaper, equal; another show''s class dropped',
  pg_temp.quote('00000000-0000-0000-0000-000002571201', '00000000-0000-0000-0000-000002571031',
    (select ids from asked))::text,
  jsonb_build_object(
    '00000000-0000-0000-0000-000002571012', '25.00|40.00',
    '00000000-0000-0000-0000-000002571013', '25.00|20.00',
    '00000000-0000-0000-0000-000002571014', '25.00|25.00')::text);

-- ---- Day-of: the show's day-of fee, and the surcharge on a class's own fee --
select pg_temp.expect('day-of',
  pg_temp.quote('00000000-0000-0000-0000-000002571201', '00000000-0000-0000-0000-000002571032',
    (select ids from asked))::text,
  jsonb_build_object(
    '00000000-0000-0000-0000-000002571012', '30.00|45.00',
    '00000000-0000-0000-0000-000002571013', '30.00|25.00',
    '00000000-0000-0000-0000-000002571014', '30.00|30.00')::text);

-- ---- Junior: declared, and the desk override with no declaration -----------
select pg_temp.expect('declared junior: the junior fee on both sides',
  pg_temp.quote('00000000-0000-0000-0000-000002571201', '00000000-0000-0000-0000-000002571033',
    (select ids from asked))::text,
  jsonb_build_object(
    '00000000-0000-0000-0000-000002571012', '15.00|15.00',
    '00000000-0000-0000-0000-000002571013', '15.00|15.00',
    '00000000-0000-0000-0000-000002571014', '15.00|15.00')::text);

select pg_temp.expect('desk-override junior (declared false)',
  pg_temp.quote('00000000-0000-0000-0000-000002571201', '00000000-0000-0000-0000-000002571034',
    (select ids from asked))::text,
  jsonb_build_object(
    '00000000-0000-0000-0000-000002571012', '15.00|15.00',
    '00000000-0000-0000-0000-000002571013', '15.00|15.00',
    '00000000-0000-0000-0000-000002571014', '15.00|15.00')::text);

-- The junior step is price_entry_fee's own. Each pin quotes as the owner, then
-- prices the same entry in the same classes with price_entry_fee(..., true) as
-- the show's secretary, and the two must match class by class. Without the
-- LEAST the from fee of the H entries (8 / 13) and the to fee of H (8) would
-- read 15.
create function pg_temp.pin_junior(label text, entry uuid, targets uuid[])
returns void language plpgsql as $$
declare
  v_got jsonb;
  v_want jsonb;
  v_class uuid;
  v_day_of boolean;
begin
  v_got := pg_temp.quote('00000000-0000-0000-0000-000002571201', entry, targets);
  select e.class_id, coalesce(e.is_day_of_show, false) into v_class, v_day_of
    from public.entries e where e.id = entry;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002571204', true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', '00000000-0000-0000-0000-000002571204', 'role', 'authenticated')::text,
    true);
  select jsonb_object_agg(t.id::text,
           (select p.fee from private.price_entry_fee(
              '00000000-0000-0000-0000-000002571002', v_class, v_day_of, true) p)::numeric(10,2)::text
           || '|' ||
           (select p.fee from private.price_entry_fee(
              '00000000-0000-0000-0000-000002571002', t.id, v_day_of, true) p)::numeric(10,2)::text)
    into v_want
    from unnest(targets) t(id);
  perform pg_temp.expect(label, v_got::text, v_want::text);
end;
$$;

create function pg_temp.junior_override_state(caller uuid)
returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', caller::text, true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', caller, 'role', 'authenticated')::text, true);
  perform * from private.price_entry_fee('00000000-0000-0000-0000-000002571002',
    '00000000-0000-0000-0000-000002571012', false, true);
  return 'no error';
exception when others then
  return sqlstate;
end;
$$;

create temp table asked_junior on commit drop as
  select array[
    '00000000-0000-0000-0000-000002571011',
    '00000000-0000-0000-0000-000002571012',
    '00000000-0000-0000-0000-000002571013',
    '00000000-0000-0000-0000-000002571014',
    '00000000-0000-0000-0000-000002571017'
  ]::uuid[] as ids;

select pg_temp.pin_junior('junior pin: declared, regular, from A',
  '00000000-0000-0000-0000-000002571033', (select ids from asked_junior));
select pg_temp.pin_junior('junior pin: desk override, regular, from A',
  '00000000-0000-0000-0000-000002571034', (select ids from asked_junior));
select pg_temp.pin_junior('junior pin: declared, regular, from H',
  '00000000-0000-0000-0000-000002571041', (select ids from asked_junior));
select pg_temp.pin_junior('junior pin: declared, day-of, from H',
  '00000000-0000-0000-0000-000002571042', (select ids from asked_junior));
select pg_temp.pin_junior('junior pin: desk override, regular, from H',
  '00000000-0000-0000-0000-000002571043', (select ids from asked_junior));
select pg_temp.pin_junior('junior pin: desk override, day-of, from H',
  '00000000-0000-0000-0000-000002571044', (select ids from asked_junior));

select pg_temp.expect('a junior entry quotes the $8 class at 8, not the $15 junior fee',
  pg_temp.quote('00000000-0000-0000-0000-000002571201', '00000000-0000-0000-0000-000002571033',
    array['00000000-0000-0000-0000-000002571017']::uuid[])::text,
  jsonb_build_object('00000000-0000-0000-0000-000002571017', '15.00|8.00')::text);
select pg_temp.expect('a day-of junior entry in the $8 class quotes 13, not 15',
  pg_temp.quote('00000000-0000-0000-0000-000002571201', '00000000-0000-0000-0000-000002571042',
    array['00000000-0000-0000-0000-000002571012']::uuid[])::text,
  jsonb_build_object('00000000-0000-0000-0000-000002571012', '13.00|15.00')::text);

-- ---- A -> B -> C: the tier is the root's ------------------------------------
select pg_temp.expect('a chain is priced by its root''s junior declaration',
  pg_temp.quote('00000000-0000-0000-0000-000002571201', '00000000-0000-0000-0000-000002571037',
    array['00000000-0000-0000-0000-000002571012']::uuid[])::text,
  jsonb_build_object('00000000-0000-0000-0000-000002571012', '15.00|15.00')::text);

-- ---- A cycle cannot reach a root: no quote ----------------------------------
select pg_temp.expect('a cyclic chain quotes nothing',
  pg_temp.quote('00000000-0000-0000-0000-000002571201', '00000000-0000-0000-0000-000002571039',
    array['00000000-0000-0000-0000-000002571012']::uuid[])::text,
  '{}');

-- ---- Unpriced: a show with no fees and classes without their own -----------
select pg_temp.expect('an unpriced class is NULL, never 0',
  pg_temp.quote('00000000-0000-0000-0000-000002571201', '00000000-0000-0000-0000-000002571038',
    array['00000000-0000-0000-0000-000002571016', '00000000-0000-0000-0000-000002571012']::uuid[])::text,
  jsonb_build_object('00000000-0000-0000-0000-000002571016', 'null|null')::text);

-- ---- Who may ask -------------------------------------------------------------
select pg_temp.expect('the co-owner may quote',
  pg_temp.quote('00000000-0000-0000-0000-000002571202', '00000000-0000-0000-0000-000002571031',
    array['00000000-0000-0000-0000-000002571012']::uuid[])::text,
  jsonb_build_object('00000000-0000-0000-0000-000002571012', '25.00|40.00')::text);

select pg_temp.expect('the club''s secretary may quote',
  pg_temp.quote('00000000-0000-0000-0000-000002571204', '00000000-0000-0000-0000-000002571034',
    array['00000000-0000-0000-0000-000002571012']::uuid[])::text,
  jsonb_build_object('00000000-0000-0000-0000-000002571012', '15.00|15.00')::text);

select pg_temp.refused('an outsider is refused', '00000000-0000-0000-0000-000002571203',
  'authenticated', '00000000-0000-0000-0000-000002571031');
select pg_temp.refused('a caller with no person row is refused',
  '00000000-0000-0000-0000-000002571299', 'authenticated', '00000000-0000-0000-0000-000002571031');
select pg_temp.refused('anon cannot execute it', null, 'anon',
  '00000000-0000-0000-0000-000002571031');

-- ---- Grants and no writes ----------------------------------------------------
-- ---- The batch: the same function per pair ------------------------------------
-- The batch as `caller`, as {"entry:class": "from|to"}, or the SQLSTATE it raised.
create function pg_temp.batch(caller uuid, caller_role text, entries uuid[], targets uuid[])
returns text language plpgsql as $$
declare
  v jsonb;
begin
  perform set_config('request.jwt.claim.sub', coalesce(caller::text, ''), true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', caller, 'role', caller_role)::text, true);
  perform set_config('role', caller_role, true);
  select coalesce(jsonb_object_agg(q.entry_id::text || ':' || q.to_class_id::text,
           coalesce(q.from_fee::numeric(10,2)::text, 'null') || '|' ||
           coalesce(q.to_fee::numeric(10,2)::text, 'null')), '{}'::jsonb)
    into v
    from public.quote_class_change_fees_batch(entries, targets) q;
  reset role;
  return v::text;
exception when others then
  reset role;
  return sqlstate;
end;
$$;

select pg_temp.expect('batch: two pairs price exactly as two single calls',
  pg_temp.batch('00000000-0000-0000-0000-000002571201', 'authenticated',
    array['00000000-0000-0000-0000-000002571031', '00000000-0000-0000-0000-000002571032']::uuid[],
    array['00000000-0000-0000-0000-000002571012', '00000000-0000-0000-0000-000002571013']::uuid[]),
  jsonb_build_object(
    '00000000-0000-0000-0000-000002571031:00000000-0000-0000-0000-000002571012',
    pg_temp.quote('00000000-0000-0000-0000-000002571201', '00000000-0000-0000-0000-000002571031',
      array['00000000-0000-0000-0000-000002571012']::uuid[])->>'00000000-0000-0000-0000-000002571012',
    '00000000-0000-0000-0000-000002571032:00000000-0000-0000-0000-000002571013',
    pg_temp.quote('00000000-0000-0000-0000-000002571201', '00000000-0000-0000-0000-000002571032',
      array['00000000-0000-0000-0000-000002571013']::uuid[])->>'00000000-0000-0000-0000-000002571013'
  )::text);
select pg_temp.expect('batch: the two pairs are the regular and day-of fees',
  pg_temp.batch('00000000-0000-0000-0000-000002571201', 'authenticated',
    array['00000000-0000-0000-0000-000002571031', '00000000-0000-0000-0000-000002571032']::uuid[],
    array['00000000-0000-0000-0000-000002571012', '00000000-0000-0000-0000-000002571013']::uuid[]),
  jsonb_build_object(
    '00000000-0000-0000-0000-000002571031:00000000-0000-0000-0000-000002571012', '25.00|40.00',
    '00000000-0000-0000-0000-000002571032:00000000-0000-0000-0000-000002571013', '30.00|25.00')::text);
select pg_temp.expect('batch: arrays of different lengths raise 22023',
  pg_temp.batch('00000000-0000-0000-0000-000002571201', 'authenticated',
    array['00000000-0000-0000-0000-000002571031', '00000000-0000-0000-0000-000002571032']::uuid[],
    array['00000000-0000-0000-0000-000002571012']::uuid[]),
  '22023');
select pg_temp.expect('batch: more than 200 pairs raise 22023',
  pg_temp.batch('00000000-0000-0000-0000-000002571201', 'authenticated',
    array_fill('00000000-0000-0000-0000-000002571031'::uuid, array[201]),
    array_fill('00000000-0000-0000-0000-000002571012'::uuid, array[201])),
  '22023');
select pg_temp.expect('batch: an outsider is refused with 42501',
  pg_temp.batch('00000000-0000-0000-0000-000002571203', 'authenticated',
    array['00000000-0000-0000-0000-000002571031']::uuid[],
    array['00000000-0000-0000-0000-000002571012']::uuid[]),
  '42501');
select pg_temp.expect('batch: anon cannot execute it',
  pg_temp.batch(null, 'anon',
    array['00000000-0000-0000-0000-000002571031']::uuid[],
    array['00000000-0000-0000-0000-000002571012']::uuid[]),
  '42501');
select pg_temp.expect('grants: the batch is authenticated only',
  (has_function_privilege('anon', 'public.quote_class_change_fees_batch(uuid[], uuid[])', 'execute')::text
   || ',' ||
   has_function_privilege('service_role', 'public.quote_class_change_fees_batch(uuid[], uuid[])', 'execute')::text
   || ',' ||
   has_function_privilege('authenticated', 'public.quote_class_change_fees_batch(uuid[], uuid[])', 'execute')::text),
  'false,false,true');

select pg_temp.expect('grants: the quote is authenticated only',
  (has_function_privilege('anon', 'public.quote_class_change_fees(uuid, uuid[])', 'execute')::text
   || ',' ||
   has_function_privilege('service_role', 'public.quote_class_change_fees(uuid, uuid[])', 'execute')::text
   || ',' ||
   has_function_privilege('authenticated', 'public.quote_class_change_fees(uuid, uuid[])', 'execute')::text),
  'false,false,true');
select pg_temp.expect('grants: no API role may run the pricing core or price_entry_fee',
  (select string_agg(has_function_privilege(r, f, 'execute')::text, ',' order by f, r)
     from unnest(array['anon', 'authenticated', 'service_role']) r,
          unnest(array['private.price_entry_fee_core(uuid, uuid, boolean, boolean)',
                       'private.price_entry_fee(uuid, uuid, boolean, boolean)']) f),
  'false,false,false,false,false,false');
select pg_temp.expect('price_entry_fee still refuses the override from a non-secretary',
  (select pg_temp.junior_override_state('00000000-0000-0000-0000-000002571201')),
  '42501');

select pg_temp.expect('no entry changed',
  ((select jsonb_object_agg(e.id::text, to_jsonb(e)) from public.entries e
     where e.show_id in ('00000000-0000-0000-0000-000002571002', '00000000-0000-0000-0000-000002571003'))
   = (select rows from before_entries))::text,
  'true');
select pg_temp.expect('no refund request written',
  ((select count(*) from public.refund_requests) = (select n from before_refunds))::text,
  'true');

rollback;
