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
  if captured < 1 or captured > 30 or stored <> captured then
    raise exception 'FAIL: captured %, stored %, expected 1..30 and equal', captured, stored;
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

-- anon and authenticated cannot read the table or run the capture function.
do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if has_function_privilege(r, 'public.capture_query_speed_snapshot()', 'execute') then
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
