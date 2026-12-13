-- MYK9-3023 -- peak simultaneous users for the /admin/health "Active users" card.
--
-- Why: nothing records how many people use the app at once, so a load-test result (the G9 rehearsal
-- simulates 358 sessions) cannot be compared with real show-day use. analytics_events only holds PWA
-- install events, so it cannot show activity.
--
-- What this adds:
--   * public.app_presence: ONE row per user (upsert), last_seen_at refreshed by a heartbeat the open app
--     sends about every 2 minutes. No per-beat history, so the write is a single-row upsert.
--     It also carries the show the device is working in (NULL when it is not in a show), so the page can
--     compare each show's peak with the number of people entered in it.
--   * public.record_app_heartbeat(p_show_id): the only way to write it. A signed-in user can only touch their
--     own row; an unknown show id is stored as NULL.
--   * public.presence_samples: one row every 5 minutes (only when someone is active) with the number of
--     distinct users seen in the last 5 minutes. A gap means nobody was active. 90 days kept.
--   * public.presence_show_samples: the same sample split by show (one row per show active in the slot).
--   * public.sample_app_presence(): run by pg_cron every 5 minutes; also drops presence rows older than a day.
--   * public.get_presence_summary(p_days): site admins only. Returns "active now", the daily peak
--     (America/Chicago days) and, per show, the peak online at once next to the number of different people
--     entered (distinct handlers, not dog entries; a live entry that is not a draft, declined, moved, withdrawn, scratched, waitlisted or an expired promotion counts; absent and pulled dogs still do), for the 12 shows with the most
--     recent activity (deleted shows left out), so the
--     page does no arithmetic over raw samples.
--
-- Access: nobody reads or writes the tables directly (no grants to anon or authenticated). The heartbeat
-- and summary functions are SECURITY DEFINER with a pinned search_path; the sampler is cron/service_role only.
--
-- Shared-system change: `supabase db push` needs the owner's typed approval naming this migration.
-- Rollback: a follow-up migration that unschedules the job and drops the functions and tables.

begin;

create table public.app_presence (
  user_id uuid primary key references auth.users (id) on delete cascade,
  last_seen_at timestamptz not null default now(),
  -- Deliberately no foreign key to shows: hard_delete_show() refuses when a new edge to shows appears,
  -- and telemetry should never block deleting a show. The heartbeat only stores ids of shows that exist.
  show_id uuid
);

comment on table public.app_presence is
  'One row per user: when the open app last sent a heartbeat (MYK9-3023). Rows older than a day are removed by sample_app_presence().';

create index app_presence_last_seen_idx on public.app_presence (last_seen_at);

create table public.presence_samples (
  sampled_at timestamptz primary key,
  active_users integer not null check (active_users > 0)
);

comment on table public.presence_samples is
  'Every 5 minutes with at least one active user: distinct users seen in the previous 5 minutes (MYK9-3023). A missing slot means nobody was active. 90 days kept.';

create table public.presence_show_samples (
  sampled_at timestamptz not null,
  show_id uuid not null, -- no foreign key, see app_presence; rows for deleted shows are ignored by the summary and pruned after 90 days
  active_users integer not null check (active_users > 0),
  primary key (show_id, sampled_at)
);

comment on table public.presence_show_samples is
  'The 5-minute active-user sample split by show (MYK9-3023). Only devices that reported a show are counted. 90 days kept.';

alter table public.app_presence enable row level security;
alter table public.app_presence force row level security;
alter table public.presence_samples enable row level security;
alter table public.presence_samples force row level security;
alter table public.presence_show_samples enable row level security;
alter table public.presence_show_samples force row level security;

-- Explicit deny-all: nobody but the SECURITY DEFINER functions and service_role touches these tables.
create policy app_presence_deny_all on public.app_presence
  for all to anon, authenticated using (false) with check (false);
create policy presence_samples_deny_all on public.presence_samples
  for all to anon, authenticated using (false) with check (false);
create policy presence_show_samples_deny_all on public.presence_show_samples
  for all to anon, authenticated using (false) with check (false);

revoke all on public.app_presence from public, anon, authenticated;
revoke all on public.presence_samples from public, anon, authenticated;
revoke all on public.presence_show_samples from public, anon, authenticated;
grant select, insert, delete on public.presence_show_samples to service_role;
grant select, insert, update, delete on public.app_presence to service_role;
grant select, insert, delete on public.presence_samples to service_role;

-- The person-merge column map (MYK9-2883) must name every column that points at a sign-in.
insert into private.person_merge_column_map (table_name, column_name, refers_to, rule, note) values
  ('app_presence', 'user_id', 'sign_in', 'stays', 'transient heartbeat, pruned after a day')
on conflict (table_name, column_name) do nothing;

