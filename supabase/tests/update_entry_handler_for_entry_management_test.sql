-- MYK9-665: preserve the load-bearing handler_id during text corrections.
--
-- Run with psql -X -v ON_ERROR_STOP=1 after migrations. All fixtures roll back.
-- This executes the installed RPC, rather than asserting only on migration text.

begin;

insert into public.clubs (id, name)
values ('00000000-0000-0000-0000-000000665001', 'MYK9-665 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
values ('00000000-0000-0000-0000-000000665002', 'MYK9-665 Show', 'AKC',
  current_date, current_date, '00000000-0000-0000-0000-000000665001', 'published');
insert into public.trials (id, show_id, name, date, registry_id)
values ('00000000-0000-0000-0000-000000665003', '00000000-0000-0000-0000-000000665002',
  'MYK9-665 Trial', current_date, 'AKC');
insert into public.classes (id, trial_id, name, status)
values ('00000000-0000-0000-0000-000000665004', '00000000-0000-0000-0000-000000665003',
  'Container Novice', 'upcoming');

-- Owner, handler-only exhibitor, secretary and an unrelated person.
insert into public.people (id, first_name, last_name, email)
values
  ('00000000-0000-0000-0000-000000665011', 'MYK9-665', 'Owner', 'myk9-665-owner@example.test'),
  ('00000000-0000-0000-0000-000000665012', 'MYK9-665', 'Handler', 'myk9-665-handler@example.test'),
  ('00000000-0000-0000-0000-000000665013', 'MYK9-665', 'Secretary', 'myk9-665-secretary@example.test'),
  ('00000000-0000-0000-0000-000000665014', 'MYK9-665', 'Outsider', 'myk9-665-outsider@example.test'),
  ('00000000-0000-0000-0000-000000665015', 'MYK9-665', 'Club Admin', 'myk9-665-club-admin@example.test');

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
)
values
  ('00000000-0000-0000-0000-000000665101', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-665-owner@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000665102', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-665-handler@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000665103', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-665-secretary@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000665104', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-665-outsider@example.test', '', now(), now(), now(), '{}', '{}', false, false, false),
  ('00000000-0000-0000-0000-000000665105', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'myk9-665-club-admin@example.test', '', now(), now(), now(), '{}', '{}', false, false, false);

update public.people p
set auth_user_id = fixture.auth_id
from (values
  ('00000000-0000-0000-0000-000000665011'::uuid, '00000000-0000-0000-0000-000000665101'::uuid),
  ('00000000-0000-0000-0000-000000665012'::uuid, '00000000-0000-0000-0000-000000665102'::uuid),
  ('00000000-0000-0000-0000-000000665013'::uuid, '00000000-0000-0000-0000-000000665103'::uuid),
  ('00000000-0000-0000-0000-000000665014'::uuid, '00000000-0000-0000-0000-000000665104'::uuid),
  ('00000000-0000-0000-0000-000000665015'::uuid, '00000000-0000-0000-0000-000000665105'::uuid)
) as fixture(person_id, auth_id)
where p.id = fixture.person_id;

insert into public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
select '00000000-0000-0000-0000-000000665013', id,
  '00000000-0000-0000-0000-000000665001', true,
  '00000000-0000-0000-0000-000000665103'
from public.roles where name = 'secretary';
insert into public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
select '00000000-0000-0000-0000-000000665015', id,
  '00000000-0000-0000-0000-000000665001', true,
  '00000000-0000-0000-0000-000000665105'
from public.roles where name = 'club_admin';

insert into public.dogs (id, name, call_name, breed, owner_id)
values ('00000000-0000-0000-0000-000000665021', 'MYK9-665 Dog', 'Dog', 'Beagle',
  '00000000-0000-0000-0000-000000665011');
insert into public.dog_registrations (dog_id, organization, registration_number, is_primary)
values ('00000000-0000-0000-0000-000000665021', 'AKC (American Kennel Club)', 'SR665021', true);
insert into public.entries (id, dog_id, class_id, show_id, trial_id, handler, handler_id,
  entry_status, payment_status, entry_fee, check_in_status)
values ('00000000-0000-0000-0000-000000665031',
  '00000000-0000-0000-0000-000000665021', '00000000-0000-0000-0000-000000665004',
  '00000000-0000-0000-0000-000000665002', '00000000-0000-0000-0000-000000665003',
  'MYK9-665 Handler', '00000000-0000-0000-0000-000000665012',
  'confirmed', 'pending', 25, 'no-status');

create function pg_temp.call_handler_update(
  caller text,
  new_handler text,
  clear_id boolean,
  expected_error text default null,
  selected_handler_id uuid default null
) returns void language plpgsql as $$
declare
  actual_error text;
