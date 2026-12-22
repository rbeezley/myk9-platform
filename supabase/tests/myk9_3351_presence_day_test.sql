-- MYK9-3351: behavioral test for get_presence_day(), added by
-- 20261222044700_myk9_3351_presence_day_chart.sql.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/myk9_3351_presence_day_test.sql
--
-- Every fixture rolls back. Assumes the harness connects as a superuser (as the other fixtures do).

begin;

do $$
declare
  u1 uuid := gen_random_uuid();
  club uuid := gen_random_uuid();
  live_show uuid := gen_random_uuid();
  the_day date := (now() at time zone 'America/Chicago')::date - 1;
  noon timestamptz;
  result jsonb;
begin
  noon := (the_day + time '12:00') at time zone 'America/Chicago';
  insert into auth.users (id) values (u1);
  insert into public.clubs (id, name) values (club, 'MYK9-3351 Club');
  insert into public.shows (id, name, organization, start_date, end_date, club_id, status,
                            entry_open_date, entry_open_time)
  values (live_show, 'MYK9-3351 Show', 'AKC', current_date + 30, current_date + 31, club, 'draft',
          (the_day::timestamp at time zone 'UTC'), time '18:00');

  delete from public.presence_samples;
  delete from public.presence_show_samples;
  insert into public.presence_samples (sampled_at, active_users, zeros_recorded) values
    (noon - interval '2 days', 3, false),
    (noon, 0, true),
    (noon + interval '5 minutes', 9, true),
    (noon + interval '1 day', 4, true);
  insert into public.presence_show_samples values (noon + interval '5 minutes', live_show, 2);

  create or replace function public.is_site_admin() returns boolean language sql as 'select true';

  result := public.get_presence_day(the_day);
  if jsonb_array_length(result -> 'points') is distinct from 2
     or (result -> 'points' -> 0 ->> 'users')::integer is distinct from 0
     or (result -> 'points' -> 1 ->> 'users')::integer is distinct from 9 then
    raise exception 'FAIL: expected that day''s two runs (0 then 9), got %', result -> 'points';
  end if;
  if (result ->> 'zeros_recorded_since')::timestamptz is distinct from noon
     or (result ->> 'first_recorded_at')::timestamptz is distinct from noon - interval '2 days'
     or (result ->> 'last_count_at')::timestamptz is distinct from noon + interval '1 day' then
    raise exception 'FAIL: recording boundaries wrong: %', result;
  end if;
  if result -> 'entry_opens_at' is distinct from 'null'::jsonb then
    raise exception 'FAIL: no show selected must give no entry opening';
  end if;
  raise notice 'PASS: one day of runs, zero included, with recording boundaries';

  -- A show last counted 60 days ago is outside the summary's 30 days and still pickable here.
  update public.presence_show_samples set sampled_at = noon - interval '60 days';
  result := public.get_presence_day(the_day);
  if result -> 'shows' is distinct from
     jsonb_build_array(jsonb_build_object('show_id', live_show, 'name', 'MYK9-3351 Show')) then
    raise exception 'FAIL: expected the old show in the picker, got %', result -> 'shows';
  end if;
  update public.presence_show_samples set sampled_at = noon + interval '5 minutes';
  raise notice 'PASS: every show with a kept count can be picked';

  result := public.get_presence_day(the_day, live_show);
  if (result -> 'points' -> 0 ->> 'users')::integer is distinct from 0
     or (result -> 'points' -> 1 ->> 'users')::integer is distinct from 2 then
    raise exception 'FAIL: show counts must be 0 then 2, got %', result -> 'points';
  end if;
  -- No trial, so the zone falls back to America/New_York.
  if (result ->> 'entry_opens_at')::timestamptz
     is distinct from (the_day + time '18:00') at time zone 'America/New_York' then
    raise exception 'FAIL: entry opening wrong: %', result ->> 'entry_opens_at';
  end if;
  raise notice 'PASS: one show''s counts and its entry opening';

  create or replace function public.is_site_admin() returns boolean language sql as 'select false';
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', u1::text, true);
  begin
    perform public.get_presence_day();
    raise exception 'FAIL: a non-admin read a day of counts';
  exception when insufficient_privilege then
    raise notice 'PASS: non-admins cannot read a day of counts';
  end;
  reset role;
end $$;

rollback;
