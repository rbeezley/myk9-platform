-- MYK9-3336: the faster forms answer exactly what they replaced.
--
-- 20261221223100_myk9_3336_per_row_sql_overhead.sql:
--   * get_shows_class_hide_counts is set-based, with get_show_class_hide_counts' gate copied
--     = the per-show function, which is unchanged, so it is the oracle for every caller.
--   * entry_queue_places_for_classes reads the armband key inline
--     = the order private.run_order_armband_key() gives.
--   * view_authenticated_entry_results.is_own_entry reads the joined dog
--     = handler is me, or an EXISTS over the dogs I own (NULL stays NULL, false stays false).
-- awaiting_registration_number is held by myk9_3260_entry_results_inline_parity_test.sql.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated local database; everything rolls back.

begin;

insert into public.clubs (id, name)
values ('00000000-0000-0000-0000-000033360001', 'MYK9-3336 Club A'),
       ('00000000-0000-0000-0000-000033360002', 'MYK9-3336 Club B');
-- MYK9-3918: these clubs are approved, so their staff may enter any dog.
UPDATE public.clubs SET authorized_at = now() WHERE authorized_at IS NULL;

insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
values
  ('00000000-0000-0000-0000-000033360010', 'MYK9-3336 A1', 'AKC', current_date, current_date,
    '00000000-0000-0000-0000-000033360001', 'published'),
  ('00000000-0000-0000-0000-000033360020', 'MYK9-3336 B1', 'AKC', current_date, current_date,
    '00000000-0000-0000-0000-000033360002', 'published');

insert into public.trials (id, show_id, name, date, registry_id)
select ('00000000-0000-0000-0000-0000333601' || right(s.id::text, 2))::uuid, s.id,
       'MYK9-3336 trial', current_date, 'AKC'
  from public.shows s where s.name like 'MYK9-3336 %';

-- Two classes per trial, and one deleted class in A1.
insert into public.classes (id, trial_id, name, level, element, status, num_hides)
select ('00000000-0000-0000-' || lpad(n.n::text, 4, '0') || '-' || right(t.id::text, 12))::uuid,
       t.id, 'MYK9-3336 class ' || n.n, 'Novice',
       case n.n when 1 then 'Containers' else 'Interior' end, 'upcoming', n.n
  from public.trials t cross join generate_series(1, 2) as n(n)
 where t.name = 'MYK9-3336 trial';
insert into public.classes (id, trial_id, name, level, element, status, num_hides, deleted_at)
values ('00000000-0000-0000-0009-000033360110', '00000000-0000-0000-0000-000033360110',
  'MYK9-3336 deleted class', 'Master', 'Buried', 'upcoming', 4, now());

-- people first, so the sign-up trigger links each account to our fixed id by email
insert into public.people (id, first_name, last_name, email)
select ('00000000-0000-0000-0000-0000333600' || replace(n, 'a', 'b'))::uuid, 'MYK9-3336', n,
       'myk9-3336-' || n || '@example.test'
  from unnest(array['a1','a2','a3','a4','a5','a6','a7']) as n;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data, is_super_admin, is_sso_user,
  is_anonymous)
select ('00000000-0000-0000-0000-0000333600' || n)::uuid, '00000000-0000-0000-0000-000000000000',
       'authenticated', 'authenticated', 'myk9-3336-' || n || '@example.test', '', now(), now(),
       now(), '{}', '{}', false, false, false
  from unnest(array['a1','a2','a3','a4','a5','a6','a7']) as n;

do $$
begin
  if (select count(*) from public.people p where p.first_name = 'MYK9-3336'
        and p.auth_user_id::text = replace(p.id::text, '0000333600b', '0000333600a')) <> 7 then
    raise exception 'FAIL fixture accounts did not link to the fixture people';
  end if;
end;
$$;

