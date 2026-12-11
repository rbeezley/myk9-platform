-- MYK9-2932: behavioral test for public.capture_query_speed_snapshot() and query_speed_snapshots,
-- added by 20261211024700_myk9_2932_query_speed_snapshots.sql.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/myk9_2932_query_speed_snapshots_test.sql
--
-- Every fixture rolls back. Assumes the harness connects as a superuser (as the other fixtures do).

begin;

-- Twenty-five separate top-level statements: pg_stat_statements does not count statements nested
-- inside a DO block (track = top), and the capture ignores queries with fewer than 20 calls.
select 'select count(*) from public.clubs where name = ''myk9-2932-marker'''
from generate_series(1, 25) \gexec

do $$
declare
  captured integer;
  stored integer;
begin
  captured := public.capture_query_speed_snapshot();
  select count(*) into stored from public.query_speed_snapshots;
  if captured < 1 or stored <> captured
     or (select count(distinct queryid) from public.query_speed_snapshots) > 30 then
    raise exception 'FAIL: captured %, stored %, expected equal and at most 30 queries', captured, stored;
  end if;
  raise notice 'PASS: capture stored % rows', captured;

  -- No SQL text is stored: every label is one of the fixed shapes.
  if exists (
    select 1 from public.query_speed_snapshots
    where label !~ '^(Realtime change feed|Function [a-z0-9_]+|Sync read: [a-z0-9_]+( \(ids only\)| \(full rows\))?|Other query #[0-9a-f]{4})$'
  ) then
    raise exception 'FAIL: a label is not from the fixed set';
  end if;
  if exists (select 1 from public.query_speed_snapshots where label ilike '%pg_stat_statements%') then
    raise exception 'FAIL: pg_stat_statements queries must be excluded';
  end if;
  raise notice 'PASS: labels are safe, self-queries excluded';

  -- A first snapshot has no previous one: every delta is unknown (NULL), never zero.
  if exists (select 1 from public.query_speed_snapshots where delta_calls is not null or delta_total_ms is not null) then
    raise exception 'FAIL: first snapshot must have NULL deltas';
  end if;
  raise notice 'PASS: first snapshot deltas are NULL';

  -- Rows older than 90 days are pruned by the next capture.
  insert into public.query_speed_snapshots
    (captured_at, queryid, userid, toplevel, label, calls, total_exec_time_ms, stats_since)
  values (now() - interval '91 days', 'old', 1, true, 'Other query #0000', 1, 1, now()),
         (now() - interval '89 days', 'recent', 1, true, 'Other query #0001', 1, 1, now());
  perform public.capture_query_speed_snapshot();
  if exists (select 1 from public.query_speed_snapshots where queryid = 'old') then
    raise exception 'FAIL: 91-day-old row should be pruned';
  end if;
  if not exists (select 1 from public.query_speed_snapshots where queryid = 'recent') then
    raise exception 'FAIL: 89-day-old row should be kept';
  end if;
  raise notice 'PASS: 90-day retention';
end $$;

-- Deltas, with three known queries. A and B are cheap probes with different shapes (so different query
-- ids: pg_stat_statements ignores aliases and comments when it hashes a statement; the comment only
-- lets the fixture find its own entry); C is shaped like a PostgREST id-only read so its label can be checked. The capture is asked for
-- every query (p_max_queries 100000) so the fixture does not depend on what else the database ran.
-- Rows are stamped with the real clock, and every live counter here started before the first capture,
-- so a previous snapshot is always later than the counters' real start.
create temp table fixture_ids (name text primary key, queryid text);
create temp table fx (k text primary key, v timestamptz);

select '/* myk9_2932_a */ select count(*) from public.clubs where name = ''x'' and id is not null' from generate_series(1, 25) \gexec
select '/* myk9_2932_b */ select count(*) from public.clubs where name = ''x'' and name is not null' from generate_series(1, 25) \gexec
select 'SELECT "public"."clubs"."id" FROM "public"."clubs" LIMIT 1' from generate_series(1, 25) \gexec

delete from public.query_speed_snapshots;
select pg_sleep(0.05);
select public.capture_query_speed_snapshot(100000);

insert into fixture_ids
select 'a', queryid::text from extensions.pg_stat_statements
where query like '%myk9_2932_a%' and query not like '%pg_stat_statements%' limit 1;
insert into fixture_ids
select 'b', queryid::text from extensions.pg_stat_statements
where query like '%myk9_2932_b%' and query not like '%pg_stat_statements%' limit 1;
insert into fixture_ids
select 'c', queryid::text from extensions.pg_stat_statements
where query like 'SELECT "public"."clubs"."id" FROM "public"."clubs"%' limit 1;

