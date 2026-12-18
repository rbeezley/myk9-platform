-- MYK9-3038: get_account_today_entries() cost ~10 ms of PLANNING per call (a SQL-language
-- SECURITY DEFINER function is never inlined, so its 3-way UNION + 7 joins were re-planned on
-- every call, twice with the wrapper); executing it for a typical exhibitor takes well under
-- 1 ms. PL/pgSQL caches the plan per connection, so the same body measured 0.55 ms vs 10.6 ms
-- per call on prod (200-call loop, rolled back). Body, signature, grants and behavior are
-- unchanged; only the language changes.

begin;

create or replace function public.get_account_today_entries_at(p_at timestamptz)
returns table (
  entry_id uuid,
  show_id uuid,
  show_name text,
  class_id uuid,
  trial_id uuid,
  class_name text,
  class_start_time text
)
language plpgsql
stable
security definer
set search_path = ''
as $func$
begin
  return query
  with me as (
      select id as person_id
      from public.people
      where auth_user_id = auth.uid()
        and deleted_at is null
      limit 1
    ),
    today_shows as (
      select s.id, s.name
      from public.shows s
      cross join lateral (
        -- Same primary-trial rule as submit_entries (MYK9-979): earliest live
        -- trial, zone validated against public.timezone_names, New York fallback.
        select coalesce(
          (
            select n.name
            from public.timezone_names n
            where n.name = (
              select t.timezone
              from public.trials t
              where t.show_id = s.id
                and t.deleted_at is null
              order by t.date nulls last, t.id
              limit 1
            )
          ),
          'America/New_York'
        ) as tz
      ) z
      where s.deleted_at is null
        -- Cheap prefilter: zones span UTC-12..UTC+14, so the show-local date is
        -- within one day of the UTC date.
        and s.start_date <= ((p_at at time zone 'UTC')::date + 1)
        and s.end_date >= ((p_at at time zone 'UTC')::date - 1)
        and (p_at at time zone z.tz)::date between s.start_date and s.end_date
    ),
    account_entry_ids as (
      select e.id
      from public.entries e
      join me on me.person_id = e.handler_id
      where e.deleted_at is null
        and e.entry_status not in ('withdrawn', 'scratched')

      union

      select e.id
      from public.entries e
      join public.dogs d on d.id = e.dog_id
      join me on me.person_id = d.owner_id
      where e.deleted_at is null
        and e.entry_status not in ('withdrawn', 'scratched')
        and d.deleted_at is null

      union

      select e.id
      from public.entries e
      join public.dogs d on d.id = e.dog_id
      join me on me.person_id = d.co_owner_id
      where e.deleted_at is null
        and e.entry_status not in ('withdrawn', 'scratched')
        and d.deleted_at is null
    )
    select
      e.id as entry_id,
      s.id as show_id,
      s.name as show_name,
      e.class_id,
      coalesce(c.trial_id, e.trial_id) as trial_id,
      coalesce(
        nullif(trim(concat_ws(' ', c.element, c.level, nullif(c.section, '-'))), ''),
        c.name
      ) as class_name,
      coalesce(c.start_time::text, t.planned_start_time) as class_start_time
    from account_entry_ids eligible
    join public.entries e on e.id = eligible.id
    left join public.trials t on t.id = e.trial_id
    left join public.classes c on c.id = e.class_id
    join today_shows s on s.id = coalesce(e.show_id, t.show_id)
    left join public.dogs d on d.id = e.dog_id
    where e.deleted_at is null
      and e.entry_status not in ('withdrawn', 'scratched')
      and (e.trial_id is null or t.deleted_at is null)
      and (e.class_id is null or c.deleted_at is null)
      and (e.dog_id is null or d.deleted_at is null);
end;
$func$;

create or replace function public.get_account_today_entries()
returns table (
  entry_id uuid,
  show_id uuid,
  show_name text,
  class_id uuid,
  trial_id uuid,
  class_name text,
  class_start_time text
)
language plpgsql
stable
security definer
set search_path = ''
as $func$
begin
  return query select * from public.get_account_today_entries_at(now());
end;
$func$;

-- Grants restated (they are unchanged; CREATE OR REPLACE keeps them). The grant-decision
-- contract wants every re-created public function to carry its own anon/authenticated decision.
revoke execute on function public.get_account_today_entries_at(timestamptz) from public, anon, authenticated;
grant execute on function public.get_account_today_entries_at(timestamptz) to service_role;

revoke execute on function public.get_account_today_entries() from public, anon;
grant execute on function public.get_account_today_entries() to authenticated;

commit;
