-- MYK9-3866: people entered per show, ahead of show day, on the "Active users" card.
--
--   1. private.show_entered_people() is the one people rule: the owner's 2026-12-13 rule
--      (MYK9-3023), and when an entry has no linked handler the dog's owner is counted
--      (owner-approved 2026-12-31). The app counts the same way for a show's Details page
--      (apps/myk9show/src/features/_shared/showTotals.ts).
--   2. get_presence_summary() gains 'upcoming': shows that have not ended, not draft,
--      cancelled, completed or a practice club's, soonest first, with the people entered, before
--      anyone has been online for them. 'shows' keeps its meaning.

begin;

create or replace function private.show_entered_people(p_show_id uuid)
returns bigint
language sql
stable
set search_path = ''
as $$
  select count(distinct coalesce(e.handler_id, d.owner_id))
  from public.entries e
  left join public.dogs d on d.id = e.dog_id
  where e.show_id = p_show_id
    and e.deleted_at is null
    -- Deliberately simple (owner decision 2026-12-13). Dogs marked absent or pulled still count.
    and coalesce(e.entry_status, '') not in ('', 'no-status', 'draft', 'not_accepted', 'moved',
                                             'withdrawn', 'scratched', 'waitlisted',
                                             'promotion-expired');
$$;

revoke all on function private.show_entered_people(uuid) from public, anon, authenticated;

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
                 private.show_entered_people(sh.id) as entered_people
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
      ), '[]'::jsonb),
    'upcoming',
      coalesce((
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'show_id', u.show_id, 'name', u.name, 'start_date', u.start_day,
            'entries_closed', u.entries_closed, 'entered_people', u.entered_people)
          order by u.start_day, u.name)
        from (
          select sh.id as show_id, sh.name,
                 (sh.start_date at time zone 'UTC')::date as start_day,
                 coalesce(w.closes_at <= pg_catalog.now(), false) as entries_closed,
                 private.show_entered_people(sh.id) as entered_people
          from public.shows sh
          join public.clubs c on c.id = sh.club_id
          cross join lateral private.show_entry_window(
            sh.id, sh.entry_open_date, sh.entry_open_time, sh.entry_close_date, sh.entry_close_time) w
          where sh.deleted_at is null
            and coalesce(sh.status, '') not in ('draft', 'cancelled', 'completed')
            and not c.is_demo
            -- "Today" is the show's own calendar day (w.tz), as the show-completion rule reads it.
            and (coalesce(sh.end_date, sh.start_date) at time zone 'UTC')::date
                >= (pg_catalog.now() at time zone w.tz)::date
          order by sh.start_date, sh.name
          limit 20
        ) u
      ), '[]'::jsonb)
  );
end;
$$;

comment on function public.get_presence_summary(integer) is
  'MYK9-3023, MYK9-3866: site admins only. Users active now, the daily peaks, per show the peak online next to the people entered, and upcoming shows with the people entered.';

revoke all on function public.get_presence_summary(integer) from public, anon, authenticated;
grant execute on function public.get_presence_summary(integer) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