-- a1 site admin, a2 secretary of club A, a3 club admin of club B, a4 steward of show A1,
-- a5 club-wide steward of club B, a6 judge of one A1 class, a7 exhibitor.
insert into public.user_roles (user_id, role_id, club_id, show_id, is_active, auth_user_id)
select ('00000000-0000-0000-0000-0000333600' || v.who)::uuid, r.id, v.club, v.show, true,
       ('00000000-0000-0000-0000-0000333600' || replace(v.who, 'b', 'a'))::uuid
  from (values
    ('b1', 'site_admin', null::uuid, null::uuid),
    ('b2', 'secretary', '00000000-0000-0000-0000-000033360001'::uuid, null),
    ('b3', 'club_admin', '00000000-0000-0000-0000-000033360002'::uuid, null),
    ('b4', 'steward', null, '00000000-0000-0000-0000-000033360010'::uuid),
    ('b5', 'steward', '00000000-0000-0000-0000-000033360002'::uuid, null)
  ) as v(who, role_name, club, show)
  join public.roles r on r.name = v.role_name;

insert into public.judge_assignments (person_id, show_id, trial_id, class_id, status, confirmed_at)
values ('00000000-0000-0000-0000-0000333600b6', '00000000-0000-0000-0000-000033360010',
  '00000000-0000-0000-0000-000033360110', '00000000-0000-0000-0001-000033360110',
  'confirmed', now());

delete from public.show_passcodes where show_id = '00000000-0000-0000-0000-000033360020';
insert into public.show_passcodes (show_id, role, passcode_hash, created_at)
values ('00000000-0000-0000-0000-000033360020', 'steward', 'myk9-3336', '2026-01-01T00:00:00Z');

create temp table fx_callers (label text, pg_role text, claims jsonb);
insert into fx_callers
select who, 'authenticated',
       jsonb_build_object('sub', '00000000-0000-0000-0000-0000333600' || who, 'role', 'authenticated')
  from unnest(array['a1','a2','a3','a4','a5','a6','a7']) as who;
insert into fx_callers values
  ('anon', 'anon', '{"role":"anon"}'),
  ('passcode', 'authenticated', '{"sub":"00000000-0000-0000-0000-0000333600c1","role":"authenticated","app_metadata":{"kind":"ringside_passcode","show_id":"00000000-0000-0000-0000-000033360020","ringside_role":"steward","passcode_generation":"2026-01-01T00:00:00Z"}}'),
  ('passcode_stale', 'authenticated', '{"sub":"00000000-0000-0000-0000-0000333600c1","role":"authenticated","app_metadata":{"kind":"ringside_passcode","show_id":"00000000-0000-0000-0000-000033360020","ringside_role":"steward","passcode_generation":"2025-01-01T00:00:00Z"}}');

create temp table fx_counts (label text, batched text, per_show text, rows bigint);
grant select on fx_callers to anon, authenticated;
grant insert on fx_counts to anon, authenticated;

do $$
declare
  c record;
  -- duplicates, a NULL and an unknown id, as a careless caller would send them
  ids uuid[] := array[
    '00000000-0000-0000-0000-000033360010', '00000000-0000-0000-0000-000033360020',
    '00000000-0000-0000-0000-000033360010',
    '00000000-0000-0000-0000-00003336ffff', null]::uuid[];
begin
  for c in select * from fx_callers loop
    perform set_config('request.jwt.claims', c.claims::text, true);
    perform set_config('request.jwt.claim.sub', coalesce(c.claims ->> 'sub', ''), true);
    perform set_config('role', c.pg_role, true);
    insert into fx_counts
    select c.label,
      (select coalesce(string_agg(concat_ws(':', h.show_id, h.class_id, h.num_hides), ','
                order by h.show_id, h.class_id), '')
         from public.get_shows_class_hide_counts(ids) h),
      (select coalesce(string_agg(concat_ws(':', u.id, h.class_id, h.num_hides), ','
                order by u.id, h.class_id), '')
         from (select distinct x.id from unnest(ids) as x(id) where x.id is not null) u
         cross join lateral public.get_show_class_hide_counts(u.id) h),
      (select count(*) from public.get_shows_class_hide_counts(ids));
    reset role;
  end loop;
