-- MYK9-2331: behavioral test for 20261208023700_myk9_2331_volunteer_self_offer.sql.
--
-- Fixtures: a published show P, a draft show D and a completed show C. Person X and person
-- Y each have a real account; Z is an anonymous (ringside) session. Club secretary S manages P.
--
-- Asserts:
--   1. Grants: anon cannot execute any of the three functions; authenticated can.
--   2. X offers on P: one volunteers row linked to X's own people row, self_offered, and
--      the status reads 'offered'. A second offer returns the same row (still one row).
--   3. Offers on a draft show and a completed show are refused (42501); so is an
--      anonymous session, and anon (permission denied).
--   4. X cannot write volunteers directly (insert refused; delete touches nothing), and Y
--      taking back an offer never touches X's row.
--   5. X's take-back is refused (23514, hint volunteer_offer_has_jobs) while the secretary
--      has given X a job, and works once the job is removed.
--   6. A row the secretary added for Y reads 'listed': offering returns it without a second
--      row, and a take-back removes nothing.
--
--   7. The show's last day is judged in the show's own zone: ended yesterday refused, last day
--      accepted in UTC+14 and UTC-12 zones, the day after refused, and no rows from refusals.
--
-- Run with psql -X -v ON_ERROR_STOP=1 after migrations. All fixtures roll back.

begin;

insert into public.roles (id, name, description, is_system)
values ('00000000-0000-0000-0000-000002331801', 'secretary', 'MYK9-2331 fixture', true)
on conflict (name) do nothing;

insert into public.clubs (id, name)
values ('00000000-0000-0000-0000-000002331001', 'MYK9-2331 Club');

insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
values
  ('00000000-0000-0000-0000-000002331021', 'MYK9-2331 Published', 'AKC', current_date, current_date, '00000000-0000-0000-0000-000002331001', 'published'),
  ('00000000-0000-0000-0000-000002331022', 'MYK9-2331 Draft', 'AKC', current_date, current_date, '00000000-0000-0000-0000-000002331001', 'draft'),
  ('00000000-0000-0000-0000-000002331023', 'MYK9-2331 Completed', 'AKC', current_date, current_date, '00000000-0000-0000-0000-000002331001', 'completed');

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
values
  ('00000000-0000-0000-0000-000002331101', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2331-x@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000002331102', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2331-y@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000002331103', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-2331-s@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000002331104', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', null, '', null, now(), now(), '{}', '{}', false, false, true);

