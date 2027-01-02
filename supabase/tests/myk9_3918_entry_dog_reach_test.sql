-- MYK9-3918: show staff may enter only dogs they can already reach.
--
-- Reach: staff of an approved club (the dog directory), a site admin, the dog's owner or
-- co-owner, a person the caller may write for (someone she typed in), the person who added
-- the dog, or staff of the show it was added from. A dog already entered, wait-listed or in a
-- draw for the same show counts too, so promotions, draws and class moves keep working.
--
-- Callers:
--   founder   club_admin + secretary of an UNAPPROVED club, on her own draft show.
--   approved  secretary of an approved club: the positive control.

BEGIN;

INSERT INTO public.roles (name, description, is_system) VALUES
  ('secretary', 'MYK9-3918 fixture', true),
  ('club_admin', 'MYK9-3918 fixture', true)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.clubs (id, name, authorized_at) VALUES
  ('00000000-0000-0000-0000-000003918c01', 'MYK9-3918 New Club', NULL),
  ('00000000-0000-0000-0000-000003918c02', 'MYK9-3918 Approved Club', now());

INSERT INTO public.shows (id, name, organization, start_date, end_date, club_id, status) VALUES
  ('00000000-0000-0000-0000-000003918d01', 'MYK9-3918 Draft', 'AKC', current_date + 10, current_date + 10,
   '00000000-0000-0000-0000-000003918c01', 'draft'),
  ('00000000-0000-0000-0000-000003918d02', 'MYK9-3918 Approved Show', 'AKC', current_date + 10, current_date + 10,
   '00000000-0000-0000-0000-000003918c02', 'draft'),
  ('00000000-0000-0000-0000-000003918d03', 'MYK9-3918 Second Draft', 'AKC', current_date + 20, current_date + 20,
   '00000000-0000-0000-0000-000003918c01', 'draft');

INSERT INTO public.trials (id, show_id, name, date, registry_id, trial_type) VALUES
  ('00000000-0000-0000-0000-000003918f01', '00000000-0000-0000-0000-000003918d01',
   'MYK9-3918 Trial', current_date + 10, 'AKC', 'Scent Work'),
  ('00000000-0000-0000-0000-000003918f02', '00000000-0000-0000-0000-000003918d02',
   'MYK9-3918 Approved Trial', current_date + 10, 'AKC', 'Scent Work'),
  ('00000000-0000-0000-0000-000003918f03', '00000000-0000-0000-0000-000003918d03',
   'MYK9-3918 Second Trial', current_date + 20, 'AKC', 'Scent Work');

INSERT INTO public.classes (id, trial_id, name, element, level) VALUES
  ('00000000-0000-0000-0000-000003918101', '00000000-0000-0000-0000-000003918f01',
   'Container Novice', 'Container', 'Novice'),
  ('00000000-0000-0000-0000-000003918102', '00000000-0000-0000-0000-000003918f01',
   'Interior Novice', 'Interior', 'Novice'),
  ('00000000-0000-0000-0000-000003918103', '00000000-0000-0000-0000-000003918f02',
   'Container Novice', 'Container', 'Novice'),
  ('00000000-0000-0000-0000-000003918104', '00000000-0000-0000-0000-000003918f03',
   'Container Novice', 'Container', 'Novice');

INSERT INTO public.people (id, first_name, last_name, email) VALUES
  ('00000000-0000-0000-0000-000003918b01', 'MYK9-3918', 'Founder',  'myk9-3918-founder@example.test'),
  ('00000000-0000-0000-0000-000003918b02', 'MYK9-3918', 'Approved', 'myk9-3918-approved@example.test'),
  ('00000000-0000-0000-0000-000003918b03', 'MYK9-3918', 'Other',    'myk9-3918-other@example.test'),
  ('00000000-0000-0000-0000-000003918b04', 'MYK9-3918', 'Stranger', 'myk9-3918-stranger@example.test');
INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
  is_super_admin, is_sso_user, is_anonymous, last_sign_in_at
)
SELECT v.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       v.email, '', now(), now(), now(), '{}', '{}', false, false, false, now()
FROM (VALUES
  ('00000000-0000-0000-0000-000003918a01', 'myk9-3918-founder@example.test'),
  ('00000000-0000-0000-0000-000003918a02', 'myk9-3918-approved@example.test'),
  ('00000000-0000-0000-0000-000003918a03', 'myk9-3918-other@example.test'),
  ('00000000-0000-0000-0000-000003918a04', 'myk9-3918-stranger@example.test')
) AS v(id, email);

