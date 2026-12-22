-- MYK9-3351 step 2: behavioral test for record_signed_out_heartbeat() and the signed-out counts, added
-- by 20261222181300_myk9_3351_signed_out_devices.sql.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/myk9_3351_signed_out_devices_test.sql
--
-- Every fixture rolls back. Assumes the harness connects as a superuser (as the other fixtures do).

begin;

do $$
declare
  u1 uuid := gen_random_uuid();
  club uuid := gen_random_uuid();
  live_show uuid := gen_random_uuid();
  device uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  today date := (now() at time zone 'America/Chicago')::date;
  seen timestamptz;
  result jsonb;
begin
  insert into auth.users (id) values (u1);
  insert into public.clubs (id, name) values (club, 'MYK9-3351 Club 2');
  insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
  values (live_show, 'MYK9-3351 Signed-out Show', 'AKC', current_date + 30, current_date + 31, club, 'draft');

  delete from public.app_signed_out_presence;
  delete from public.app_presence;
  delete from public.presence_samples;
  delete from public.presence_show_samples;
  delete from public.presence_signed_out_show_samples;

  -- Signed out: the beat is stored with a known show, and an unknown show as none.
  set local role anon;
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.record_signed_out_heartbeat(device, live_show);
  perform public.record_signed_out_heartbeat(other, gen_random_uuid());
  perform public.record_signed_out_heartbeat(null, live_show);
  begin
    perform count(*) from public.app_signed_out_presence;
    raise exception 'FAIL: anon read the signed-out rows';
  exception when insufficient_privilege then
    raise notice 'PASS: anon cannot read the signed-out rows';
  end;
  begin
    perform public.record_app_heartbeat(live_show);
    raise exception 'FAIL: anon called the signed-in heartbeat';
  exception when insufficient_privilege then
    raise notice 'PASS: the signed-in heartbeat stays closed to anon';
  end;
  reset role;

  if (select count(*) from public.app_signed_out_presence) is distinct from 2
     or (select show_id from public.app_signed_out_presence where device_id = device) is distinct from live_show
     or (select show_id from public.app_signed_out_presence where device_id = other) is not null then
    raise exception 'FAIL: expected two devices, one in the show and one in none';
  end if;
  raise notice 'PASS: a signed-out beat stores a random id and an existing show only';

  -- A repeat within a minute writes nothing.
  update public.app_signed_out_presence set last_seen_at = now() - interval '30 seconds' where device_id = device;
  set local role anon;
  perform public.record_signed_out_heartbeat(device, live_show);
  reset role;
  select last_seen_at into seen from public.app_signed_out_presence where device_id = device;
  if seen is distinct from now() - interval '30 seconds' then
    raise exception 'FAIL: a repeat within a minute rewrote the row';
  end if;
  raise notice 'PASS: repeats within a minute write nothing';

  -- At the cap no new device is added, and a known one still beats.
  insert into public.app_signed_out_presence (device_id)
  select gen_random_uuid() from generate_series(1, 4998);
  update public.app_signed_out_presence set last_seen_at = now() - interval '2 minutes' where device_id = device;
  set local role anon;
  perform public.record_signed_out_heartbeat(gen_random_uuid(), null);
  perform public.record_signed_out_heartbeat(device, live_show);
  reset role;
  if (select count(*) from public.app_signed_out_presence) is distinct from 5000 then
    raise exception 'FAIL: the cap of 5000 devices did not hold';
  end if;
  if (select last_seen_at from public.app_signed_out_presence where device_id = device) is distinct from now() then
    raise exception 'FAIL: a known device stopped beating at the cap';
  end if;
  raise notice 'PASS: the device cap holds';
  delete from public.app_signed_out_presence where device_id not in (device, other);

  -- A signed-in caller is never counted as signed out.
  perform set_config('request.jwt.claim.sub', u1::text, true);
  perform public.record_signed_out_heartbeat(gen_random_uuid(), null);
  if (select count(*) from public.app_signed_out_presence) is distinct from 2 then
    raise exception 'FAIL: a signed-in caller added a signed-out device';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'PASS: signed-in callers are not counted twice';

  -- The sampler counts the recent devices and drops the old rows. An older run has no count at all.
  insert into public.app_signed_out_presence (device_id, last_seen_at)
  values (gen_random_uuid(), now() - interval '11 minutes');
  -- Yesterday noon, so it can never share the sampler's minute.
  insert into public.presence_samples (sampled_at, active_users, zeros_recorded)
  values (((today - 1) + time '12:00') at time zone 'America/Chicago', 0, true);
  perform public.sample_app_presence();
  if (select signed_out_devices from public.presence_samples order by sampled_at desc limit 1) is distinct from 2 then
    raise exception 'FAIL: expected 2 signed-out devices in the run';
  end if;
  if (select count(*) from public.app_signed_out_presence) is distinct from 2 then
    raise exception 'FAIL: a row older than 10 minutes was kept';
  end if;
  if (select devices from public.presence_signed_out_show_samples where show_id = live_show) is distinct from 1 then
    raise exception 'FAIL: expected 1 signed-out device in the show';
  end if;
  raise notice 'PASS: the sampler counts signed-out devices and prunes them';

  create or replace function public.is_site_admin() returns boolean language sql as 'select true';
  result := public.get_presence_day(today - 1);
  if result -> 'points' -> 0 -> 'signed_out' is distinct from 'null'::jsonb then
    raise exception 'FAIL: a run from before the count must read as no data, got %', result -> 'points';
  end if;
  result := public.get_presence_day(today);
  if (result -> 'points' -> -1 ->> 'signed_out')::integer is distinct from 2 then
    raise exception 'FAIL: expected 2 signed out, got %', result -> 'points';
  end if;
  result := public.get_presence_day(today, live_show);
  if (result -> 'points' -> -1 ->> 'signed_out')::integer is distinct from 1
     or (result -> 'points' -> -1 ->> 'users')::integer is distinct from 0 then
    raise exception 'FAIL: expected 1 signed out and 0 signed in for the show, got %', result -> 'points';
  end if;
  if result -> 'shows' is distinct from
     jsonb_build_array(jsonb_build_object('show_id', live_show, 'name', 'MYK9-3351 Signed-out Show')) then
    raise exception 'FAIL: a show with only signed-out devices is not in the picker: %', result -> 'shows';
  end if;
  raise notice 'PASS: the day read keeps the two counts apart';
end $$;

rollback;