-- Rework fixtures (trg_derive_show_dates sets end_date from the trial dates, so the trial date
-- carries each case): the show's last day is judged in the show's own zone (first trial's).
-- E = ended yesterday in the default zone (America/New_York, no trial); K = Kiritimati (UTC+14), last day = its local today;
-- W = Etc/GMT+12 (UTC-12), last day = its local today; KY = Kiritimati, last day = its local yesterday.
insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
values
  ('00000000-0000-0000-0000-000002331031', 'MYK9-2331 Ended', 'AKC', current_date - 3, (now() at time zone 'America/New_York')::date - 1, '00000000-0000-0000-0000-000002331001', 'published'),
  ('00000000-0000-0000-0000-000002331032', 'MYK9-2331 Kiritimati last day', 'AKC', current_date - 3, (now() at time zone 'Pacific/Kiritimati')::date, '00000000-0000-0000-0000-000002331001', 'published'),
  ('00000000-0000-0000-0000-000002331033', 'MYK9-2331 West last day', 'AKC', current_date - 3, (now() at time zone 'Etc/GMT+12')::date, '00000000-0000-0000-0000-000002331001', 'published'),
  ('00000000-0000-0000-0000-000002331034', 'MYK9-2331 Kiritimati yesterday', 'AKC', current_date - 3, (now() at time zone 'Pacific/Kiritimati')::date - 1, '00000000-0000-0000-0000-000002331001', 'published');
insert into public.trials (id, show_id, name, date, registry_id, timezone)
values
  ('00000000-0000-0000-0000-000002331041', '00000000-0000-0000-0000-000002331032', 'K', (now() at time zone 'Pacific/Kiritimati')::date, 'AKC', 'Pacific/Kiritimati'),
  ('00000000-0000-0000-0000-000002331042', '00000000-0000-0000-0000-000002331033', 'W', (now() at time zone 'Etc/GMT+12')::date, 'AKC', 'Etc/GMT+12'),
  ('00000000-0000-0000-0000-000002331043', '00000000-0000-0000-0000-000002331034', 'KY', (now() at time zone 'Pacific/Kiritimati')::date - 1, 'AKC', 'Pacific/Kiritimati');

-- A trigger on auth.users creates each person's people row; name them for the assertions.
update public.people set first_name = 'Xena', last_name = 'Offerer', email = 'myk9-2331-x@example.test'
  where auth_user_id = '00000000-0000-0000-0000-000002331101';
update public.people set first_name = 'Yuri', last_name = 'Listed', email = 'myk9-2331-y@example.test'
  where auth_user_id = '00000000-0000-0000-0000-000002331102';
update public.people set first_name = 'Sam', last_name = 'Secretary', email = 'myk9-2331-s@example.test'
  where auth_user_id = '00000000-0000-0000-0000-000002331103';

create function pg_temp.person_of(auth_id uuid) returns uuid language sql as
  $$ select id from public.people where auth_user_id = auth_id $$;

insert into public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
select pg_temp.person_of('00000000-0000-0000-0000-000002331103'), r.id, '00000000-0000-0000-0000-000002331001', true,
       '00000000-0000-0000-0000-000002331103'
from public.roles r where r.name = 'secretary';

-- Runs one statement as `caller` (role `r`) through the claims PostgREST sets.
-- Returns the scalar result as text, or the SQLSTATE (plus hint) when it failed.
create function pg_temp.run_as(caller uuid, r text, stmt text, anonymous boolean default false)
returns text language plpgsql as $$
declare
  v_out text;
  v_hint text;
begin
  perform set_config('request.jwt.claim.sub', caller::text, true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', caller, 'role', r, 'is_anonymous', anonymous)::text, true);
  perform set_config('role', r, true);
  begin
    execute stmt into v_out;
  exception when others then
    get stacked diagnostics v_hint = pg_exception_hint;
    v_out := sqlstate || coalesce(':' || nullif(v_hint, ''), '');
  end;
  reset role;
  return coalesce(v_out, 'null');
end;
$$;

create function pg_temp.expect(label text, got text, want text)
returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL %: expected %, got %', label, want, got;
  end if;
  raise notice 'PASS %', label;
end;
$$;

do $$
declare
  x constant uuid := '00000000-0000-0000-0000-000002331101';
  y constant uuid := '00000000-0000-0000-0000-000002331102';
  s constant uuid := '00000000-0000-0000-0000-000002331103';
  z constant uuid := '00000000-0000-0000-0000-000002331104';
  p constant text := '00000000-0000-0000-0000-000002331021';
  d constant text := '00000000-0000-0000-0000-000002331022';
  c constant text := '00000000-0000-0000-0000-000002331023';
  first_id text;
  n bigint;
begin
  -- 1. grants -------------------------------------------------------------------------
  perform pg_temp.expect('anon cannot execute offer_to_volunteer',
    has_function_privilege('anon', 'public.offer_to_volunteer(uuid)', 'execute')::text, 'false');
  perform pg_temp.expect('anon cannot execute withdraw_volunteer_offer',
    has_function_privilege('anon', 'public.withdraw_volunteer_offer(uuid)', 'execute')::text, 'false');
  perform pg_temp.expect('anon cannot execute volunteer_offer_status',
    has_function_privilege('anon', 'public.volunteer_offer_status(uuid)', 'execute')::text, 'false');
  perform pg_temp.expect('authenticated can execute offer_to_volunteer',
    has_function_privilege('authenticated', 'public.offer_to_volunteer(uuid)', 'execute')::text, 'true');
  perform pg_temp.expect('private person helper is closed to authenticated',
    has_function_privilege('authenticated', 'private.volunteer_offer_person_id()', 'execute')::text, 'false');

  -- 2. offering ------------------------------------------------------------------------
  perform pg_temp.expect('status before offering',
    pg_temp.run_as(x, 'authenticated', format('select public.volunteer_offer_status(%L)', p)), 'none');
  first_id := pg_temp.run_as(x, 'authenticated', format('select public.offer_to_volunteer(%L)', p));
  select count(*) into n from public.volunteers
    where show_id = p::uuid and person_id = pg_temp.person_of(x)
      and self_offered and name = 'Xena Offerer' and id::text = first_id;
  perform pg_temp.expect('X offer creates one self-offered row linked to X', n::text, '1');
  perform pg_temp.expect('offering twice returns the same row',
    pg_temp.run_as(x, 'authenticated', format('select public.offer_to_volunteer(%L)', p)), first_id);
  select count(*) into n from public.volunteers where show_id = p::uuid;
  perform pg_temp.expect('still one volunteers row on the show', n::text, '1');
  perform pg_temp.expect('status after offering',
    pg_temp.run_as(x, 'authenticated', format('select public.volunteer_offer_status(%L)', p)), 'offered');
  perform pg_temp.expect('Y does not see X as offered',
    pg_temp.run_as(y, 'authenticated', format('select public.volunteer_offer_status(%L)', p)), 'none');

  -- 3. refusals ------------------------------------------------------------------------
  perform pg_temp.expect('offer on a draft show is refused',
    pg_temp.run_as(x, 'authenticated', format('select public.offer_to_volunteer(%L)', d)), '42501');
  perform pg_temp.expect('offer on a completed show is refused',
    pg_temp.run_as(x, 'authenticated', format('select public.offer_to_volunteer(%L)', c)), '42501');
  perform pg_temp.expect('anonymous session is refused',
    pg_temp.run_as(z, 'authenticated', format('select public.offer_to_volunteer(%L)', p), true), '42501');
  perform pg_temp.expect('anon role is refused (permission denied)',
    pg_temp.run_as(x, 'anon', format('select public.offer_to_volunteer(%L)', p)), '42501');

  -- 3b. the show's last day, in the show's own zone ---------------------------------------
  perform pg_temp.expect('show that ended yesterday is refused',
    pg_temp.run_as(x, 'authenticated', format('select public.offer_to_volunteer(%L)', '00000000-0000-0000-0000-000002331031')), '42501');
  perform pg_temp.expect('last day in UTC+14 is accepted',
    (pg_temp.run_as(x, 'authenticated', format('select public.offer_to_volunteer(%L)', '00000000-0000-0000-0000-000002331032')) ~ '^[0-9a-f-]{36}$')::text, 'true');
  perform pg_temp.expect('last day in UTC-12 is accepted',
    (pg_temp.run_as(x, 'authenticated', format('select public.offer_to_volunteer(%L)', '00000000-0000-0000-0000-000002331033')) ~ '^[0-9a-f-]{36}$')::text, 'true');
  perform pg_temp.expect('day after the last day in UTC+14 is refused',
    pg_temp.run_as(x, 'authenticated', format('select public.offer_to_volunteer(%L)', '00000000-0000-0000-0000-000002331034')), '42501');
  select count(*) into n from public.volunteers where show_id in
    ('00000000-0000-0000-0000-000002331031','00000000-0000-0000-0000-000002331034');
  perform pg_temp.expect('refused offers created no rows', n::text, '0');

  -- 4. direct writes stay closed ---------------------------------------------------------
  perform pg_temp.expect('X cannot insert a volunteers row directly',
    pg_temp.run_as(x, 'authenticated', format($q$insert into public.volunteers (name, show_id, person_id, self_offered)
      values ('x', %L, '%s', true) returning 'ok'$q$, p, pg_temp.person_of(x))), '42501');
  perform pg_temp.expect('X cannot delete a volunteers row directly',
    pg_temp.run_as(x, 'authenticated', $q$with d as (delete from public.volunteers returning 1) select count(*)::text from d$q$), '0');
  perform pg_temp.expect('Y take-back does not touch X',
    pg_temp.run_as(y, 'authenticated', format('select public.withdraw_volunteer_offer(%L)', p)), 'false');
  select count(*) into n from public.volunteers where id::text = first_id;
  perform pg_temp.expect('X row survived', n::text, '1');

  -- 5. take-back with a job ----------------------------------------------------------------
  insert into public.volunteer_general_assignments (id, volunteer_id, show_id, role_name)
  values ('00000000-0000-0000-0000-000002331061', first_id::uuid, p::uuid, 'Hospitality');
  perform pg_temp.expect('take-back refused while a job exists',
    pg_temp.run_as(x, 'authenticated', format('select public.withdraw_volunteer_offer(%L)', p)),
    '23514:volunteer_offer_has_jobs');
  select count(*) into n from public.volunteers where id::text = first_id;
  perform pg_temp.expect('row kept after refused take-back', n::text, '1');
  delete from public.volunteer_general_assignments where id = '00000000-0000-0000-0000-000002331061';
  perform pg_temp.expect('take-back works with no job',
    pg_temp.run_as(x, 'authenticated', format('select public.withdraw_volunteer_offer(%L)', p)), 'true');
  select count(*) into n from public.volunteers where id::text = first_id;
  perform pg_temp.expect('row gone after take-back', n::text, '0');

  -- 6. secretary-added row ---------------------------------------------------------------
  insert into public.volunteers (id, name, show_id, person_id)
  values ('00000000-0000-0000-0000-000002331051', 'Yuri Listed', p::uuid, pg_temp.person_of(y));
  perform pg_temp.expect('secretary-added row reads listed',
    pg_temp.run_as(y, 'authenticated', format('select public.volunteer_offer_status(%L)', p)), 'listed');
  perform pg_temp.expect('offering returns the secretary-added row',
    pg_temp.run_as(y, 'authenticated', format('select public.offer_to_volunteer(%L)', p)),
    '00000000-0000-0000-0000-000002331051');
  select count(*) into n from public.volunteers where person_id = pg_temp.person_of(y);
  perform pg_temp.expect('no second row for Y', n::text, '1');
  perform pg_temp.expect('take-back leaves the secretary-added row',
    pg_temp.run_as(y, 'authenticated', format('select public.withdraw_volunteer_offer(%L)', p)), 'false');
  select count(*) into n from public.volunteers where id = '00000000-0000-0000-0000-000002331051';
  perform pg_temp.expect('secretary-added row survived', n::text, '1');

  -- Control: the secretary still manages the list through her own policies.
  perform pg_temp.expect('secretary can still delete the volunteer',
    pg_temp.run_as(s, 'authenticated', $q$with d as (delete from public.volunteers where id = '00000000-0000-0000-0000-000002331051' returning 1) select count(*)::text from d$q$), '1');
end;
$$;

rollback;
