-- MYK9-2608: public.list_waitlist_entries_missing_expiry_notice names the expired waitlist
-- offers whose exhibitor notice was never queued, with no lookback.
--
-- Sections:
--   A. an expired entry with no event is listed
--   B. an 'expired' event for the current offered_at hides it
--   C. an old-cycle event alone still lists it
--   D. a mail-in entry is not listed
--   E. an offer that expired 30 days ago is still listed
--   F. a non-expired entry and a non-'expired' event type do not hide or add rows
--   G. anon and authenticated cannot execute it; service_role can
-- Fixtures roll back. Fixture order follows myk9_660_667_manager_reads_catalog_writes_test.sql:
-- the person is seeded BEFORE the auth user, so the signup trigger creates the exhibitor profile.

begin;

insert into public.clubs (id, name) values
  ('00000000-0000-0000-0000-000026080001', 'MYK9-2608 Club');
insert into public.shows (id, name, organization, start_date, end_date, club_id, status) values
  ('00000000-0000-0000-0000-000026080002', 'MYK9-2608 Show', 'AKC', current_date, current_date,
   '00000000-0000-0000-0000-000026080001', 'published');
insert into public.trials (id, show_id, name, date, registry_id) values
  ('00000000-0000-0000-0000-000026080003', '00000000-0000-0000-0000-000026080002',
   'MYK9-2608 Trial', current_date, 'AKC');
insert into public.classes (id, trial_id, name, status) values
  ('00000000-0000-0000-0000-000026080004', '00000000-0000-0000-0000-000026080003',
   'Container Novice', 'upcoming');

insert into public.people (id, first_name, last_name, email) values
  ('00000000-0000-0000-0000-000026080011', 'MYK9-2608', 'Exhibitor', 'myk9-2608-exhibitor@example.test');
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous
) values
  ('00000000-0000-0000-0000-000026080101', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'myk9-2608-exhibitor@example.test', '', now(), now(), now(),
   '{}', '{}', false, false, false);

insert into public.dogs (id, name, call_name, breed, owner_id) values
  ('00000000-0000-0000-0000-000026080051', 'MYK9-2608 Dog', 'Dog', 'Beagle',
   '00000000-0000-0000-0000-000026080011');
insert into public.dog_registrations (dog_id, organization, registration_number, is_primary) values
  ('00000000-0000-0000-0000-000026080051', 'AKC (American Kennel Club)', 'SR260851', true);

-- One expired entry per case, each at its own waitlist position (one dog can wait only once per
-- class while active, but these are all terminal, so the active-dog index does not apply).
insert into public.waitlist_entries (
  id, class_id, exhibitor_id, dog_id, position, status, joined_via, offered_at, offer_expires_at
)
select v.id, '00000000-0000-0000-0000-000026080004', ep.id,
       '00000000-0000-0000-0000-000026080051', v.pos, v.status, v.joined_via,
       now() - interval '2 days', v.expires_at
from (values
  ('00000000-0000-0000-0000-000026080201'::uuid, 1, 'expired',  'online',  now() - interval '1 day'),
  ('00000000-0000-0000-0000-000026080202'::uuid, 2, 'expired',  'online',  now() - interval '1 day'),
  ('00000000-0000-0000-0000-000026080203'::uuid, 3, 'expired',  'online',  now() - interval '1 day'),
  ('00000000-0000-0000-0000-000026080204'::uuid, 4, 'expired',  'mail_in', now() - interval '1 day'),
  ('00000000-0000-0000-0000-000026080205'::uuid, 5, 'expired',  'online',  now() - interval '30 days'),
  ('00000000-0000-0000-0000-000026080206'::uuid, 6, 'offered',  'online',  now() + interval '1 day'),
  ('00000000-0000-0000-0000-000026080207'::uuid, 7, 'expired',  'online',  now() - interval '1 day')
) as v(id, pos, status, joined_via, expires_at)
cross join public.exhibitor_profiles ep
where ep.auth_user_id = '00000000-0000-0000-0000-000026080101';