do $$
begin
  if (select count(*) from fixture_ids) <> 3 then
    raise exception 'FAIL: fixture queries a, b, c were not all found in pg_stat_statements';
  end if;
  if exists (select 1 from public.query_speed_snapshots where delta_calls is not null) then
    raise exception 'FAIL: the baseline snapshot must have NULL deltas';
  end if;
  if not exists (
    select 1 from public.query_speed_snapshots s join fixture_ids f on f.queryid = s.queryid
    where f.name = 'c' and s.label = 'Sync read: clubs (ids only)'
  ) then
    raise exception 'FAIL: the id-only read must be labelled "Sync read: clubs (ids only)"';
  end if;
  raise notice 'PASS: baseline has NULL deltas; id-only label carries its suffix';
end $$;

-- 1. Same counters on both nights: the delta is exactly the counter difference.
select '/* myk9_2932_a */ select count(*) from public.clubs where name = ''x'' and id is not null' from generate_series(1, 30) \gexec
select '/* myk9_2932_b */ select count(*) from public.clubs where name = ''x'' and name is not null' from generate_series(1, 40) \gexec
select pg_sleep(0.05);
insert into fx select 'prev_at', max(captured_at) from public.query_speed_snapshots;
select public.capture_query_speed_snapshot(100000);

do $$
declare
  a_calls bigint;
  b_calls bigint;
  bad integer;
begin
  select sum(n.delta_calls) into a_calls from public.query_speed_snapshots n
    join fixture_ids f on f.queryid = n.queryid where f.name = 'a' and n.captured_at > (select v from fx where k = 'prev_at');
  select sum(n.delta_calls) into b_calls from public.query_speed_snapshots n
    join fixture_ids f on f.queryid = n.queryid where f.name = 'b' and n.captured_at > (select v from fx where k = 'prev_at');
  if a_calls is distinct from 30 or b_calls is distinct from 40 then
    raise exception 'FAIL: deltas for a and b should be 30 and 40, got % and %', a_calls, b_calls;
  end if;
  select count(*) into bad
  from public.query_speed_snapshots n
  join public.query_speed_snapshots p
    on p.queryid = n.queryid and p.userid = n.userid and p.toplevel = n.toplevel
   and p.captured_at = (select v from fx where k = 'prev_at') and n.captured_at > (select v from fx where k = 'prev_at') and p.stats_since = n.stats_since
  where n.delta_calls is not null
    and (n.delta_calls is distinct from n.calls - p.calls
      or n.delta_total_ms is distinct from n.total_exec_time_ms - p.total_exec_time_ms);
  if bad > 0 then
    raise exception 'FAIL: % rows whose delta is not the counter difference', bad;
  end if;
  raise notice 'PASS: deltas equal the counter difference (a = 30, b = 40)';
end $$;

-- 2. A counter that changed generation AFTER the previous snapshot: the stored previous row says the
--    entry started earlier than the live one, and the previous snapshot is dated before the live start.
--    The night is unknown (NULL) for the query; the control query keeps its delta.
delete from public.query_speed_snapshots where captured_at > (select v from fx where k = 'prev_at');
-- Dated from the fixture's own counters (a, b), never from older unrelated ones, so the previous
-- snapshot stays inside the 36-hour comparison window on any database.
update public.query_speed_snapshots set
  captured_at = (
    select min(s.stats_since) from public.query_speed_snapshots s
    join fixture_ids f on f.queryid = s.queryid and f.name in ('a', 'b')
  ) - interval '1 hour';
update public.query_speed_snapshots s set stats_since = s.captured_at - interval '1 day'
from fixture_ids f where f.queryid = s.queryid and f.name = 'a';
insert into fx select 'prev2_at', max(captured_at) from public.query_speed_snapshots;
select '/* myk9_2932_a */ select count(*) from public.clubs where name = ''x'' and id is not null' from generate_series(1, 5) \gexec
select public.capture_query_speed_snapshot(100000);

