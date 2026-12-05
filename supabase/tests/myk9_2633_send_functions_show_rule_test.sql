-- MYK9-2633 (docs/plan-one-rule-one-place.md, Rule 3, phase 3b): send-results, send-email,
-- send-targeted-message and send-lifecycle-email no longer hold their own role lists. Each
-- asks can_manage_show as the caller. This pins the answers those four functions now rely on,
-- for the people the issue names, at Club A's show A1:
--
--   allowed: the club's secretary (club-wide), the club admin per R3-a (a grant pinned to the
--            club's OTHER show counts club-wide, MYK9-1886), a site admin.
--   refused: a secretary of another club, an expired secretary grant, a secretary pinned to
--            this one show (R3-b: the edge functions follow SQL), a signed-in exhibitor.
--
-- Run with psql -X -v ON_ERROR_STOP=1 against a migrated local database; every fixture rolls back.

begin;

insert into public.roles (id, name, description, is_system)
values
  ('00000000-0000-0000-0000-000002633801', 'club_admin', 'MYK9-2633 fixture', true),
  ('00000000-0000-0000-0000-000002633802', 'secretary', 'MYK9-2633 fixture', true),
  ('00000000-0000-0000-0000-000002633803', 'site_admin', 'MYK9-2633 fixture', true)
on conflict (name) do nothing;

insert into public.clubs (id, name)
values
  ('00000000-0000-0000-0000-000002633001', 'MYK9-2633 Club A'),
  ('00000000-0000-0000-0000-000002633002', 'MYK9-2633 Club B');

insert into public.shows (id, name, organization, start_date, end_date, club_id, status)
values
  ('00000000-0000-0000-0000-000002633011', 'MYK9-2633 A1', 'AKC',
   current_date + 10, current_date + 11, '00000000-0000-0000-0000-000002633001', 'published'),
  ('00000000-0000-0000-0000-000002633012', 'MYK9-2633 A2', 'AKC',
   current_date + 20, current_date + 21, '00000000-0000-0000-0000-000002633001', 'published');

-- One person per case; auth ids end in 1xx, people ids in 0xx.
insert into public.people (id, first_name, last_name, auth_user_id)
values
  ('00000000-0000-0000-0000-000002633051', 'Club', 'Secretary', '00000000-0000-0000-0000-000002633151'),
  ('00000000-0000-0000-0000-000002633052', 'Club', 'Admin', '00000000-0000-0000-0000-000002633152'),
  ('00000000-0000-0000-0000-000002633053', 'Site', 'Admin', '00000000-0000-0000-0000-000002633153'),
  ('00000000-0000-0000-0000-000002633054', 'Other', 'Secretary', '00000000-0000-0000-0000-000002633154'),
  ('00000000-0000-0000-0000-000002633055', 'Expired', 'Secretary', '00000000-0000-0000-0000-000002633155'),
  ('00000000-0000-0000-0000-000002633056', 'Pinned', 'Secretary', '00000000-0000-0000-0000-000002633156'),
  ('00000000-0000-0000-0000-000002633057', 'Plain', 'Exhibitor', '00000000-0000-0000-0000-000002633157');

insert into public.user_roles (user_id, role_id, club_id, show_id, is_active, expires_at, auth_user_id)
select g.uid, r.id, g.club_id, g.show_id, true, g.expires_at, g.auth_id
from (values
    -- the club's secretary, club-wide
    ('00000000-0000-0000-0000-000002633051'::uuid, 'secretary', '00000000-0000-0000-0000-000002633001'::uuid,
     null::uuid, null::timestamptz, '00000000-0000-0000-0000-000002633151'::uuid),
    -- a club admin granted for the club's OTHER show (R3-a: counts club-wide)
    ('00000000-0000-0000-0000-000002633052'::uuid, 'club_admin', '00000000-0000-0000-0000-000002633001'::uuid,
     '00000000-0000-0000-0000-000002633012'::uuid, null::timestamptz, '00000000-0000-0000-0000-000002633152'::uuid),
    ('00000000-0000-0000-0000-000002633053'::uuid, 'site_admin', null::uuid,
     null::uuid, null::timestamptz, '00000000-0000-0000-0000-000002633153'::uuid),
    -- secretary of Club B
    ('00000000-0000-0000-0000-000002633054'::uuid, 'secretary', '00000000-0000-0000-0000-000002633002'::uuid,
     null::uuid, null::timestamptz, '00000000-0000-0000-0000-000002633154'::uuid),
    -- Club A secretary whose grant expired yesterday (is_active still true)
    ('00000000-0000-0000-0000-000002633055'::uuid, 'secretary', '00000000-0000-0000-0000-000002633001'::uuid,
     null::uuid, now() - interval '1 day', '00000000-0000-0000-0000-000002633155'::uuid),
    -- secretary pinned to show A1 itself (R3-b: does not count)
    ('00000000-0000-0000-0000-000002633056'::uuid, 'secretary', '00000000-0000-0000-0000-000002633001'::uuid,
     '00000000-0000-0000-0000-000002633011'::uuid, null::timestamptz, '00000000-0000-0000-0000-000002633156'::uuid)
  ) as g(uid, role_name, club_id, show_id, expires_at, auth_id)
join public.roles r on r.name = g.role_name;

create temp table results (label text, got boolean, want boolean) on commit drop;
grant all on results to public;

create temp table cases (label text, auth_id uuid, want boolean) on commit drop;
grant all on cases to public;
insert into cases values
  ('the club''s secretary', '00000000-0000-0000-0000-000002633151', true),
  ('club admin pinned to the club''s other show (R3-a)', '00000000-0000-0000-0000-000002633152', true),
  ('site admin', '00000000-0000-0000-0000-000002633153', true),
  ('secretary of another club', '00000000-0000-0000-0000-000002633154', false),
  ('expired secretary grant', '00000000-0000-0000-0000-000002633155', false),
  ('secretary pinned to this show (R3-b)', '00000000-0000-0000-0000-000002633156', false),
  ('signed-in exhibitor', '00000000-0000-0000-0000-000002633157', false);

SET LOCAL ROLE authenticated;

do $$
declare
  c record;
begin
  for c in select * from cases loop
    perform set_config('request.jwt.claim.sub', c.auth_id::text, true);
    perform set_config('request.jwt.claims',
      json_build_object('sub', c.auth_id, 'role', 'authenticated')::text, true);
    insert into results
    values (c.label, public.can_manage_show('00000000-0000-0000-0000-000002633011'), c.want);
  end loop;
end
$$;

RESET ROLE;

do $$
declare
  r record;
begin
  if (select count(*) from results) <> 7 then
    raise exception 'MYK9-2633 FAIL: expected 7 cases, got %', (select count(*) from results);
  end if;
  for r in select * from results where got is distinct from want loop
    raise exception 'MYK9-2633 FAIL %: got %, want %', r.label, r.got, r.want;
  end loop;
end
$$;

rollback;
