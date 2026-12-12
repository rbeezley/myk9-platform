-- MYK9-2977: upsert_ringside_session fails with "function min(uuid) does not exist".
--
-- _account_ringside_show_id (20260530210555_phase_3_ringside_sessions.sql) falls back to
-- `select min(candidate.show_id), ...` when the route does not name an at-show page the
-- account is entered in. PostgreSQL 17 has no min(uuid) aggregate, so every entered
-- exhibitor registering for ringside push from any other page got an error instead of a
-- session. Verified on prod (PG 17.6): no min(uuid) in pg_aggregate.
--
-- Same body, except the aggregate is uuid-safe. CREATE OR REPLACE keeps the existing
-- grants (revoked from public in the original migration; internal, called by definer
-- functions only).

begin;

create or replace function public._account_ringside_show_id(p_route text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_route_show_id uuid;
  v_person_id uuid;
  v_show_id uuid;
  v_show_count int;
begin
  if auth.uid() is null then
    return null;
  end if;

  select p.id
    into v_person_id
    from public.people p
   where p.auth_user_id = auth.uid()
   limit 1;

  if v_person_id is null then
    return null;
  end if;

  v_route_show_id := public._extract_at_show_route_show_id(p_route);

  if v_route_show_id is not null then
    select e.show_id
      into v_show_id
      from public.entries e
      left join public.dogs d on d.id = e.dog_id
      join public.shows s on s.id = e.show_id
     where e.show_id = v_route_show_id
       and s.start_date <= current_date
       and s.end_date >= current_date
       and (
         e.handler_id = v_person_id
         or d.owner_id = v_person_id
         or d.co_owner_id = v_person_id
       )
     limit 1;

    if v_show_id is not null then
      return v_show_id;
    end if;
  end if;

  select (array_agg(candidate.show_id order by candidate.show_id))[1],
         count(distinct candidate.show_id)
    into v_show_id, v_show_count
    from (
      select e.show_id
        from public.entries e
        left join public.dogs d on d.id = e.dog_id
        join public.shows s on s.id = e.show_id
       where s.start_date <= current_date
         and s.end_date >= current_date
         and (
           e.handler_id = v_person_id
           or d.owner_id = v_person_id
           or d.co_owner_id = v_person_id
         )
    ) candidate;

  if v_show_count = 1 then
    return v_show_id;
  end if;

  return null;
end
$$;

-- Explicit grant decisions (the migration grant contract wants them restated whenever a
-- function is redefined). They match prod today: anon none, authenticated and service_role
-- keep EXECUTE. The function only ever reads the caller's own entries (auth.uid()), so this
-- change neither widens nor narrows access.
revoke all on function public._account_ringside_show_id(text) from public, anon;
grant execute on function public._account_ringside_show_id(text) to authenticated, service_role;

commit;
