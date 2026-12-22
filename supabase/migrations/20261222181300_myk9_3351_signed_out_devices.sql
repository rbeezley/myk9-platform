-- MYK9-3351 (step 2) -- count signed-out open devices, as their own line on the "Active users" card.
--
-- Why: record_app_heartbeat is closed to anon, so people who browse before signing in (premium lists,
-- public show pages, TV boards) are not counted at all.
--
-- What this adds:
--   * public.app_signed_out_presence: one row per signed-out device seen in the last few minutes. The
--     key is a random id the browser makes up and replaces every day. No account, IP address, name or
--     user agent is stored, and sample_app_presence() removes rows older than 10 minutes.
--   * public.record_signed_out_heartbeat(p_device_id, p_show_id): the ONLY anon write. It is open to
--     anyone by design, so it is bounded: it stores nothing but the random id, a time and the id of an
--     existing show; a repeat within a minute writes nothing; and no new device is added past 5000 rows.
--     Someone can inflate the admin-only chart up to that number, which also keeps real new devices from
--     being counted while it lasts. They cannot read anything, fill the database, or affect a signed-in
--     count.
--   * public.presence_samples.signed_out_devices: NULL on runs before this migration (no data), then a
--     count on every run, zero included.
--   * public.presence_signed_out_show_samples: the same count split by show. A separate table, so that
--     get_presence_summary() and its "peak online per show" keep meaning signed-in accounts.
--   * sample_app_presence() and get_presence_day(): copied from 20261222044700 with the signed-out
--     counts added. get_presence_summary() is unchanged.
--
-- Shared-system change: `supabase db push` needs the owner's typed approval naming this migration. It
-- must be applied before the front end that calls record_signed_out_heartbeat() is deployed (an older
-- front end keeps working either way).
-- Rollback: a follow-up migration that restores both functions from 20261222044700, drops
-- record_signed_out_heartbeat, both new tables and presence_samples.signed_out_devices.

begin;

create table public.app_signed_out_presence (
  device_id uuid primary key,
  last_seen_at timestamptz not null default now(),
  -- No foreign key to shows, for the same reason as app_presence.
  show_id uuid
);

comment on table public.app_signed_out_presence is
  'MYK9-3351: signed-out devices with the app open, keyed by a random id the browser replaces daily. Holds nothing that identifies a person; rows older than 10 minutes are removed.';

create index app_signed_out_presence_last_seen_idx on public.app_signed_out_presence (last_seen_at);

create table public.presence_signed_out_show_samples (
  sampled_at timestamptz not null,
  show_id uuid not null,
  devices integer not null check (devices > 0),
  primary key (show_id, sampled_at)
);

comment on table public.presence_signed_out_show_samples is
  'MYK9-3351: the 5-minute signed-out device count split by show. 90 days kept.';

alter table public.presence_samples
  add column signed_out_devices integer
  constraint presence_samples_signed_out_devices_check check (signed_out_devices >= 0);
comment on column public.presence_samples.signed_out_devices is
  'MYK9-3351: signed-out devices seen in the previous 5 minutes. NULL for runs before they were counted.';

alter table public.app_signed_out_presence enable row level security;
alter table public.app_signed_out_presence force row level security;
alter table public.presence_signed_out_show_samples enable row level security;
alter table public.presence_signed_out_show_samples force row level security;

create policy app_signed_out_presence_deny_all on public.app_signed_out_presence
  for all to anon, authenticated using (false) with check (false);
create policy presence_signed_out_show_samples_deny_all on public.presence_signed_out_show_samples
  for all to anon, authenticated using (false) with check (false);

revoke all on public.app_signed_out_presence from public, anon, authenticated;
revoke all on public.presence_signed_out_show_samples from public, anon, authenticated;
grant select, insert, update, delete on public.app_signed_out_presence to service_role;
grant select, insert, delete on public.presence_signed_out_show_samples to service_role;

