-- MYK9-2932 -- nightly query-speed snapshots for the /admin/health "Query speed" card.
--
-- Why: pg_stat_statements keeps a mean since the last stats reset, so a fix (e.g. the armbands and
-- waitlist hoists, PRs 5079/5082) barely moves the lifetime number: the old slow calls stay in the
-- average. To see a change we store the cumulative counters once a night and let the page take the
-- difference between two nights (interval mean = delta total time / delta calls).
--
-- What this adds:
--   * public.query_speed_snapshots: one row per (night, counter) for every counter of the 30 queries
--     that have used the most database time. A counter is (queryid, userid, toplevel): pg_stat_statements
--     keeps separate counters per role and nesting level. Each row carries the raw counters AND the
--     part of them that happened since the previous snapshot (delta_calls, delta_total_ms), worked out
--     here in SQL so the page only adds up finished numbers. Append-only; 90 days kept.
--   * public.capture_query_speed_snapshot(): reads extensions.pg_stat_statements (the owner,
--     postgres, is a member of pg_read_all_stats and has BYPASSRLS, checked 2026-12-11), inserts the
--     rows, prunes old ones.
--   * a pg_cron job at 06:50 UTC that calls it. No edge function, no Vault secret.
--
-- When a delta is NULL (unknown, never zero): there is no previous snapshot, the previous one is more
-- than 36 hours old, or the counter entry predates the previous snapshot yet its counters cannot be
-- compared (evicted and recreated, or reset). A counter whose entry started AFTER the previous
-- snapshot has its whole counters as delta. All counters of a query are captured together, so a night
-- is complete for a query or has a NULL somewhere and the page ignores it.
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
  stats_since timestamptz not null,
  -- Part of calls and total time since the previous snapshot; NULL when that cannot be known.
  delta_calls bigint check (delta_calls >= 0),
  delta_total_ms double precision check (delta_total_ms >= 0)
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

create or replace function public.capture_query_speed_snapshot(p_max_queries integer default 30)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  inserted integer;
  prev_at timestamptz;
  -- Real time, not now(): counters can start after the transaction did, and every comparison below
  -- is against a counter's real start time.
  taken_at timestamptz := pg_catalog.clock_timestamp();
begin
  select max(q.captured_at) into prev_at from public.query_speed_snapshots q;
  -- No earlier snapshot, or one too old to be "the night before": every delta is unknown.
  if prev_at is not null and prev_at < taken_at - interval '36 hours' then
    prev_at := null;
  end if;

  -- Labels are derived from the normalised text but only from a fixed set of shapes: PostgREST table
  -- reads, PostgREST function calls and the realtime feed. Anything else (utility statements, comments,
  -- hand-written SQL) gets a generic label, so no raw statement text is stored or shown.
  insert into public.query_speed_snapshots
    (captured_at, queryid, userid, toplevel, label, calls, total_exec_time_ms, stats_since, delta_calls, delta_total_ms)
  with ranked as (
    select r.queryid
    from extensions.pg_stat_statements r
    where r.dbid = (select d.oid from pg_catalog.pg_database d where d.datname = pg_catalog.current_database())
      and r.queryid is not null
      and r.query not ilike '%pg_stat_statements%'
    group by r.queryid
    having sum(r.calls) >= 20
    order by sum(r.total_exec_time) desc
    limit greatest(p_max_queries, 1)
  )
  select taken_at,
         s.queryid::text,
         s.userid::bigint,
         s.toplevel,
         left(
           case
             when s.query like '%wal->>%' then 'Realtime change feed'
             when s.query like '%pgrst_call%' and fn.m is not null then 'Function ' || fn.m[1]
             when tb.m is not null then 'Sync read: ' || tb.m[1] ||
               case sh.m[1] when '"id"' then ' (ids only)' when '*' then ' (full rows)' else '' end
             else 'Other query #' || left(md5(s.queryid::text), 4)
           end, 80),
         s.calls,
         s.total_exec_time,
         s.stats_since,
         d.calls_delta,
         d.total_delta
  from extensions.pg_stat_statements s
  join ranked on ranked.queryid = s.queryid
  left join public.query_speed_snapshots p
    on prev_at is not null
   and p.captured_at = prev_at
   and p.queryid = s.queryid::text
   and p.userid = s.userid::bigint
   and p.toplevel = s.toplevel
  cross join lateral (select regexp_match(s.query, '"public"\."([a-z0-9_]+)"\(')) fn(m)
  cross join lateral (select regexp_match(s.query, '\mFROM\s+"public"\."([a-z0-9_]+)"')) tb(m)
  cross join lateral (
    select regexp_match(s.query, '\mSELECT\s+"public"\."[a-z0-9_]+"\.("id"|\*)\s+FROM')) sh(m)
  cross join lateral (
    select
      case
        when prev_at is null then null::bigint
        when p.id is not null then
          case when p.stats_since = s.stats_since and s.calls >= p.calls
                    and s.total_exec_time >= p.total_exec_time_ms
               then s.calls - p.calls end
        when s.stats_since > prev_at then s.calls
        else null::bigint
      end as calls_delta,
      case
        when prev_at is null then null::double precision
        when p.id is not null then
          case when p.stats_since = s.stats_since and s.calls >= p.calls
                    and s.total_exec_time >= p.total_exec_time_ms
               then s.total_exec_time - p.total_exec_time_ms end
        when s.stats_since > prev_at then s.total_exec_time
        else null::double precision
      end as total_delta
  ) d
  where s.dbid = (select dd.oid from pg_catalog.pg_database dd where dd.datname = pg_catalog.current_database());
  get diagnostics inserted = row_count;

  -- A counter that was in the previous snapshot and is gone now (evicted, or reset) took some of the
  -- night's calls with it: every other counter of that query would show a partial night, so the whole
  -- query's night becomes unknown.
  update public.query_speed_snapshots n
  set delta_calls = null, delta_total_ms = null
  where n.captured_at = taken_at
    and prev_at is not null
    and exists (
      select 1
      from public.query_speed_snapshots p
      where p.captured_at = prev_at
        and p.queryid = n.queryid
        and not exists (
          select 1 from public.query_speed_snapshots c
          where c.captured_at = taken_at
            and c.queryid = p.queryid and c.userid = p.userid and c.toplevel = p.toplevel
        )
    );

  delete from public.query_speed_snapshots where captured_at < pg_catalog.now() - interval '90 days';

  return inserted;
end;
$$;

comment on function public.capture_query_speed_snapshot(integer) is
  'MYK9-2932: copies every counter of the heaviest queries (30 by default; the parameter exists so tests can capture all) (safe label, no SQL text) into query_speed_snapshots with its change since the previous snapshot, and prunes rows older than 90 days. Run by cron nightly; not callable by anon or authenticated.';

revoke all on function public.capture_query_speed_snapshot(integer) from public, anon, authenticated;
grant execute on function public.capture_query_speed_snapshot(integer) to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'nightly-query-speed-snapshot';
select cron.schedule(
  'nightly-query-speed-snapshot',
  '50 6 * * *',
  $$select public.capture_query_speed_snapshot()$$
);

notify pgrst, 'reload schema';

commit;