end;
$$;

do $$
declare
  bad text;
  seen text;
begin
  select string_agg(format(E'%s\n  batched  %s\n  per show %s', label, batched, per_show), E'\n')
    into bad from fx_counts where batched is distinct from per_show;
  if bad is not null then
    raise exception E'FAIL batched hide counts differ from get_show_class_hide_counts:\n%', bad;
  end if;
  -- the fixture exercises every gate arm: a comparison of empty sets would prove nothing
  select string_agg(label || '=' || rows, ' ' order by label) into seen from fx_counts;
  if seen <> 'a1=4 a2=2 a3=2 a4=2 a5=2 a6=1 a7=0 anon=0 passcode=2 passcode_stale=0' then
    raise exception 'FAIL unexpected hide-count rows per caller: %', seen;
  end if;
  raise notice 'PASS batched hide counts equal the per-show function for every caller (%)', seen;
end;
$$;

do $$
begin
  if has_function_privilege('anon', 'public.entry_queue_places_for_classes(uuid[])', 'EXECUTE')
     or has_function_privilege('authenticated',
          'public.entry_queue_places_for_classes(uuid[])', 'EXECUTE') then
    raise exception 'FAIL entry_queue_places_for_classes is callable through the API';
  end if;
  if not has_function_privilege('anon', 'public.get_shows_class_hide_counts(uuid[])', 'EXECUTE') then
    raise exception 'FAIL anon (passcode sessions) lost the batched hide counts';
  end if;
  raise notice 'PASS grants';
end;
$$;

-- Queue places and is_own_entry: owner, co-handler, somebody else, no handler, no dog.
insert into public.dogs (id, name, call_name, breed, owner_id)
select ('00000000-0000-0000-0000-0000333600d' || n)::uuid, 'MYK9-3336 dog ' || n, 'd' || n,
       'Beagle',
       case when n <= 3 then '00000000-0000-0000-0000-0000333600b7'::uuid
            when n <= 6 then '00000000-0000-0000-0000-0000333600b6'::uuid end
  from generate_series(1, 8) as n;
insert into public.dog_registrations (dog_id, organization, registration_number, is_primary)
select d.id, 'AKC', 'N' || right(d.id::text, 1), true
  from public.dogs d where d.name like 'MYK9-3336 dog %';

alter table public.entries disable trigger trg_entries_require_dog_registration;
insert into public.entries (dog_id, class_id, show_id, trial_id, handler_id, entry_status,
  payment_status, entry_fee, armband, run_order, check_in_status)
select case when v.dog is null then null
            else ('00000000-0000-0000-0000-0000333600d' || v.dog)::uuid end,
       '00000000-0000-0000-0001-000033360110', '00000000-0000-0000-0000-000033360010',
       '00000000-0000-0000-0000-000033360110', v.handler, 'confirmed', 'pending', 25,
       v.armband, v.run_order, 'checked-in'
  from (values
    -- every dog shares run order 1, so the armband key alone orders them
    (1, null::uuid, '12A', 1),
    (2, '00000000-0000-0000-0000-0000333600b7'::uuid, ' 2', 1),
    (3, '00000000-0000-0000-0000-0000333600b6'::uuid, 'X3', 1),
    (4, '00000000-0000-0000-0000-0000333600b7'::uuid, '100', 1),
    (5, null, null, 1),
    (6, '00000000-0000-0000-0000-0000333600b6'::uuid, '', 1),
    (7, null, '0000000001', 1),
    (8, '00000000-0000-0000-0000-0000333600b6'::uuid, '7', 1),
    (null, '00000000-0000-0000-0000-0000333600b7'::uuid, '9', 1)
  ) as v(dog, handler, armband, run_order);
alter table public.entries enable trigger trg_entries_require_dog_registration;

do $$
declare
  bad text;
  n integer;