create or replace function public.record_app_heartbeat(p_show_id uuid default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.app_presence (user_id, last_seen_at, show_id)
  select auth.uid(), now(),
         (select sh.id from public.shows sh where sh.id = p_show_id and sh.deleted_at is null)
  where auth.uid() is not null
  on conflict (user_id) do update
    set last_seen_at = excluded.last_seen_at, show_id = excluded.show_id;
$$;

comment on function public.record_app_heartbeat(uuid) is
  'MYK9-3023: marks the calling user as active now, in the given show when it exists. One-row upsert; anon calls do nothing.';

revoke all on function public.record_app_heartbeat(uuid) from public, anon, authenticated;
grant execute on function public.record_app_heartbeat(uuid) to authenticated, service_role;

create or replace function public.sample_app_presence()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  active integer;
begin
  select count(*) into active
  from public.app_presence
  where last_seen_at > pg_catalog.clock_timestamp() - interval '5 minutes';

  if active > 0 then
    insert into public.presence_samples (sampled_at, active_users)
    values (pg_catalog.date_trunc('minute', pg_catalog.clock_timestamp()), active)
    on conflict (sampled_at) do nothing;
  end if;

  insert into public.presence_show_samples (sampled_at, show_id, active_users)
  select pg_catalog.date_trunc('minute', pg_catalog.clock_timestamp()), p.show_id, count(*)::integer
  from public.app_presence p
  where p.show_id is not null
    and p.last_seen_at > pg_catalog.clock_timestamp() - interval '5 minutes'
  group by p.show_id
  on conflict (show_id, sampled_at) do nothing;

  delete from public.app_presence where last_seen_at < pg_catalog.now() - interval '1 day';
  delete from public.presence_samples where sampled_at < pg_catalog.now() - interval '90 days';
  delete from public.presence_show_samples where sampled_at < pg_catalog.now() - interval '90 days';

  return active;
end;
$$;

comment on function public.sample_app_presence() is
  'MYK9-3023: records the number of users active in the last 5 minutes (only when above zero), prunes old rows. Run by cron every 5 minutes.';

revoke all on function public.sample_app_presence() from public, anon, authenticated;
grant execute on function public.sample_app_presence() to service_role;

create or replace function public.get_presence_summary(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  days_back integer := least(greatest(coalesce(p_days, 30), 1), 90);
begin
  if not (select public.is_site_admin()) then
    raise exception 'Only site admins can read active-user counts' using errcode = '42501';
  end if;

  return pg_catalog.jsonb_build_object(
    'active_now',
      (select count(*) from public.app_presence
       where last_seen_at > pg_catalog.clock_timestamp() - interval '5 minutes'),
    'days',
      coalesce((
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object('day', d.day, 'peak_users', d.peak_users, 'peak_at', d.peak_at)
          order by d.day desc)
        from (
          select distinct on (c.day) c.day, c.active_users as peak_users, c.sampled_at as peak_at
          from (
            select ((s.sampled_at at time zone 'America/Chicago')::date)::text as day,
                   s.active_users, s.sampled_at
            from public.presence_samples s
            where s.sampled_at >= pg_catalog.now() - pg_catalog.make_interval(days => days_back)
          ) c
          order by c.day, c.active_users desc, c.sampled_at
        ) d
      ), '[]'::jsonb),
    'shows',
      coalesce((
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'show_id', x.show_id, 'name', x.name, 'start_date', x.start_date, 'end_date', x.end_date,
            'peak_users', x.peak_users, 'peak_at', x.peak_at, 'entered_people', x.entered_people)
          order by x.last_active_at desc, x.start_date desc, x.name)
        from (
          select sh.id as show_id, sh.name, sh.start_date, sh.end_date, pk.peak_users, pk.peak_at, pk.last_active_at,
                 (select count(distinct e.handler_id)
                  from public.entries e
                  where e.show_id = sh.id
                    and e.deleted_at is null
                    and e.handler_id is not null
                    -- Deliberately simple (owner decision 2026-12-13): a live entry that is not a draft, declined,
                    -- moved, withdrawn, scratched, waitlisted or an expired promotion. Dogs marked absent or pulled
                    -- at the gate still count, so the figure can run a little high; it is for capacity planning.
                    and coalesce(e.entry_status, '') not in ('', 'no-status', 'draft', 'not_accepted', 'moved',
                                                             'withdrawn', 'scratched', 'waitlisted',
                                                             'promotion-expired')) as entered_people
          from public.shows sh
          cross join lateral (
            select s2.active_users as peak_users, s2.sampled_at as peak_at,
                   max(s2.sampled_at) over () as last_active_at
            from public.presence_show_samples s2
            where s2.show_id = sh.id
              and s2.sampled_at >= pg_catalog.now() - pg_catalog.make_interval(days => days_back)
            order by s2.active_users desc, s2.sampled_at
            limit 1
          ) pk
          where sh.deleted_at is null
          order by pk.last_active_at desc, sh.start_date desc
          limit 12
        ) x
      ), '[]'::jsonb)
  );
end;
$$;

comment on function public.get_presence_summary(integer) is
  'MYK9-3023: site admins only. Users active in the last 5 minutes, the highest 5-minute sample per America/Chicago day, and per show the peak online next to the distinct people entered.';

revoke all on function public.get_presence_summary(integer) from public, anon, authenticated;
grant execute on function public.get_presence_summary(integer) to authenticated, service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'sample-app-presence';
select cron.schedule(
  'sample-app-presence',
  '*/5 * * * *',
  $$select public.sample_app_presence()$$
);

notify pgrst, 'reload schema';

commit;