begin
  perform set_config('request.jwt.claim.sub', caller, true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', caller, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.update_entry_handler_for_entry_management(
      '00000000-0000-0000-0000-000000665031', new_handler, selected_handler_id, clear_id);
  exception when others then
    actual_error := sqlerrm;
  end;
  reset role;

  if expected_error is null and actual_error is not null then
    raise exception 'FAIL caller %, unexpected error: %', caller, actual_error;
  end if;
  if expected_error is not null and (actual_error is null or actual_error not like expected_error) then
    raise exception 'FAIL caller %, expected %; got %', caller, expected_error, actual_error;
  end if;
  raise notice 'PASS handler update for %', caller;
end;
$$;

-- An exhibitor's text correction preserves the load-bearing link when the new
-- client omits the legacy clear request.
select pg_temp.call_handler_update(
  '00000000-0000-0000-0000-000000665102', 'MYK9-665 Renamed Handler', false);
do $$
begin
  if (select handler_id from public.entries where id = '00000000-0000-0000-0000-000000665031')
    is distinct from '00000000-0000-0000-0000-000000665012'::uuid then
    raise exception 'FAIL exhibitor clear changed handler_id';
  end if;
  if (select handler from public.entries where id = '00000000-0000-0000-0000-000000665031')
    is distinct from 'MYK9-665 Renamed Handler' then
    raise exception 'FAIL exhibitor edit did not update handler text';
  end if;
end;
$$;
select pg_temp.call_handler_update(
  '00000000-0000-0000-0000-000000665102', 'MYK9-665 Handler Again', false,
  null, '00000000-0000-0000-0000-000000665012');
do $$
begin
  if (select handler from public.entries where id = '00000000-0000-0000-0000-000000665031')
    is distinct from 'MYK9-665 Handler Again' then
    raise exception 'FAIL exhibitor edit did not update handler text';
  end if;
end;
$$;

-- A legacy exhibitor clear is ignored instead of revoking the former handler's
-- access.
select pg_temp.call_handler_update(
  '00000000-0000-0000-0000-000000665102', 'MYK9-665 Cleared Handler', true);
do $$
begin
  if (select handler_id from public.entries where id = '00000000-0000-0000-0000-000000665031')
    is distinct from '00000000-0000-0000-0000-000000665012'::uuid then
    raise exception 'FAIL legacy exhibitor clear changed handler_id';
  end if;
end;
$$;

-- An official text correction with no selected replacement also preserves the
-- existing handler identity.
select pg_temp.call_handler_update(
  '00000000-0000-0000-0000-000000665103', 'MYK9-665 Handler Restored', false);
do $$
begin
  if (select handler_id from public.entries where id = '00000000-0000-0000-0000-000000665031')
    is distinct from '00000000-0000-0000-0000-000000665012'::uuid then
    raise exception 'FAIL official text correction changed handler_id';
  end if;
end;
$$;

-- An official manager can explicitly clear the old identity.
select pg_temp.call_handler_update(
  '00000000-0000-0000-0000-000000665103', 'MYK9-665 Corrected Handler', true);
do $$
begin
  if (select handler_id from public.entries where id = '00000000-0000-0000-0000-000000665031')
    is not null then
    raise exception 'FAIL official clear did not clear handler_id';
  end if;
end;
$$;

-- A handler may not assign an unrelated person id through the exhibitor path.
select pg_temp.call_handler_update(
  '00000000-0000-0000-0000-000000665102', 'MYK9-665 Invalid Assignment', false,
  'Not authorized: caller cannot assign handler %',
  '00000000-0000-0000-0000-000000665014');

-- A club admin is authorized while the show is linked to that club.
select pg_temp.call_handler_update(
  '00000000-0000-0000-0000-000000665105', 'MYK9-665 Club Admin Correction', false,
  null, '00000000-0000-0000-0000-000000665014');
do $$
begin
  if (select handler from public.entries where id = '00000000-0000-0000-0000-000000665031')
    is distinct from 'MYK9-665 Club Admin Correction' then
    raise exception 'FAIL club admin could not correct linked show entry';
  end if;
  if (select handler_id from public.entries where id = '00000000-0000-0000-0000-000000665031')
    is distinct from '00000000-0000-0000-0000-000000665014'::uuid then
    raise exception 'FAIL club admin selected handler was not stored';
  end if;
end;
$$;

-- (The "show whose club_id is NULL" case was removed by MYK9-1008: shows.club_id
-- is NOT NULL, so that state cannot exist.)

