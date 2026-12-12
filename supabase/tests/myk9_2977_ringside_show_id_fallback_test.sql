-- MYK9-2977: an entered exhibitor's ringside show resolves from any route (no
-- "function min(uuid) does not exist"), and stays null when the account is entered
-- in two shows running today.
--
--   A. one running show, route '/' -> that show (fallback path)
--   B. a non-matching at-show route still falls back to the single show
--   C. entered in a second running show too -> ambiguous, null
--   D. upsert_ringside_session for the exhibitor from '/' returns the show as 'exhibitor'
--
-- Fixtures roll back.

begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
) values (
  '00000000-0000-0000-0000-000002977101', '00000000-0000-0000-0000-000000000000', 'authenticated',
  'authenticated', 'myk9-2977@example.test', '', now(), now(), now(), '{}', '{}',
  false, false, false
);
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
values ('00000000-0000-0000-0000-000002977101', 'https://push.example/myk9-2977', 'k', 'a');
-- handle_new_user() creates the people row for the non-anonymous auth user above.
insert into public.clubs (id, name) values ('00000000-0000-0000-0000-000002977020', 'MYK9-2977 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status) values
  ('00000000-0000-0000-0000-000002977021', 'MYK9-2977 Show A', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000002977020', 'published'),
  ('00000000-0000-0000-0000-000002977031', 'MYK9-2977 Show B', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000002977020', 'published');
insert into public.trials (id, show_id, name, date, registry_id, trial_type) values
  ('00000000-0000-0000-0000-000002977022', '00000000-0000-0000-0000-000002977021',
   'MYK9-2977 Trial A', current_date, 'AKC', 'Scent Work'),
  ('00000000-0000-0000-0000-000002977032', '00000000-0000-0000-0000-000002977031',
   'MYK9-2977 Trial B', current_date, 'AKC', 'Scent Work');
insert into public.classes (id, trial_id, name, status, element, level, section) values
  ('00000000-0000-0000-0000-000002977023', '00000000-0000-0000-0000-000002977022',
   'Container Novice A', 'upcoming', 'Container', 'Novice', 'A'),
  ('00000000-0000-0000-0000-000002977033', '00000000-0000-0000-0000-000002977032',
   'Container Novice A', 'upcoming', 'Container', 'Novice', 'A');
insert into public.dogs (id, name, call_name, breed, owner_id)
select '00000000-0000-0000-0000-000002977041', 'MYK9-2977 Dog', 'Dog', 'Beagle', p.id
  from public.people p
 where p.auth_user_id = '00000000-0000-0000-0000-000002977101';
do $$
begin
  if not exists (select 1 from public.dogs where id = '00000000-0000-0000-0000-000002977041') then
    raise exception 'FAIL setup: signup trigger did not create the exhibitor person';
  end if;
end $$;

alter table public.entries disable trigger trg_entries_require_dog_registration;
insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, armband, run_order, check_in_status) values
  ('00000000-0000-0000-0000-000002977051', '00000000-0000-0000-0000-000002977041',
   '00000000-0000-0000-0000-000002977023', '00000000-0000-0000-0000-000002977021',
   '00000000-0000-0000-0000-000002977022', 'confirmed', '1', 1, 'no-status');
alter table public.entries enable trigger trg_entries_require_dog_registration;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002977101', true),
       set_config('request.jwt.claims',
         jsonb_build_object('sub', '00000000-0000-0000-0000-000002977101', 'role', 'authenticated')::text, true);

do $$
declare v uuid;
begin
  v := public._account_ringside_show_id('/');
  if v is distinct from '00000000-0000-0000-0000-000002977021'::uuid then
    raise exception 'FAIL A fallback show for route /: %', v;
  end if;
  raise notice 'PASS A single running show resolves from route /';

  v := public._account_ringside_show_id('/at-show/00000000-0000-0000-0000-000002977031');
  if v is distinct from '00000000-0000-0000-0000-000002977021'::uuid then
    raise exception 'FAIL B non-matching at-show route: %', v;
  end if;
  raise notice 'PASS B at-show route for a show the account is not in falls back';
end $$;

-- D. the session registers (needs the push subscription row's endpoint only)
do $$
declare r record; n int := 0;
begin
  for r in select * from public.upsert_ringside_session(null, 'https://push.example/myk9-2977', '{}', '/') loop
    n := n + 1;
    if r.show_id is distinct from '00000000-0000-0000-0000-000002977021'::uuid then
      raise exception 'FAIL D wrong show %', r.show_id;
    end if;
  end loop;
  if n <> 1 then raise exception 'FAIL D expected 1 row, got %', n; end if;
  raise notice 'PASS D upsert_ringside_session from route / registers the exhibitor';
end $$;

-- C. second running show -> ambiguous
reset role;
alter table public.entries disable trigger trg_entries_require_dog_registration;
insert into public.entries (id, dog_id, class_id, show_id, trial_id, entry_status, armband, run_order, check_in_status) values
  ('00000000-0000-0000-0000-000002977052', '00000000-0000-0000-0000-000002977041',
   '00000000-0000-0000-0000-000002977033', '00000000-0000-0000-0000-000002977031',
   '00000000-0000-0000-0000-000002977032', 'confirmed', '2', 1, 'no-status');
alter table public.entries enable trigger trg_entries_require_dog_registration;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000002977101', true),
       set_config('request.jwt.claims',
         jsonb_build_object('sub', '00000000-0000-0000-0000-000002977101', 'role', 'authenticated')::text, true);
do $$
begin
  if public._account_ringside_show_id('/') is not null then
    raise exception 'FAIL C two running shows should be ambiguous';
  end if;
  raise notice 'PASS C two running shows resolve to null';
end $$;

rollback;
