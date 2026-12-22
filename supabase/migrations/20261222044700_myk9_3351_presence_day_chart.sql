-- MYK9-3351 (step 1) -- chart signed-in accounts through a day on the /admin/health "Active users" card.
--
-- Why: the 5-minute samples wrote no row when nobody was active, so a quiet slot and a run that never
-- happened looked the same. A chart that draws both as zero would show a broken job as "nobody here".
--
-- What this changes:
--   * public.presence_samples now gets one row on EVERY run, zero included. The new column
--     zeros_recorded is false on rows written before this migration and true after it, so the reader
--     knows from when a missing slot means "no count was recorded" rather than "nobody was there".
--   * public.sample_app_presence(): copied from 20261213204300 with two changes: it always stores the
--     overall sample, and it stamps the overall and per-show rows with one timestamp.
--     presence_show_samples still has no zero rows: a show's count for a run is zero when the run
--     exists and the show has no row.
--   * public.get_presence_day(p_day, p_show_id): site admins only. The runs of one America/Chicago day,
--     for everyone or one show, plus the show's entry opening moment (private.show_entry_window).
--
-- get_presence_summary() is unchanged; a day with runs but no users now appears there with a peak of 0.
--
-- Shared-system change: `supabase db push` needs the owner's typed approval naming this migration, and
-- it must be applied BEFORE the front end that calls get_presence_day() is deployed.
-- Rollback: a follow-up migration that drops get_presence_day, restores sample_app_presence() from
-- 20261213204300, deletes zero rows, restores the "> 0" check and drops zeros_recorded.

begin;

alter table public.presence_samples add column zeros_recorded boolean not null default false;
alter table public.presence_samples alter column zeros_recorded set default true;

alter table public.presence_samples drop constraint presence_samples_active_users_check;
alter table public.presence_samples
  add constraint presence_samples_active_users_check check (active_users >= 0);

comment on table public.presence_samples is
  'One row per 5-minute run: distinct users seen in the previous 5 minutes, zero included (MYK9-3351). From the first row with zeros_recorded, a missing slot means no count was recorded. 90 days kept.';
comment on column public.presence_samples.zeros_recorded is
  'MYK9-3351: false on rows written before runs with nobody active were stored.';

create or replace function public.sample_app_presence()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  active integer;
  slot timestamptz := pg_catalog.date_trunc('minute', pg_catalog.clock_timestamp());
begin
  select count(*) into active
  from public.app_presence
  where last_seen_at > pg_catalog.clock_timestamp() - interval '5 minutes';

  insert into public.presence_samples (sampled_at, active_users)
  values (slot, active)
  on conflict (sampled_at) do nothing;

  insert into public.presence_show_samples (sampled_at, show_id, active_users)
  select slot, p.show_id, count(*)::integer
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
  'MYK9-3023, MYK9-3351: records the number of users active in the last 5 minutes on every run (zero included), prunes old rows. Run by cron every 5 minutes.';

revoke all on function public.sample_app_presence() from public, anon, authenticated;
grant execute on function public.sample_app_presence() to service_role;

create or replace function public.get_presence_day(p_day date default null, p_show_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  today date := (pg_catalog.now() at time zone 'America/Chicago')::date;
  the_day date := coalesce(p_day, (pg_catalog.now() at time zone 'America/Chicago')::date);
  day_start timestamptz;
  day_end timestamptz;
begin
  if not (select public.is_site_admin()) then
    raise exception 'Only site admins can read active-user counts' using errcode = '42501';
  end if;

  day_start := the_day::timestamp at time zone 'America/Chicago';
  day_end := (the_day + 1)::timestamp at time zone 'America/Chicago';

  return pg_catalog.jsonb_build_object(
    'day', the_day::text,
    'today', today::text,
    'day_start', day_start,
    'day_end', day_end,
    'first_recorded_at', (select min(s.sampled_at) from public.presence_samples s),
    'zeros_recorded_since',
      (select min(s.sampled_at) from public.presence_samples s where s.zeros_recorded),
    'last_count_at', (select max(s.sampled_at) from public.presence_samples s),
    'entry_opens_at',
      (select w.opens_at
       from public.shows sh
       cross join lateral private.show_entry_window(
         sh.id, sh.entry_open_date, sh.entry_open_time, sh.entry_close_date, sh.entry_close_time) w
       where sh.id = p_show_id and sh.deleted_at is null),
    'points',
      coalesce((
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'at', s.sampled_at,
            'users', case when p_show_id is null then s.active_users else coalesce(ss.active_users, 0) end)
          order by s.sampled_at)
        from public.presence_samples s
        left join public.presence_show_samples ss
          on ss.show_id = p_show_id and ss.sampled_at = s.sampled_at
        where s.sampled_at >= day_start and s.sampled_at < day_end
      ), '[]'::jsonb),
    -- Every show the chart can still draw, not only the ones get_presence_summary() shortlists.
    'shows',
      coalesce((
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object('show_id', sh.id, 'name', sh.name)
          order by latest.sampled_at desc, sh.name)
        from public.shows sh
        cross join lateral (
          select max(s.sampled_at) as sampled_at
          from public.presence_show_samples s
          where s.show_id = sh.id
        ) latest
        where sh.deleted_at is null and latest.sampled_at is not null
      ), '[]'::jsonb)
  );
end;
$$;

comment on function public.get_presence_day(date, uuid) is
  'MYK9-3351: site admins only. The 5-minute active-user counts of one America/Chicago day, for everyone or one show, with that show''s entry opening moment.';

revoke all on function public.get_presence_day(date, uuid) from public, anon, authenticated;
grant execute on function public.get_presence_day(date, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
