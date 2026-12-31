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
  live_show uuid := gen_random_uuid();
  deleted_show uuid := gen_random_uuid();
  other_show uuid := gen_random_uuid();
  i integer;
  club uuid := gen_random_uuid();
  trial uuid := gen_random_uuid();
  klass uuid := gen_random_uuid();
  dogs uuid[] := array(select gen_random_uuid() from generate_series(1, 6));
  h1 uuid := gen_random_uuid();
  h2 uuid := gen_random_uuid();
  h3 uuid := gen_random_uuid();
  h4 uuid := gen_random_uuid();
  h5 uuid := gen_random_uuid();
  owner_only uuid := gen_random_uuid();
  practice_club uuid := gen_random_uuid();
  base timestamptz := ((date_trunc('day', now() at time zone 'America/Chicago') - interval '1 day' + interval '12 hours') at time zone 'America/Chicago');
begin
  insert into auth.users (id) values (u1), (u2), (u3);

  insert into public.clubs (id, name) values (club, 'MYK9-3023 Club');
  insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
  values (live_show, 'MYK9-3023 Live Show', 'AKC', current_date, current_date + 1, club, 'published'),
         (deleted_show, 'MYK9-3023 Deleted Show', 'AKC', current_date, current_date + 1, club, 'published'),
         (other_show, 'MYK9-3023 Other Show', 'AKC', current_date, current_date + 1, club, 'published');
  update public.shows set deleted_at = now() where id = deleted_show;
  insert into public.people (id, first_name, last_name, email)
  values (h1, 'MYK9-3023', 'H1', 'myk9-3023-h1@example.test'), (h2, 'MYK9-3023', 'H2', 'myk9-3023-h2@example.test'),
         (h3, 'MYK9-3023', 'H3', 'myk9-3023-h3@example.test'), (h4, 'MYK9-3023', 'H4', 'myk9-3023-h4@example.test'),
         (h5, 'MYK9-3023', 'H5', 'myk9-3023-h5@example.test');
  insert into public.trials (id, show_id, name, date) values (trial, live_show, 'MYK9-3023 Trial', current_date);
  insert into public.classes (id, trial_id, name, status) values (klass, trial, 'MYK9-3023 Class', 'in_progress');
  -- One dog per entry (a dog can hold one entry per class).
  for i in 1..6 loop
    insert into public.dogs (id, call_name, breed, owner_id)
    values (dogs[i], 'MYK9-3023 Dog ' || i, 'Beagle', h1);
    insert into public.dog_registrations (dog_id, organization, registration_number, is_primary)
    values (dogs[i], 'AKC (American Kennel Club)', 'SR3023000' || i, true);
  end loop;
  insert into public.entries (dog_id, class_id, show_id, trial_id, handler_id, entry_status, armband, is_in_ring, is_scored, deleted_at)
  values (dogs[1], klass, live_show, trial, h1, 'confirmed', '3023-1', false, false, null),
         (dogs[2], klass, live_show, trial, h1, 'paid', '3023-2', false, false, null),
         (dogs[3], klass, live_show, trial, h2, 'draft', '3023-3', false, false, null),
         (dogs[4], klass, live_show, trial, h3, 'not_accepted', '3023-4', false, false, null),
         (dogs[5], klass, live_show, trial, h4, 'confirmed', '3023-5', false, false, now()),
         (dogs[6], klass, live_show, trial, h5, 'confirmed', '3023-6', false, false, null);
  -- h5's only entry is confirmed but the dog was marked absent through the result: by owner decision it still counts.
  update public.entries set result_status = 'absent' where dog_id = dogs[6];

  -- Heartbeat: anon does nothing; a user writes only their own row; repeats stay one row.
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.record_app_heartbeat();
  if (select count(*) from public.app_presence) is distinct from 0 then
    raise exception 'FAIL: an anonymous heartbeat wrote a row';
  end if;
  perform set_config('request.jwt.claim.sub', u1::text, true);
  perform public.record_app_heartbeat();
  perform public.record_app_heartbeat();
  if (select count(*) from public.app_presence where user_id = u1) is distinct from 1 then
    raise exception 'FAIL: repeat heartbeats must stay one row';
  end if;
  raise notice 'PASS: heartbeat is one upserted row per user';

  -- u2 seen 2 minutes ago counts; u3 seen 10 minutes ago does not.
  insert into public.app_presence (user_id, last_seen_at) values
    (u2, now() - interval '2 minutes'), (u3, now() - interval '10 minutes');
  -- The stack's own cron job also samples; a row it wrote this minute would win the insert.
  delete from public.presence_samples;
  n := public.sample_app_presence();
  if n is distinct from 2 then raise exception 'FAIL: expected 2 active users, got %', n; end if;
  if (select active_users from public.presence_samples order by sampled_at desc limit 1) is distinct from 2 then
    raise exception 'FAIL: sample not stored';
  end if;
  raise notice 'PASS: sampler counts only the last 5 minutes';

  -- Nobody active: a zero sample row (MYK9-3351), and a day-old presence row is pruned.
  delete from public.app_presence;
  delete from public.presence_samples;
  insert into public.app_presence (user_id, last_seen_at) values (u3, now() - interval '2 days');
  -- Separate statements: a subquery in the same expression would not see the sampler's own insert.
  n := public.sample_app_presence();
  if n is distinct from 0
     or (select count(*) from public.presence_samples where active_users = 0 and zeros_recorded) is distinct from 1 then
    raise exception 'FAIL: a run with nobody active must store one zero sample';
  end if;
  if exists (select 1 from public.app_presence) then
    raise exception 'FAIL: presence row older than a day must be pruned';
  end if;
  raise notice 'PASS: zero activity stores a zero sample; stale rows pruned';
  -- The next run lands in the same minute, so clear this one before reusing the table.
  delete from public.presence_samples;

  -- Samples older than 90 days are pruned.
  insert into public.presence_samples (sampled_at, active_users)
  values (now() - interval '91 days', 5), (now() - interval '89 days', 7);
  perform public.sample_app_presence();
  if exists (select 1 from public.presence_samples where active_users = 5)
     or not exists (select 1 from public.presence_samples where active_users = 7) then
    raise exception 'FAIL: 90-day retention';
  end if;
  raise notice 'PASS: 90-day retention';

  -- Per show: only devices that named a real, live show count; an unknown or deleted show is stored as NULL.
  delete from public.app_presence;
  delete from public.presence_samples;
  delete from public.presence_show_samples;
  perform set_config('request.jwt.claim.sub', u1::text, true);
  perform public.record_app_heartbeat(gen_random_uuid());
  if (select count(*) from public.app_presence where user_id = u1 and show_id is null) is distinct from 1 then
    raise exception 'FAIL: unknown show id must be stored as NULL';
  end if;
  perform public.record_app_heartbeat(live_show);
  perform set_config('request.jwt.claim.sub', u2::text, true);
  perform public.record_app_heartbeat(live_show);
  perform set_config('request.jwt.claim.sub', u3::text, true);
  perform public.record_app_heartbeat(deleted_show);
  if (select count(*) from public.app_presence where user_id = u3 and show_id is null) is distinct from 1 then
    raise exception 'FAIL: a deleted show id must be stored as NULL';
  end if;
  perform public.sample_app_presence();
  if (select active_users from public.presence_show_samples where show_id = live_show) is distinct from 2
     or (select active_users from public.presence_samples) is distinct from 3 then
    raise exception 'FAIL: expected 2 in the live show and 3 overall';
  end if;
  raise notice 'PASS: per-show sample counts only devices in a live show';

  -- Summary as a site admin. The fixture replaces is_site_admin() for this transaction only (rolled back).
  create or replace function public.is_site_admin() returns boolean language sql as 'select true';
  delete from public.presence_samples;
  delete from public.presence_show_samples;
  insert into public.presence_samples (sampled_at, active_users) values
    (base - interval '3 hours', 10), (base - interval '2 hours', 40),
    (base - interval '1 hours', 40), (base - interval '9 days', 6);
  -- A deleted show with a huge peak must not appear; two live shows rank by most recent activity.
  insert into public.presence_show_samples values
    (base - interval '1 hour', deleted_show, 99),
    (base - interval '5 hours', live_show, 7), (base - interval '2 hours', live_show, 9),
    (base - interval '30 minutes', other_show, 3);
  delete from public.app_presence;
  summary := public.get_presence_summary(30);
  if (summary ->> 'active_now')::integer is distinct from 0 then
    raise exception 'FAIL: nobody beat in the last 5 minutes, got %', summary ->> 'active_now';
  end if;
  if jsonb_array_length(summary -> 'days') is distinct from 2
     or (summary -> 'days' -> 0 ->> 'peak_users')::integer is distinct from 40 then
    raise exception 'FAIL: daily peaks wrong: %', summary -> 'days';
  end if;
  if (select count(*) from jsonb_array_elements(summary -> 'shows') x where x ->> 'show_id' = deleted_show::text) is distinct from 0 then
    raise exception 'FAIL: a deleted show must not be reported';
  end if;
  if jsonb_array_length(summary -> 'shows') is distinct from 2
     or (summary -> 'shows' -> 0 ->> 'show_id') is distinct from other_show::text then
    raise exception 'FAIL: shows must be ordered by most recent activity: %', summary -> 'shows';
  end if;
  if (select (x ->> 'peak_users')::integer from jsonb_array_elements(summary -> 'shows') x
      where x ->> 'show_id' = live_show::text) is distinct from 9 then
    raise exception 'FAIL: live show peak should be its highest sample (9)';
  end if;
  -- Entered people: h1 (two entries, one person) and h5 (absent result still counts); h2 draft, h3 not_accepted, h4 soft-deleted do not.
  if (select (x ->> 'entered_people')::integer from jsonb_array_elements(summary -> 'shows') x
      where x ->> 'show_id' = live_show::text) is distinct from 2 then
    raise exception 'FAIL: entered_people must count distinct handlers with eligible entries only (expected 2)';
  end if;
  raise notice 'PASS: admin summary: daily peaks, show ranking, deleted show hidden, entered people';

  -- MYK9-3866: an entry with no linked handler counts the dog's owner.
  insert into public.people (id, first_name, last_name, email)
  values (owner_only, 'MYK9-3866', 'Owner', 'myk9-3866-owner@example.test');
  update public.dogs set owner_id = owner_only where call_name = 'MYK9-3023 Dog 2';
  update public.entries set handler_id = null where dog_id = dogs[2];
  -- MYK9-3866: upcoming shows list without any presence; ended, draft and practice-club shows do not.
  insert into public.clubs (id, name, is_demo) values (practice_club, 'MYK9-3866 Practice Club', true);
  insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
  values (gen_random_uuid(), 'MYK9-3866 Ended', 'AKC', current_date - 10, current_date - 9, club, 'published'),
         (gen_random_uuid(), 'MYK9-3866 Draft', 'AKC', current_date + 10, current_date + 10, club, 'draft'),
         (gen_random_uuid(), 'MYK9-3866 Completed', 'AKC', current_date + 10, current_date + 10, club, 'completed'),
         (gen_random_uuid(), 'MYK9-3866 Practice', 'AKC', current_date + 10, current_date + 10, practice_club, 'published');
  delete from public.presence_show_samples;
  summary := public.get_presence_summary(30);
  if (select (x ->> 'entered_people')::integer from jsonb_array_elements(summary -> 'upcoming') x
      where x ->> 'show_id' = live_show::text) is distinct from 3 then
    raise exception 'FAIL: upcoming show should count h1, h5 and the unhandled dog''s owner: %', summary -> 'upcoming';
  end if;
  if exists (select 1 from jsonb_array_elements(summary -> 'upcoming') x
             where x ->> 'name' in ('MYK9-3866 Ended', 'MYK9-3866 Draft', 'MYK9-3866 Completed', 'MYK9-3866 Practice', 'MYK9-3023 Deleted Show')) then
    raise exception 'FAIL: upcoming lists a show it should not: %', summary -> 'upcoming';
  end if;
  raise notice 'PASS: upcoming shows with people entered';

  -- A non-admin is refused.
  create or replace function public.is_site_admin() returns boolean language sql as 'select false';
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
