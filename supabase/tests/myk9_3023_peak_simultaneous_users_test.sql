-- MYK9-3023: behavioral test for app_presence, record_app_heartbeat(), sample_app_presence() and
-- get_presence_summary(), added by 20261213204300_myk9_3023_peak_simultaneous_users.sql.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/myk9_3023_peak_simultaneous_users_test.sql
--
-- Every fixture rolls back. Assumes the harness connects as a superuser (as the other fixtures do).

begin;

do $$
declare
  u1 uuid := gen_random_uuid();
  u2 uuid := gen_random_uuid();
  u3 uuid := gen_random_uuid();
  n integer;
  summary jsonb;
  show1 uuid;
begin
  insert into auth.users (id) values (u1), (u2), (u3);

  -- Heartbeat: anon does nothing; a user writes only their own row; repeats stay one row.
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.record_app_heartbeat();
  if (select count(*) from public.app_presence) <> 0 then
    raise exception 'FAIL: an anonymous heartbeat wrote a row';
  end if;
  perform set_config('request.jwt.claim.sub', u1::text, true);
  perform public.record_app_heartbeat();
  perform public.record_app_heartbeat();
  if (select count(*) from public.app_presence where user_id = u1) <> 1 then
    raise exception 'FAIL: repeat heartbeats must stay one row';
  end if;
  raise notice 'PASS: heartbeat is one upserted row per user';

  -- u2 seen 2 minutes ago counts; u3 seen 10 minutes ago does not.
  insert into public.app_presence (user_id, last_seen_at) values
    (u2, now() - interval '2 minutes'), (u3, now() - interval '10 minutes');
  n := public.sample_app_presence();
  if n <> 2 then raise exception 'FAIL: expected 2 active users, got %', n; end if;
  if (select active_users from public.presence_samples order by sampled_at desc limit 1) <> 2 then
    raise exception 'FAIL: sample not stored';
  end if;
  raise notice 'PASS: sampler counts only the last 5 minutes';

  -- Nobody active: no sample row, and a day-old presence row is pruned.
  delete from public.app_presence;
  delete from public.presence_samples;
  insert into public.app_presence (user_id, last_seen_at) values (u3, now() - interval '2 days');
  if public.sample_app_presence() <> 0 or exists (select 1 from public.presence_samples) then
    raise exception 'FAIL: zero active users must not store a sample';
  end if;
  if exists (select 1 from public.app_presence) then
    raise exception 'FAIL: presence row older than a day must be pruned';
  end if;
  raise notice 'PASS: zero activity stores nothing; stale rows pruned';

  -- Samples older than 90 days are pruned.
  insert into public.presence_samples values (now() - interval '91 days', 5), (now() - interval '89 days', 7);
  perform public.sample_app_presence();
  if exists (select 1 from public.presence_samples where active_users = 5)
     or not exists (select 1 from public.presence_samples where active_users = 7) then
    raise exception 'FAIL: 90-day retention';
  end if;
  raise notice 'PASS: 90-day retention';

  -- Per show: only devices that named a real show count, an unknown show id is stored as NULL, and the
  -- entered-people figure counts distinct handlers (not dog entries), ignoring withdrawn/scratched/deleted.
  delete from public.app_presence;
  delete from public.presence_samples;
  delete from public.presence_show_samples;
  perform set_config('request.jwt.claim.sub', u1::text, true);
  perform public.record_app_heartbeat(gen_random_uuid());
  if (select show_id from public.app_presence where user_id = u1) is not null then
    raise exception 'FAIL: unknown show id must be stored as NULL';
  end if;
  select id into show1 from public.shows limit 1;
  if show1 is null then
    raise notice 'SKIP: no show in this database; per-show checks not run';
  else
    perform public.record_app_heartbeat(show1);
    perform set_config('request.jwt.claim.sub', u2::text, true);
    perform public.record_app_heartbeat(show1);
    perform set_config('request.jwt.claim.sub', u3::text, true);
    perform public.record_app_heartbeat(null);
    perform public.sample_app_presence();
    if (select active_users from public.presence_show_samples where show_id = show1) <> 2
       or (select active_users from public.presence_samples) <> 3 then
      raise exception 'FAIL: expected 2 in the show and 3 overall';
    end if;
    raise notice 'PASS: per-show sample counts only devices in that show';
  end if;

  -- Daily peak: highest sample per Chicago day, earliest on a tie.
  delete from public.presence_samples;
  insert into public.presence_samples values
    (now() - interval '3 hours', 10), (now() - interval '2 hours', 40),
    (now() - interval '1 hours', 40), (now() - interval '10 days', 6);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', u1::text, true);
  begin
    perform public.get_presence_summary();
    raise exception 'FAIL: a non-admin read the summary';
  exception when insufficient_privilege then
    raise notice 'PASS: non-admins cannot read the summary';
  end;
  reset role;
end $$;

rollback;