begin
  with expected as (
    select e.id,
           row_number() over (order by
             coalesce(nullif(e.run_order, 0), private.run_order_armband_key(e.armband)) nulls last,
             private.run_order_armband_key(e.armband) nulls last,
             coalesce(btrim(e.armband), '') collate "und-x-icu", e.id)::integer as place
      from public.entries e
     where e.class_id = '00000000-0000-0000-0001-000033360110'
  ),
  got as (
    select * from public.entry_queue_places_for_classes(
      array['00000000-0000-0000-0001-000033360110']::uuid[])
  )
  select string_agg(format('%s: expected %s, got %s', x.id, x.place, g.place), E'\n'),
         (select count(*) from got)
    into bad, n
    from expected x left join got g on g.entry_id = x.id
   where x.place is distinct from g.place;
  if bad is not null then
    raise exception E'FAIL queue places differ from the armband-key order:\n%', bad;
  end if;
  select count(*) into n from public.entry_queue_places_for_classes(
    array['00000000-0000-0000-0001-000033360110']::uuid[]);
  if n <> 9 then
    raise exception 'FAIL expected 9 places, got %', n;
  end if;
  raise notice 'PASS queue places follow private.run_order_armband_key';
end;
$$;

create temp table fx_own (person_id uuid, id uuid, is_own boolean);
grant insert on fx_own to authenticated;
do $$
declare
  c record;
begin
  -- the secretary sees every entry of the show and owns none; the exhibitor owns dogs 1-3 and
  -- handles some others
  for c in select * from (values
    ('00000000-0000-0000-0000-0000333600a2', '00000000-0000-0000-0000-0000333600b2'::uuid),
    ('00000000-0000-0000-0000-0000333600a7', '00000000-0000-0000-0000-0000333600b7'::uuid)
  ) as v(sub, person_id) loop
    perform set_config('request.jwt.claims',
      jsonb_build_object('sub', c.sub, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', c.sub, true);
    perform set_config('role', 'authenticated', true);
    insert into fx_own
    select c.person_id, v.id, v.is_own_entry from public.view_authenticated_entry_results v
     where v.show_id = '00000000-0000-0000-0000-000033360010';
    reset role;
  end loop;
end;
$$;

do $$
declare
  bad text;
  seen text;
begin
  -- the expression the view had before, row by row, for each caller
  with callers(person_id) as (
    values ('00000000-0000-0000-0000-0000333600b2'::uuid),
           ('00000000-0000-0000-0000-0000333600b7'::uuid)
  ),
  expected as (
    select k.person_id, e.id,
           (k.person_id = e.handler_id
            or exists (select 1 from public.dogs o
                        where o.id = e.dog_id and o.owner_id = k.person_id)) as is_own
      from callers k
      cross join public.entries e
     where e.show_id = '00000000-0000-0000-0000-000033360010'
  )
  select string_agg(format('caller %s entry %s: expected %s, view %s (%s)', x.person_id, x.id,
           coalesce(x.is_own::text, 'null'), coalesce(f.is_own::text, 'null'),
           case when f.id is null then 'row missing' else 'row returned' end), E'\n')
    into bad
    from expected x
    left join fx_own f on f.person_id = x.person_id and f.id = x.id
   where f.id is null or f.is_own is distinct from x.is_own;
  if bad is not null then
    raise exception E'FAIL is_own_entry differs from the old expression:\n%', bad;
  end if;
  -- all three answers must appear, or the comparison proves little
  select string_agg(format('%s=%s', coalesce(is_own::text, 'null'), n), ' ' order by is_own)
    into seen
    from (select is_own, count(*) as n from fx_own group by is_own) t;
  if seen is distinct from 'false=8 true=5 null=5' then
    raise exception 'FAIL unexpected is_own_entry spread: %', seen;
  end if;
  raise notice 'PASS is_own_entry per caller and entry matches the old expression (%)', seen;
end;
$$;

rollback;