UPDATE public.people p SET auth_user_id = f.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000003918b01'::uuid, '00000000-0000-0000-0000-000003918a01'::uuid),
  ('00000000-0000-0000-0000-000003918b02'::uuid, '00000000-0000-0000-0000-000003918a02'::uuid),
  ('00000000-0000-0000-0000-000003918b03'::uuid, '00000000-0000-0000-0000-000003918a03'::uuid),
  ('00000000-0000-0000-0000-000003918b04'::uuid, '00000000-0000-0000-0000-000003918a04'::uuid)
) AS f(person_id, auth_id)
WHERE p.id = f.person_id;

-- A person the founder typed in (no account yet).
INSERT INTO public.people (id, first_name, last_name, email, created_by) VALUES
  ('00000000-0000-0000-0000-000003918b11', 'MYK9-3918', 'MailIn', 'myk9-3918-mailin@example.test',
   '00000000-0000-0000-0000-000003918a01');

INSERT INTO public.user_roles (user_id, role_id, club_id, is_active, auth_user_id)
SELECT g.person_id, r.id, g.club_id, true, g.auth_id
FROM (VALUES
  ('00000000-0000-0000-0000-000003918b01'::uuid, '00000000-0000-0000-0000-000003918c01'::uuid,
   '00000000-0000-0000-0000-000003918a01'::uuid),
  ('00000000-0000-0000-0000-000003918b02'::uuid, '00000000-0000-0000-0000-000003918c02'::uuid,
   '00000000-0000-0000-0000-000003918a02'::uuid)
) AS g(person_id, club_id, auth_id)
CROSS JOIN public.roles r
WHERE r.name IN ('club_admin', 'secretary');

-- e01 belongs to another account holder; e02 has no owner and was added by someone else;
-- e03 belongs to the person the founder typed in; e04 has no owner and the founder added it.
INSERT INTO public.dogs (id, call_name, breed, owner_id, created_by) VALUES
  ('00000000-0000-0000-0000-000003918e01', 'MYK9-3918 Theirs', 'Beagle',
   '00000000-0000-0000-0000-000003918b03', NULL),
  ('00000000-0000-0000-0000-000003918e02', 'MYK9-3918 Unowned', 'Beagle', NULL,
   '00000000-0000-0000-0000-000003918a02'),
  ('00000000-0000-0000-0000-000003918e03', 'MYK9-3918 MailIn', 'Beagle',
   '00000000-0000-0000-0000-000003918b11', NULL),
  ('00000000-0000-0000-0000-000003918e04', 'MYK9-3918 Added', 'Beagle', NULL,
   '00000000-0000-0000-0000-000003918a01'),
  ('00000000-0000-0000-0000-000003918e05', 'MYK9-3918 Entered', 'Beagle',
   '00000000-0000-0000-0000-000003918b03', NULL),
  ('00000000-0000-0000-0000-000003918e06', 'MYK9-3918 Waiting', 'Beagle',
   '00000000-0000-0000-0000-000003918b03', NULL),
  ('00000000-0000-0000-0000-000003918e07', 'MYK9-3918 Drawn', 'Beagle',
   '00000000-0000-0000-0000-000003918b03', NULL),
  ('00000000-0000-0000-0000-000003918e08', 'MYK9-3918 Removed', 'Beagle',
   '00000000-0000-0000-0000-000003918b03', NULL),
  ('00000000-0000-0000-0000-000003918e12', 'MYK9-3918 Entered then deleted', 'Beagle',
   '00000000-0000-0000-0000-000003918b03', NULL);
-- Added by the founder, then deleted; e11 was drawn at her show, then deleted by its owner.
INSERT INTO public.dogs (id, call_name, breed, owner_id, created_by, deleted_at) VALUES
  ('00000000-0000-0000-0000-000003918e10', 'MYK9-3918 Deleted', 'Beagle', NULL,
   '00000000-0000-0000-0000-000003918a01', now()),
  ('00000000-0000-0000-0000-000003918e11', 'MYK9-3918 Drawn then deleted', 'Beagle',
   '00000000-0000-0000-0000-000003918b03', NULL, now());
