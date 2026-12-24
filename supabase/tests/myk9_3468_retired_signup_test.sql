-- MYK9-3468: the retired early-access signup takes no new rows.
--
--   A. neither API role can insert, signed out or signed in
--   B. the invite trigger and its function are gone, and no insert policy remains
--
-- Fixtures roll back. Runs only in CI.

begin;

create or replace function pg_temp.attempt(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate;
end;
$$;

set local role anon;
do $$
begin
  if pg_temp.attempt($q$insert into public.platform_waitlist (email, role, source)
      values ('myk9-3468-anon@example.test', 'club_official', 'test')$q$) <> '42501' then
    raise exception 'FAIL MYK9-3468: a signed-out insert was not refused';
  end if;
  raise notice 'PASS MYK9-3468 signed-out insert refused';
end;
$$;

set local role authenticated;
do $$
begin
  if pg_temp.attempt($q$insert into public.platform_waitlist (email, role, source)
      values ('myk9-3468-auth@example.test', 'club_official', 'test')$q$) <> '42501' then
    raise exception 'FAIL MYK9-3468: a signed-in insert was not refused';
  end if;
  raise notice 'PASS MYK9-3468 signed-in insert refused';
end;
$$;

reset role;

do $$
begin
  if exists (
    select 1 from pg_catalog.pg_trigger
     where tgrelid = 'public.platform_waitlist'::regclass and not tgisinternal
       and tgname = 'trg_notify_waitlist_invite'
  ) or to_regprocedure('public.notify_waitlist_invite()') is not null then
    raise exception 'FAIL MYK9-3468: the invite trigger or function is still installed';
  end if;
  if exists (
    select 1 from pg_catalog.pg_policies
     where schemaname = 'public' and tablename = 'platform_waitlist' and cmd in ('INSERT', 'ALL')
  ) then
    raise exception 'FAIL MYK9-3468: an insert policy remains';
  end if;
  raise notice 'PASS MYK9-3468 trigger, function and insert policy are gone';
end;
$$;

rollback;