-- MYK9-3139: the call hands back the entry's new version, so a device that saved the change
-- offline keeps the entry's other saved work current. A club admin (665105) calls it.
do $$
declare
  returned integer;
  stored integer;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000665105', true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', '00000000-0000-0000-0000-000000665105', 'role', 'authenticated')::text,
    true);
  perform set_config('role', 'authenticated', true);
  returned := public.update_entry_handler_for_entry_management(
    '00000000-0000-0000-0000-000000665031', 'MYK9-665 Version Check', null, false);
  reset role;
  select version into stored from public.entries
   where id = '00000000-0000-0000-0000-000000665031';
  if returned is null or returned is distinct from stored then
    raise exception 'FAIL handler update returned % but the entry is at version %', returned, stored;
  end if;
  raise notice 'PASS handler update returns the new entry version';
end;
$$;

-- MYK9-3165: a change saved offline names the handler it was changing from. It is refused when
-- the entry's handler moved meanwhile, and accepted when it did not, or when the entry already
-- holds the new name (a resend whose first answer was lost). Owner (665101) and official
-- (665105) take different branches, so both are checked.
do $$
declare
  caller text;
  actual_error text;
  stored text;
begin
  foreach caller in array array[
    '00000000-0000-0000-0000-000000665105',
    '00000000-0000-0000-0000-000000665101'
  ] loop
    update public.entries set handler = 'Other Device'
     where id = '00000000-0000-0000-0000-000000665031';
    perform set_config('request.jwt.claim.sub', caller, true);
    perform set_config('request.jwt.claims',
      jsonb_build_object('sub', caller, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);

    actual_error := null;
    begin
      perform public.update_entry_handler_for_entry_management(
        '00000000-0000-0000-0000-000000665031', 'Stale Change', null, false, 'Old Name');
    exception when invalid_parameter_value then
      actual_error := sqlerrm;
    end;
    if actual_error is null or actual_error not like 'handler of entry % was changed%' then
      reset role;
      raise exception 'FAIL caller %, stale change not refused: %', caller, actual_error;
    end if;

    -- Current expected name, then a resend of the same change.
    perform public.update_entry_handler_for_entry_management(
      '00000000-0000-0000-0000-000000665031', 'New Name', null, false, 'Other Device');
    perform public.update_entry_handler_for_entry_management(
      '00000000-0000-0000-0000-000000665031', 'New Name', null, false, 'Other Device');
    reset role;

    select handler into stored from public.entries
     where id = '00000000-0000-0000-0000-000000665031';
    if stored is distinct from 'New Name' then
      raise exception 'FAIL caller %, expected New Name, got %', caller, stored;
    end if;
    raise notice 'PASS stale handler change refused and current one applied for %', caller;
  end loop;
end;
$$;

-- MYK9-3165: an official relinks the person without renaming. A saved clear that expected the
-- old link is refused; with the current link it applies, and a resend is accepted.
do $$
declare
  actual_error text;
  entry constant uuid := '00000000-0000-0000-0000-000000665031';
  old_link constant uuid := '00000000-0000-0000-0000-000000665012';
  new_link constant uuid := '00000000-0000-0000-0000-000000665014';
begin
  update public.entries set handler = 'Same Name', handler_id = new_link where id = entry;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000665105', true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', '00000000-0000-0000-0000-000000665105', 'role', 'authenticated')::text,
    true);
  perform set_config('role', 'authenticated', true);

  begin
    perform public.update_entry_handler_for_entry_management(
      entry, 'Same Name', null, true, 'Same Name', old_link);
  exception when invalid_parameter_value then
    actual_error := sqlerrm;
  end;
  if actual_error is null then
    reset role;
    raise exception 'FAIL stale identity clear was not refused';
  end if;

  perform public.update_entry_handler_for_entry_management(
    entry, 'Same Name', null, true, 'Same Name', new_link);
  perform public.update_entry_handler_for_entry_management(
    entry, 'Same Name', null, true, 'Same Name', new_link);
  reset role;

  if (select handler_id from public.entries where id = entry) is not null then
    raise exception 'FAIL current identity clear did not apply';
  end if;
  raise notice 'PASS stale identity clear refused and current one applied';
end;
$$;

-- A non-owner/non-handler cannot use the correction RPC. The original handler
-- (665102) stopped being the handler when the club admin reassigned the entry
-- above, owns nothing, and holds no role. (This case used the club secretary,
-- which was only refused because the previous case had cleared the show's
-- club; MYK9-1008 made that state impossible.)
select pg_temp.call_handler_update(
  '00000000-0000-0000-0000-000000665102', 'MYK9-665 Intruder', false,
  'Not authorized: caller does not own entry %');

rollback;