-- Added by the founder long ago, and since owned by an account holder: her right has ended.
INSERT INTO public.dogs (id, call_name, breed, owner_id, created_by, created_at) VALUES
  ('00000000-0000-0000-0000-000003918e09', 'MYK9-3918 Old', 'Beagle',
   '00000000-0000-0000-0000-000003918b03', '00000000-0000-0000-0000-000003918a01', now() - interval '60 days');

INSERT INTO public.dog_registrations (dog_id, organization, registration_number, is_primary)
SELECT d.id, 'AKC', 'SR3918' || right(d.id::text, 3), true
FROM public.dogs d
WHERE d.id::text LIKE '00000000-0000-0000-0000-000003918e%';

CREATE FUNCTION pg_temp.refused(p_sql text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN false;
EXCEPTION WHEN insufficient_privilege THEN
  RETURN true;
END;
$$;

-- Refused, but not by the reach rule: a caller who may not write the row at all learns nothing
-- about the dog from the refusal.
CREATE FUNCTION pg_temp.refused_plainly(p_sql text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN false;
EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM LIKE 'You can''t enter this dog%' THEN
    RAISE EXCEPTION 'FAIL the reach rule answered a caller who may not write the row';
  END IF;
  RETURN true;
END;
$$;

-- Runs a statement the way a SECURITY DEFINER RPC does for a signed-in client: as the table
-- owner, with the session still on the authenticated role.
CREATE FUNCTION pg_temp.as_rpc(p_sql text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  EXECUTE p_sql;
END;
$$;

-- Refused by the reach rule itself, not by a grant or policy that would refuse anyway.
CREATE FUNCTION pg_temp.refused_reach(p_sql text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN false;
EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM NOT LIKE 'You can''t enter this dog%' THEN
    RAISE EXCEPTION 'FAIL refused for another reason: %', SQLERRM;
  END IF;
  RETURN true;
END;
$$;

DO $$
DECLARE
  founder  uuid := '00000000-0000-0000-0000-000003918a01';
  approved uuid := '00000000-0000-0000-0000-000003918a02';
  enter text := 'INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status) '
    || 'VALUES (%L, %L, %L, ''00000000-0000-0000-0000-000003918d01'', ''00000000-0000-0000-0000-000003918f01'', ''confirmed'')';
  paper text := 'SELECT public.record_entry_agreement(gen_random_uuid(), ''00000000-0000-0000-0000-000003918d01'', '
    || 'ARRAY[%L]::uuid[], ''paper'', ''I agree'')';
  theirs  text := '00000000-0000-0000-0000-000003918e01';
  unowned text := '00000000-0000-0000-0000-000003918e02';
  mailin  text := '00000000-0000-0000-0000-000003918e03';
  added   text := '00000000-0000-0000-0000-000003918e04';
  novice_c text := '00000000-0000-0000-0000-000003918101';
  novice_i text := '00000000-0000-0000-0000-000003918102';
BEGIN
  SET LOCAL ROLE authenticated;

  ------------------------------------------------------------------ founder
  PERFORM set_config('request.jwt.claim.sub', founder::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', founder, 'role', 'authenticated')::text, true);

  IF NOT pg_temp.refused(format(enter, gen_random_uuid(), theirs, novice_c)) THEN
    RAISE EXCEPTION 'FAIL founder entered another account holder''s dog';
  END IF;
  IF NOT pg_temp.refused(format(enter, gen_random_uuid(), unowned, novice_c)) THEN
    RAISE EXCEPTION 'FAIL founder entered an unowned dog someone else added';
  END IF;
  IF NOT pg_temp.refused(format(
       'SELECT public.add_to_waitlist(%L, NULL, %L, NULL, ''mail_in'')', novice_c, theirs)) THEN
    RAISE EXCEPTION 'FAIL founder wait-listed another account holder''s dog';
  END IF;
  IF NOT pg_temp.refused(format(paper, theirs)) THEN
    RAISE EXCEPTION 'FAIL founder recorded a paper agreement for another account holder''s dog';
  END IF;

  -- Positive controls: dogs she added, or added for a person she typed in.
  IF pg_temp.refused(format(enter, '00000000-0000-0000-0000-000003918201', mailin, novice_c)) THEN
    RAISE EXCEPTION 'FAIL founder cannot enter the dog of a person she typed in';
  END IF;
  IF pg_temp.refused(format(enter, '00000000-0000-0000-0000-000003918202', added, novice_c)) THEN
    RAISE EXCEPTION 'FAIL founder cannot enter a dog she added';
  END IF;
  IF pg_temp.refused(format(paper, mailin)) THEN
    RAISE EXCEPTION 'FAIL founder cannot record a paper agreement for a dog she keyed';
  END IF;
  -- The same entry sent again (an offline upsert) still goes through.
  IF pg_temp.refused(format(enter, '00000000-0000-0000-0000-000003918202', added, novice_c)
                     || ' ON CONFLICT (id) DO UPDATE SET entry_status = EXCLUDED.entry_status') THEN
    RAISE EXCEPTION 'FAIL founder cannot resend an entry she made';
  END IF;

  -- Swapping a dog on an existing entry follows the same rule.
  IF NOT pg_temp.refused(format(
       'UPDATE public.entries SET dog_id = %L WHERE id = ''00000000-0000-0000-0000-000003918202''', theirs)) THEN
    RAISE EXCEPTION 'FAIL founder swapped another account holder''s dog onto an entry';
  END IF;
  IF pg_temp.refused(
       'UPDATE public.entries SET class_id = ''' || novice_i || ''' WHERE id = ''00000000-0000-0000-0000-000003918202''') THEN
    RAISE EXCEPTION 'FAIL founder cannot move her own entry to another class';
  END IF;
  -- The move must have changed the row, not quietly touched none.
  IF NOT EXISTS (SELECT 1 FROM public.entries
                 WHERE id = '00000000-0000-0000-0000-000003918202' AND class_id = novice_i::uuid) THEN
    RAISE EXCEPTION 'FAIL founder''s class move changed nothing';
  END IF;

  ------------------------------------------------------------------ approved club
  PERFORM set_config('request.jwt.claim.sub', approved::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', approved, 'role', 'authenticated')::text, true);

  IF pg_temp.refused(format(
       'INSERT INTO public.entries (dog_id, class_id, show_id, trial_id, entry_status) '
       || 'VALUES (%L, ''00000000-0000-0000-0000-000003918103'', ''00000000-0000-0000-0000-000003918d02'', '
       || '''00000000-0000-0000-0000-000003918f02'', ''confirmed'')', theirs)) THEN
    RAISE EXCEPTION 'FAIL an approved club''s secretary cannot enter a directory dog';
  END IF;

  RESET ROLE;
  RAISE NOTICE 'PASS MYK9-3918 entry dog reach';
END;
$$;

-- A dog already entered at a show may be entered again at that show; a wait-list place or
-- draw request there is not enough.
-- Each row below is written by the server (no signed-in caller), as those paths do.
SELECT set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true);
INSERT INTO public.entries (dog_id, class_id, show_id, trial_id, entry_status) VALUES
  ('00000000-0000-0000-0000-000003918e05', '00000000-0000-0000-0000-000003918101',
   '00000000-0000-0000-0000-000003918d01', '00000000-0000-0000-0000-000003918f01', 'confirmed');
INSERT INTO public.entries (dog_id, class_id, show_id, trial_id, entry_status, deleted_at) VALUES
  ('00000000-0000-0000-0000-000003918e08', '00000000-0000-0000-0000-000003918101',
   '00000000-0000-0000-0000-000003918d01', '00000000-0000-0000-0000-000003918f01', 'confirmed', now());
INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status) VALUES
  ('00000000-0000-0000-0000-000003918212', '00000000-0000-0000-0000-000003918e12',
   '00000000-0000-0000-0000-000003918101', '00000000-0000-0000-0000-000003918d01',
   '00000000-0000-0000-0000-000003918f01', 'confirmed');
UPDATE public.dogs SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-000003918e12';
INSERT INTO public.waitlist_entries (class_id, dog_id, position, joined_via) VALUES
  ('00000000-0000-0000-0000-000003918101', '00000000-0000-0000-0000-000003918e06', 1, 'mail_in');
INSERT INTO public.entry_draw_requests (show_id, class_id, dog_id, joined_via) VALUES
  ('00000000-0000-0000-0000-000003918d01', '00000000-0000-0000-0000-000003918101',
   '00000000-0000-0000-0000-000003918e07', 'mail_in'),
  ('00000000-0000-0000-0000-000003918d01', '00000000-0000-0000-0000-000003918101',
   '00000000-0000-0000-0000-000003918e11', 'mail_in');

DO $$
DECLARE
  founder uuid := '00000000-0000-0000-0000-000003918a01';
  enter text := 'INSERT INTO public.entries (dog_id, class_id, show_id, trial_id, entry_status) VALUES (%L, %L, %L, %L, ''confirmed'')';
  wait text := 'SELECT pg_temp.as_rpc(format(''INSERT INTO public.waitlist_entries (class_id, dog_id, position, joined_via) VALUES (%%L, %%L, 9, ''''mail_in'''')'', %L, %L))';
  draw text := 'SELECT pg_temp.as_rpc(format(''INSERT INTO public.entry_draw_requests (show_id, class_id, dog_id, joined_via) VALUES (%%L, %%L, %%L, ''''mail_in'''')'', %L, %L, %L))';
  here_show text := '00000000-0000-0000-0000-000003918d01';
  here_trial text := '00000000-0000-0000-0000-000003918f01';
  here_class text := '00000000-0000-0000-0000-000003918102';
  there_show text := '00000000-0000-0000-0000-000003918d03';
  there_trial text := '00000000-0000-0000-0000-000003918f03';
  there_class text := '00000000-0000-0000-0000-000003918104';
  theirs text := '00000000-0000-0000-0000-000003918e01';
  dog text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', founder::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', founder, 'role', 'authenticated')::text, true);

  -- Wait-list rows and draw requests follow the same rule as entries.
  SET LOCAL ROLE authenticated;
  IF NOT pg_temp.refused_reach(format(wait, here_class, theirs)) THEN
    RAISE EXCEPTION 'FAIL founder wait-listed another account holder''s dog (row write)';
  END IF;
  IF NOT pg_temp.refused_reach(format(draw, here_show, here_class, theirs)) THEN
    RAISE EXCEPTION 'FAIL founder asked for a draw place for another account holder''s dog';
  END IF;

  -- e05 entered at her show may be entered there again (an entry at a show she manages is a
  -- right to edit the dog, dog_edit_allowed). e06 wait-listed and e07 drawn gain nothing from those
  -- places: a wait-list place or draw request is not a right to enter the dog, here or there.
  SET LOCAL ROLE authenticated;
  IF pg_temp.refused(format(enter, '00000000-0000-0000-0000-000003918e05', here_class, here_show, here_trial)) THEN
    RAISE EXCEPTION 'FAIL a dog already entered at this show cannot be entered there again';
  END IF;
  RESET ROLE;
  FOREACH dog IN ARRAY ARRAY['00000000-0000-0000-0000-000003918e06',
                             '00000000-0000-0000-0000-000003918e07'] LOOP
    SET LOCAL ROLE authenticated;
    IF NOT pg_temp.refused_plainly(format(enter, dog, here_class, here_show, here_trial)) THEN
      RAISE EXCEPTION 'FAIL a wait-list or draw place (%) let the founder enter the dog', dog;
    END IF;
    IF NOT pg_temp.refused_plainly(format(enter, dog, there_class, there_show, there_trial)) THEN
      RAISE EXCEPTION 'FAIL a wait-list or draw place (%) let the founder enter the dog elsewhere', dog;
    END IF;
    IF NOT pg_temp.refused_reach(format(wait, here_class, dog)) THEN
      RAISE EXCEPTION 'FAIL a wait-list or draw place (%) let the founder wait-list the dog again', dog;
    END IF;
    IF NOT pg_temp.refused_reach(format(draw, here_show, here_class, dog)) THEN
      RAISE EXCEPTION 'FAIL a wait-list or draw place (%) got the dog another draw place', dog;
    END IF;
    IF NOT pg_temp.refused(format(
         'SELECT public.record_entry_agreement(gen_random_uuid(), %L, ARRAY[%L]::uuid[], ''paper'', ''I agree'')',
         here_show, dog)) THEN
      RAISE EXCEPTION 'FAIL a wait-list or draw place (%) let the founder record a paper agreement', dog;
    END IF;
    RESET ROLE;
  END LOOP;

  -- An entry already made may be sent again and edited even once its dog can no longer be
  -- reached (e12 was deleted after it was entered), but the dog cannot be entered anew.
  SET LOCAL ROLE authenticated;
  IF pg_temp.refused(format(
       'INSERT INTO public.entries (id, dog_id, class_id, show_id, trial_id, entry_status) '
       || 'VALUES (''00000000-0000-0000-0000-000003918212'', ''00000000-0000-0000-0000-000003918e12'', '
       || '%L, %L, %L, ''confirmed'') ON CONFLICT (id) DO UPDATE SET entry_status = EXCLUDED.entry_status',
       '00000000-0000-0000-0000-000003918101', here_show, here_trial)) THEN
    RAISE EXCEPTION 'FAIL an entry whose dog was deleted cannot be sent again';
  END IF;
  IF pg_temp.refused('UPDATE public.entries SET entry_status = ''withdrawn'' '
                     || 'WHERE id = ''00000000-0000-0000-0000-000003918212''') THEN
    RAISE EXCEPTION 'FAIL an entry whose dog was deleted cannot be withdrawn';
  END IF;
  RESET ROLE;
  IF NOT EXISTS (SELECT 1 FROM public.entries
                 WHERE id = '00000000-0000-0000-0000-000003918212' AND entry_status = 'withdrawn') THEN
    RAISE EXCEPTION 'FAIL the withdrawal of an entry whose dog was deleted changed nothing';
  END IF;
  SET LOCAL ROLE authenticated;
  IF NOT pg_temp.refused_plainly(format(enter, '00000000-0000-0000-0000-000003918e12', here_class, here_show, here_trial)) THEN
    RAISE EXCEPTION 'FAIL a deleted dog with an entry was entered again';
  END IF;
  RESET ROLE;

  -- A dog entered at a show is not reach for someone who neither manages that show nor may
  -- write for its owner, even through a function acting for them.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003918a04', true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-0000-0000-000003918a04', 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  IF NOT pg_temp.refused_reach(format(wait, '00000000-0000-0000-0000-000003918101', '00000000-0000-0000-0000-000003918e05')) THEN
    RAISE EXCEPTION 'FAIL a stranger wait-listed a dog because it was entered at the show';
  END IF;
  IF NOT pg_temp.refused_reach(format(draw, here_show, '00000000-0000-0000-0000-000003918101', '00000000-0000-0000-0000-000003918e05')) THEN
    RAISE EXCEPTION 'FAIL a stranger asked for a draw place for a dog because it was entered at the show';
  END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', founder::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', founder, 'role', 'authenticated')::text, true);

  -- A deleted entry is not reach, and an expired right to edit is not renewed by entering.
  SET LOCAL ROLE authenticated;
  IF NOT pg_temp.refused_plainly(format(enter, '00000000-0000-0000-0000-000003918e08', here_class, here_show, here_trial)) THEN
    RAISE EXCEPTION 'FAIL a deleted entry let the founder enter the dog again';
  END IF;
  IF NOT pg_temp.refused_plainly(format(enter, '00000000-0000-0000-0000-000003918e09', there_class, there_show, there_trial)) THEN
    RAISE EXCEPTION 'FAIL the founder entered a dog whose right to edit had ended';
  END IF;
  RESET ROLE;

  -- A deleted dog cannot be entered, even one she added.
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', founder::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', founder, 'role', 'authenticated')::text, true);
  IF NOT pg_temp.refused_plainly(format(enter, '00000000-0000-0000-0000-000003918e10', here_class, here_show, here_trial)) THEN
    RAISE EXCEPTION 'FAIL the founder entered a deleted dog';
  END IF;
  IF NOT pg_temp.refused(format(
       'SELECT public.record_entry_agreement(gen_random_uuid(), %L, ARRAY[%L]::uuid[], ''paper'', ''I agree'')',
       here_show, '00000000-0000-0000-0000-000003918e10')) THEN
    RAISE EXCEPTION 'FAIL the founder recorded a paper agreement for a deleted dog';
  END IF;
  -- A place kept at the show does not let a deleted dog back in.
  IF NOT pg_temp.refused_plainly(format(enter, '00000000-0000-0000-0000-000003918e11', here_class, here_show, here_trial)) THEN
    RAISE EXCEPTION 'FAIL the founder entered a deleted dog that kept a draw place';
  END IF;
  IF NOT pg_temp.refused(format(
       'SELECT public.record_entry_agreement(gen_random_uuid(), %L, ARRAY[%L]::uuid[], ''paper'', ''I agree'')',
       here_show, '00000000-0000-0000-0000-000003918e11')) THEN
    RAISE EXCEPTION 'FAIL the founder recorded a paper agreement for a deleted dog that kept a draw place';
  END IF;
  -- Moving her own entry to another show with a candidate dog is refused the same way
  -- whether or not that dog is already at the other show (today by the no-move rule).
  FOREACH dog IN ARRAY ARRAY[theirs, '00000000-0000-0000-0000-000003918e05'] LOOP
    BEGIN
      EXECUTE format(
        'UPDATE public.entries SET dog_id = %L, show_id = %L, trial_id = %L, class_id = %L '
        || 'WHERE id = ''00000000-0000-0000-0000-000003918201''',
        dog, '00000000-0000-0000-0000-000003918d02', '00000000-0000-0000-0000-000003918f02',
        '00000000-0000-0000-0000-000003918103');
      RAISE EXCEPTION 'FAIL the founder moved an entry to a show she does not manage';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM LIKE 'FAIL%' OR SQLERRM LIKE 'You can''t enter this dog%' THEN
        RAISE EXCEPTION 'FAIL moving an entry to another show: %', SQLERRM;
      END IF;
    END;
  END LOOP;
  RESET ROLE;

  -- Direct writes the caller may not make at all are refused by grants or RLS, never by the
  -- reach rule, so the answer says nothing about the dog. The founder may not write wait-list
  -- rows directly; an exhibitor may not write entries directly at a show she does not manage.
  SET LOCAL ROLE authenticated;
  IF NOT pg_temp.refused_plainly(format(
       'INSERT INTO public.waitlist_entries (class_id, dog_id, position, joined_via) VALUES (%L, %L, 9, ''mail_in'')',
       here_class, theirs)) THEN
    RAISE EXCEPTION 'FAIL a direct wait-list write was accepted';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000003918a03', true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-0000-0000-000003918a03', 'role', 'authenticated')::text, true);
  IF NOT pg_temp.refused_plainly(format(enter, '00000000-0000-0000-0000-000003918e04', here_class, here_show, here_trial)) THEN
    RAISE EXCEPTION 'FAIL an exhibitor entered a dog directly at a show she does not manage';
  END IF;
  RESET ROLE;

  RAISE NOTICE 'PASS MYK9-3918 same-show reach';
END;
$$;

-- A secretary who may update wait-list rows directly may not move one to another dog or class.
DO $$
DECLARE
  founder uuid := '00000000-0000-0000-0000-000003918a01';
  row_id text;
BEGIN
  SELECT id::text INTO row_id FROM public.waitlist_entries
  WHERE dog_id = '00000000-0000-0000-0000-000003918e06';
  PERFORM set_config('request.jwt.claim.sub', founder::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', founder, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  IF NOT pg_temp.refused_plainly(format(
       'UPDATE public.waitlist_entries SET dog_id = %L WHERE id = %L',
       '00000000-0000-0000-0000-000003918e01', row_id)) THEN
    RAISE EXCEPTION 'FAIL a wait-list place was moved to another dog';
  END IF;
  IF NOT pg_temp.refused_plainly(format(
       'UPDATE public.waitlist_entries SET class_id = %L WHERE id = %L',
       '00000000-0000-0000-0000-000003918104', row_id)) THEN
    RAISE EXCEPTION 'FAIL a wait-list place was moved to another show''s class';
  END IF;
  -- Her ordinary edits still land.
  IF pg_temp.refused(format('UPDATE public.waitlist_entries SET position = 2 WHERE id = %L', row_id)) THEN
    RAISE EXCEPTION 'FAIL the founder cannot reorder her wait list';
  END IF;
  RESET ROLE;
  IF NOT EXISTS (SELECT 1 FROM public.waitlist_entries WHERE id = row_id::uuid AND position = 2) THEN
    RAISE EXCEPTION 'FAIL the founder''s wait-list reorder changed nothing';
  END IF;
  RAISE NOTICE 'PASS MYK9-3918 wait-list places keep their dog and class';
END;
$$;

ROLLBACK;