do $$
begin
  if not exists (
    select 1 from public.query_speed_snapshots n join fixture_ids f on f.queryid = n.queryid
    where f.name = 'a' and n.captured_at > (select v from fx where k = 'prev2_at')
  ) then
    raise exception 'FAIL: query a must still be captured';
  end if;
  if exists (
    select 1 from public.query_speed_snapshots n join fixture_ids f on f.queryid = n.queryid
    where f.name = 'a' and n.captured_at > (select v from fx where k = 'prev2_at') and n.delta_calls is not null
  ) then
    raise exception 'FAIL: a counter that changed generation must have a NULL delta, even though it started after the previous snapshot';
  end if;
  -- b's stored previous row has the live stats_since, so its delta is the plain difference since the
  -- baseline (the 40 calls made after it).
  if not exists (
    select 1 from public.query_speed_snapshots n join fixture_ids f on f.queryid = n.queryid
    where f.name = 'b' and n.captured_at > (select v from fx where k = 'prev2_at') and n.delta_calls is not null
  ) then
    raise exception 'FAIL: the control query b must keep a known delta';
  end if;
  raise notice 'PASS: generation change gives NULL, control keeps its delta';
end $$;

-- 3. A counter of the previous snapshot that vanished makes the whole query unknown for the night.
delete from public.query_speed_snapshots;
select pg_sleep(0.05);
select public.capture_query_speed_snapshot(100000);
insert into public.query_speed_snapshots
  (captured_at, queryid, userid, toplevel, label, calls, total_exec_time_ms, stats_since)
select s.captured_at, s.queryid, 2147483000, s.toplevel, s.label, s.calls, s.total_exec_time_ms, s.stats_since
from public.query_speed_snapshots s join fixture_ids f on f.queryid = s.queryid where f.name = 'a';
insert into fx select 'prev3_at', max(captured_at) from public.query_speed_snapshots;
select '/* myk9_2932_a */ select count(*) from public.clubs where name = ''x'' and id is not null' from generate_series(1, 5) \gexec
select '/* myk9_2932_b */ select count(*) from public.clubs where name = ''x'' and name is not null' from generate_series(1, 5) \gexec
select public.capture_query_speed_snapshot(100000);

do $$
begin
  if not exists (
    select 1 from public.query_speed_snapshots n join fixture_ids f on f.queryid = n.queryid
    where f.name = 'a' and n.captured_at > (select v from fx where k = 'prev3_at')
  ) then
    raise exception 'FAIL: query a must still be captured';
  end if;
  if exists (
    select 1 from public.query_speed_snapshots n join fixture_ids f on f.queryid = n.queryid
    where f.name = 'a' and n.captured_at > (select v from fx where k = 'prev3_at') and n.delta_calls is not null
  ) then
    raise exception 'FAIL: a vanished counter must make its query''s night unknown';
  end if;
  if not exists (
    select 1 from public.query_speed_snapshots n join fixture_ids f on f.queryid = n.queryid
    where f.name = 'b' and n.captured_at > (select v from fx where k = 'prev3_at') and n.delta_calls = 5
  ) then
    raise exception 'FAIL: the control query b must keep its delta of 5';
  end if;
  raise notice 'PASS: vanished counter makes its query unknown, control unaffected';
end $$;

-- 4. A previous snapshot older than 36 hours is not "last night": every delta is NULL.
update public.query_speed_snapshots set captured_at = clock_timestamp() - interval '3 days';
insert into fx select 'prev4_at', max(captured_at) from public.query_speed_snapshots;
select '/* myk9_2932_b */ select count(*) from public.clubs where name = ''x'' and name is not null' from generate_series(1, 5) \gexec
select public.capture_query_speed_snapshot(100000);

do $$
begin
  if not exists (select 1 from public.query_speed_snapshots where captured_at > (select v from fx where k = 'prev4_at'))
     or exists (select 1 from public.query_speed_snapshots where captured_at > (select v from fx where k = 'prev4_at') and delta_calls is not null) then
    raise exception 'FAIL: a previous snapshot over 36 hours old must give NULL deltas';
  end if;
  raise notice 'PASS: stale previous snapshot gives NULL deltas';
end $$;

-- anon and authenticated cannot read the table or run the capture function.
do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if has_function_privilege(r, 'public.capture_query_speed_snapshot(integer)', 'execute') then
      raise exception 'FAIL: % can execute capture_query_speed_snapshot', r;
    end if;
  end loop;
  if has_table_privilege('anon', 'public.query_speed_snapshots', 'select') then
    raise exception 'FAIL: anon can select query_speed_snapshots';
  end if;
  raise notice 'PASS: grants (anon none, authenticated select only via site-admin policy)';
end $$;

-- A signed-in non-admin reads zero rows (the policy needs is_site_admin()).
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000293201","role":"authenticated"}', true);
do $$
begin
  if (select count(*) from public.query_speed_snapshots) <> 0 then
    raise exception 'FAIL: a non-admin read snapshot rows';
  end if;
  raise notice 'PASS: non-admin sees no rows';
end $$;

rollback;