-- 202: notified for its current cycle. 203: only an OLD cycle's notice. 207: a different event type.
insert into public.waitlist_notification_events (waitlist_entry_id, offer_cycle_at, event_type)
select '00000000-0000-0000-0000-000026080202', offered_at, 'expired'
  from public.waitlist_entries where id = '00000000-0000-0000-0000-000026080202';
insert into public.waitlist_notification_events (waitlist_entry_id, offer_cycle_at, event_type)
select '00000000-0000-0000-0000-000026080203', offered_at - interval '5 days', 'expired'
  from public.waitlist_entries where id = '00000000-0000-0000-0000-000026080203';
insert into public.waitlist_notification_events (waitlist_entry_id, offer_cycle_at, event_type)
select '00000000-0000-0000-0000-000026080207', offered_at, 'offered'
  from public.waitlist_entries where id = '00000000-0000-0000-0000-000026080207';

do $$
declare
  v_listed uuid[];
begin
  select coalesce(array_agg(f order by f), '{}') into v_listed
    from public.list_waitlist_entries_missing_expiry_notice(1000) f
   where f::text like '00000000-0000-0000-0000-0000260802%';

  if not (v_listed @> array['00000000-0000-0000-0000-000026080201'::uuid]) then
    raise exception 'FAIL A an expired entry with no event was not listed';
  end if;
  raise notice 'PASS A an expired entry with no event is listed';

  if v_listed @> array['00000000-0000-0000-0000-000026080202'::uuid] then
    raise exception 'FAIL B an entry notified for its current cycle was listed';
  end if;
  raise notice 'PASS B an expired event for the current offered_at hides the entry';

  if not (v_listed @> array['00000000-0000-0000-0000-000026080203'::uuid]) then
    raise exception 'FAIL C an old-cycle event hid the entry';
  end if;
  raise notice 'PASS C an old-cycle event alone still lists the entry';

  if v_listed @> array['00000000-0000-0000-0000-000026080204'::uuid] then
    raise exception 'FAIL D a mail-in entry was listed';
  end if;
  raise notice 'PASS D a mail-in entry is not listed';

  if not (v_listed @> array['00000000-0000-0000-0000-000026080205'::uuid]) then
    raise exception 'FAIL E an offer that expired 30 days ago was not listed';
  end if;
  raise notice 'PASS E an offer that expired 30 days ago is still listed';

  if v_listed @> array['00000000-0000-0000-0000-000026080206'::uuid] then
    raise exception 'FAIL F an offered (not expired) entry was listed';
  end if;
  if not (v_listed @> array['00000000-0000-0000-0000-000026080207'::uuid]) then
    raise exception 'FAIL F an offered-type event hid the expired notice';
  end if;
  raise notice 'PASS F a non-expired entry is not listed and another event type does not hide one';

  if array_length(v_listed, 1) <> 4 then
    raise exception 'FAIL listed % fixture rows, expected 4 (201, 203, 205, 207)', array_length(v_listed, 1);
  end if;
end $$;

do $$
declare
  fn constant regprocedure := 'public.list_waitlist_entries_missing_expiry_notice(integer)'::regprocedure;
begin
  if has_function_privilege('anon', fn, 'EXECUTE') then
    raise exception 'FAIL G anon can execute the function';
  end if;
  if has_function_privilege('authenticated', fn, 'EXECUTE') then
    raise exception 'FAIL G authenticated can execute the function';
  end if;
  if has_function_privilege('public', fn, 'EXECUTE') then
    raise exception 'FAIL G PUBLIC can execute the function';
  end if;
  if not has_function_privilege('service_role', fn, 'EXECUTE') then
    raise exception 'FAIL G service_role cannot execute the function';
  end if;
  raise notice 'PASS G only service_role can execute the function';
end $$;

rollback;
