-- MYK9-2932 -- nightly query-speed snapshots for the /admin/health "Query speed" card.
--
-- Why: pg_stat_statements keeps a mean since the last stats reset, so a fix (e.g. the armbands and
-- waitlist hoists, PRs 5079/5082) barely moves the lifetime number: the old slow calls stay in the
-- average. To see a change we store the cumulative counters once a night and let the page take the
-- difference between two nights (interval mean = delta total time / delta calls).
--
-- What this adds:
--   * public.query_speed_snapshots: one row per (night, query) for the 30 queries that have used
--     the most database time. Append-only; 90 days kept.
--   * public.capture_query_speed_snapshot(): reads extensions.pg_stat_statements (the owner,
--     postgres, is a member of pg_read_all_stats and has BYPASSRLS, checked 2026-12-11), inserts the
--     rows, prunes old ones.
--   * a pg_cron job at 06:50 UTC that calls it. No edge function, no Vault secret.
--
-- Access: site admins SELECT (same policy shape as system_health_snapshots). Nobody else reads the
-- table. The capture function is revoked from PUBLIC, anon and authenticated; only the cron job
-- (postgres) and service_role can run it. No SQL text is stored: only a label from a fixed set of shapes, so site admins never see raw statements.
--
-- Shared-system change: `supabase db push` needs the owner's typed approval naming this migration.
-- Rollback: a follow-up migration that unschedules the job and drops the function and table.

begin;

create table public.query_speed_snapshots (
  id uuid primary key default gen_random_uuid(),
  captured_at timestamptz not null default now(),
  -- A counter's identity is (queryid, userid, toplevel): pg_stat_statements keeps separate counters
  -- per database role and per nesting level. queryid is text because a 64-bit id does not survive a
  -- JSON number round trip through PostgREST.
  queryid text not null,
  userid bigint not null,
  toplevel boolean not null,
  -- A safe label built in the capture function, never raw SQL (see the function).
  label text not null check (label ~ '^[A-Za-z0-9 :#()_]{1,80}$'),
  calls bigint not null check (calls >= 0),
  total_exec_time_ms double precision not null check (total_exec_time_ms >= 0),
  -- When this counter entry started. It changes when the entry was evicted and recreated or the
  -- stats were reset, so a pair of rows with different values must not be differenced.
  stats_since timestamptz not null
);

comment on table public.query_speed_snapshots is
  'Append-only nightly copy of pg_stat_statements counters for the heaviest queries (MYK9-2932). The /admin/health Query speed card diffs consecutive nights. 90 days kept.';

create index query_speed_snapshots_identity_captured_idx
  on public.query_speed_snapshots (queryid, userid, toplevel, captured_at desc);
create index query_speed_snapshots_captured_idx
  on public.query_speed_snapshots (captured_at desc);

alter table public.query_speed_snapshots enable row level security;
alter table public.query_speed_snapshots force row level security;

revoke all on public.query_speed_snapshots from anon, authenticated;
grant select on public.query_speed_snapshots to authenticated;
grant select, insert, delete on public.query_speed_snapshots to service_role;

create policy query_speed_snapshots_select on public.query_speed_snapshots
  for select to authenticated
  using ((select public.is_site_admin()));

create or replace function public.capture_query_speed_snapshot()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  inserted integer;
begin
  -- Labels are derived from the normalised text but only from a fixed set of shapes: PostgREST table
  -- reads, PostgREST function calls and the realtime feed. Anything else (utility statements, comments,
  -- hand-written SQL) gets a generic label, so no raw statement text is stored or shown.
  insert into public.query_speed_snapshots
    (queryid, userid, toplevel, label, calls, total_exec_time_ms, stats_since)
  select s.queryid::text,
         s.userid::bigint,
         s.toplevel,
         case
           when s.query like '%wal->>%' then 'Realtime change feed'
           when s.query like '%pgrst_call%' and fn.m is not null then 'Function ' || fn.m[1]
           when tb.m is not null then 'Sync read: ' || tb.m[1] ||
             case sh.m[1] when 'id' then ' (ids only)' when '*' then ' (full rows)' else '' end
           else 'Other query #' || left(md5(s.queryid::text), 4)
         end,
         s.calls,
         s.total_exec_time,
         s.stats_since
  from extensions.pg_stat_statements s
  cross join lateral (select regexp_match(s.query, '"public"\."([a-z0-9_]+)"\(')) fn(m)
  cross join lateral (select regexp_match(s.query, '\mFROM\s+"public"\."([a-z0-9_]+)"')) tb(m)
  cross join lateral (
    select regexp_match(s.query, '\mSELECT\s+"public"\."[a-z0-9_]+"\.("id"|\*)\s+FROM')) sh(m)
  where s.dbid = (select d.oid from pg_catalog.pg_database d where d.datname = pg_catalog.current_database())
    and s.queryid is not null
    and s.calls >= 20
    and s.query not ilike '%pg_stat_statements%'
  order by s.total_exec_time desc
  limit 30;
  get diagnostics inserted = row_count;

  delete from public.query_speed_snapshots where captured_at < pg_catalog.now() - interval '90 days';

  return inserted;
end;
$$;

comment on function public.capture_query_speed_snapshot() is
  'MYK9-2932: copies the 30 heaviest pg_stat_statements counters (with a safe label, no SQL text) into query_speed_snapshots and prunes rows older than 90 days. Run by cron nightly; not callable by anon or authenticated.';

revoke all on function public.capture_query_speed_snapshot() from public, anon, authenticated;
grant execute on function public.capture_query_speed_snapshot() to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'nightly-query-speed-snapshot';
select cron.schedule(
  'nightly-query-speed-snapshot',
  '50 6 * * *',
  $$select public.capture_query_speed_snapshot()$$
);

notify pgrst, 'reload schema';

commit;