create or replace function public.record_signed_out_heartbeat(p_device_id uuid, p_show_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  the_show uuid;
begin
  -- A signed-in caller is counted by record_app_heartbeat, never twice.
  if auth.uid() is not null or p_device_id is null then
    return;
  end if;

  -- New devices are let in one at a time, so callers cannot slip past the cap together. A caller that
  -- finds the door busy is dropped rather than queued; its next beat tries again.
  if not exists (select 1 from public.app_signed_out_presence d where d.device_id = p_device_id) then
    if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('app_signed_out_presence', 0)) then
      return;
    end if;
    if (select count(*) from public.app_signed_out_presence) >= 5000 then
      return;
    end if;
  end if;

  select sh.id into the_show
  from public.shows sh
  where sh.id = p_show_id and sh.deleted_at is null;

  insert into public.app_signed_out_presence as d (device_id, last_seen_at, show_id)
  values (p_device_id, now(), the_show)
  on conflict (device_id) do update
    set last_seen_at = excluded.last_seen_at, show_id = excluded.show_id
    -- No exception for a changed show, or a caller could alternate shows and write on every call.
    where d.last_seen_at < now() - interval '1 minute';
end;
$$;

comment on function public.record_signed_out_heartbeat(uuid, uuid) is
  'MYK9-3351: marks a signed-out device as active now. Open to anon by design; bounded to 5000 devices and one write a minute per device.';

revoke all on function public.record_signed_out_heartbeat(uuid, uuid) from public, anon, authenticated;
grant execute on function public.record_signed_out_heartbeat(uuid, uuid) to anon, service_role;

create or replace function public.sample_app_presence()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  active integer;
  signed_out integer;
  slot timestamptz := pg_catalog.date_trunc('minute', pg_catalog.clock_timestamp());
begin
  select count(*) into active
  from public.app_presence
  where last_seen_at > pg_catalog.clock_timestamp() - interval '5 minutes';

  select count(*) into signed_out
  from public.app_signed_out_presence
  where last_seen_at > pg_catalog.clock_timestamp() - interval '5 minutes';

  insert into public.presence_samples (sampled_at, active_users, signed_out_devices)
  values (slot, active, signed_out)
  on conflict (sampled_at) do nothing;

  insert into public.presence_show_samples (sampled_at, show_id, active_users)
  select slot, p.show_id, count(*)::integer
  from public.app_presence p
  where p.show_id is not null
    and p.last_seen_at > pg_catalog.clock_timestamp() - interval '5 minutes'
  group by p.show_id
  on conflict (show_id, sampled_at) do nothing;

  insert into public.presence_signed_out_show_samples (sampled_at, show_id, devices)
  select slot, p.show_id, count(*)::integer
  from public.app_signed_out_presence p
  where p.show_id is not null
    and p.last_seen_at > pg_catalog.clock_timestamp() - interval '5 minutes'
  group by p.show_id
  on conflict (show_id, sampled_at) do nothing;

  delete from public.app_signed_out_presence where last_seen_at < pg_catalog.now() - interval '10 minutes';
  delete from public.presence_signed_out_show_samples where sampled_at < pg_catalog.now() - interval '90 days';
  delete from public.app_presence where last_seen_at < pg_catalog.now() - interval '1 day';
  delete from public.presence_samples where sampled_at < pg_catalog.now() - interval '90 days';
  delete from public.presence_show_samples where sampled_at < pg_catalog.now() - interval '90 days';

  return active;
end;
$$;

comment on function public.sample_app_presence() is
  'MYK9-3023, MYK9-3351: records signed-in users and signed-out devices active in the last 5 minutes on every run (zero included), prunes old rows. Run by cron every 5 minutes.';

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
    'signed_out_since',
      (select min(s.sampled_at) from public.presence_samples s where s.signed_out_devices is not null),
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
            'users', case when p_show_id is null then s.active_users else coalesce(ss.active_users, 0) end,
            -- NULL, never 0, for a run from before signed-out devices were counted.
            'signed_out',
              case
                when s.signed_out_devices is null then null
                when p_show_id is null then s.signed_out_devices
                else coalesce(so.devices, 0)
              end)
          order by s.sampled_at)
        from public.presence_samples s
        left join public.presence_show_samples ss
          on ss.show_id = p_show_id and ss.sampled_at = s.sampled_at
        left join public.presence_signed_out_show_samples so
          on so.show_id = p_show_id and so.sampled_at = s.sampled_at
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
          from (
            select a.sampled_at from public.presence_show_samples a where a.show_id = sh.id
            union all
            select b.sampled_at from public.presence_signed_out_show_samples b where b.show_id = sh.id
          ) s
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
