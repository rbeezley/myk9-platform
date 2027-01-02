-- MYK9-3918: staff may enter, wait-list or draw only a dog they can already reach.
--
-- Reach (private.caller_may_enter_dog):
--   * server work: no signed-in caller, or not a client role (service role, cron, the draw job);
--   * otherwise the dog must be live, and either already at the same show (a live entry, an
--     active wait-list place or draw request, in a class still there; each was checked when it
--     was written, so promotions, draw runs, offers and class moves keep working), or the
--     caller a platform/site admin, staff of an approved club (the dog directory), the owner
--     or co-owner or someone who may write for them (a person the caller typed in, MYK9-3435),
--     or someone who may edit the dog (dog_edit_allowed, with its MYK9-3764 end dates);
--   * an existing entry that keeps its dog and show needs nothing more.
--
-- Where it is enforced:
--   * direct client writes to entries: in the entries_insert / entries_update policies, next to
--     can_manage_show, so a refused caller gets the one RLS refusal whatever the dog;
--   * writes a SECURITY DEFINER function makes for a signed-in client (submit_show_entries,
--     add_to_waitlist, request_entry_draw, move_up_entry, promotions and draws): a BEFORE
--     trigger on entries, waitlist_entries and entry_draw_requests. Those functions check the
--     caller's standing first. Clients never create wait-list rows or draw requests directly
--     (grants and RLS refuse that), and a direct update may not change their dog or class;
--   * record_entry_agreement's paper branch.

CREATE OR REPLACE FUNCTION private.caller_may_enter_dog(p_dog_id uuid, p_show_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT coalesce(
    (SELECT auth.uid()) IS NULL
    -- PostgREST switches every request to its JWT role and SECURITY DEFINER keeps that
    -- setting, so any other role (service role, cron, migrations) is server work.
    OR coalesce(current_setting('role', true), 'none') NOT IN ('authenticated', 'anon')
    OR EXISTS (
      SELECT 1
      FROM public.dogs d
      WHERE d.id = p_dog_id
        AND d.deleted_at IS NULL
        AND (
          (SELECT public.is_platform_admin())
          OR (SELECT public.can_read_dog_directory())
          OR (d.owner_id IS NOT NULL AND public.may_write_for_person(d.owner_id))
          OR (d.co_owner_id IS NOT NULL AND public.may_write_for_person(d.co_owner_id))
          OR public.dog_edit_allowed(d.id, d.owner_id, d.co_owner_id, d.created_by,
                                     d.created_from_show_id, d.created_at, true)
          -- Already at this show, in a class that is still there.
          OR EXISTS (
            SELECT 1
            FROM public.classes c
            JOIN public.trials t ON t.id = c.trial_id AND t.deleted_at IS NULL
            JOIN public.shows s ON s.id = t.show_id AND s.deleted_at IS NULL
            WHERE s.id = p_show_id
              AND c.deleted_at IS NULL
              AND (
                EXISTS (
                  SELECT 1 FROM public.entries e
                  WHERE e.class_id = c.id AND e.dog_id = d.id AND e.deleted_at IS NULL
                )
                OR EXISTS (
                  SELECT 1 FROM public.waitlist_entries w
                  WHERE w.class_id = c.id AND w.dog_id = d.id
                    AND w.status IN ('waiting', 'offered', 'accepted')
                )
                OR EXISTS (
                  SELECT 1 FROM public.entry_draw_requests r
                  WHERE r.class_id = c.id AND r.dog_id = d.id AND r.show_id = s.id
                    AND r.status IN ('requested', 'drawn_in', 'waitlisted')
                )
              )
          )
        )
    ),
    false
  );
$$;

REVOKE ALL ON FUNCTION private.caller_may_enter_dog(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- For the entries policies. Answers only for a show the caller manages, so it tells a caller
-- nothing about a show she does not. An existing entry that keeps its dog and show (an edit,
-- a withdrawal, an offline resend) needs nothing more, even if the dog was deleted since.
CREATE OR REPLACE FUNCTION public.can_enter_dog_at_show(p_dog_id uuid, p_show_id uuid, p_entry_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT public.can_manage_show(p_show_id)
     AND (
       p_dog_id IS NULL
       OR EXISTS (
         SELECT 1 FROM public.entries e
         WHERE e.id = p_entry_id AND e.dog_id = p_dog_id AND e.show_id = p_show_id
       )
       OR private.caller_may_enter_dog(p_dog_id, p_show_id)
     );
$$;

REVOKE ALL ON FUNCTION public.can_enter_dog_at_show(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_enter_dog_at_show(uuid, uuid, uuid) TO authenticated, service_role;

ALTER POLICY entries_insert ON public.entries
  WITH CHECK ((SELECT public.can_manage_show(entries.show_id))
              AND public.can_enter_dog_at_show(entries.dog_id, entries.show_id, entries.id));
ALTER POLICY entries_update ON public.entries
  WITH CHECK ((SELECT public.can_manage_show(entries.show_id))
              AND public.can_enter_dog_at_show(entries.dog_id, entries.show_id, entries.id));

-- Notes whether the row is being written directly by a client, not by a SECURITY DEFINER
-- function on its behalf. SECURITY INVOKER on purpose: current_user is the writer.
CREATE OR REPLACE FUNCTION private.note_dog_reach_direct_write()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  PERFORM pg_catalog.set_config(
    'myk9.dog_reach_direct_write',
    CASE WHEN current_user IN ('authenticated', 'anon') THEN 'on' ELSE 'off' END,
    true
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.note_dog_reach_direct_write() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.refuse_unreachable_entry_dog()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_show_id uuid;
BEGIN
  IF NEW.dog_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Each table is read in its own branch: plpgsql resolves every NEW field an expression
  -- names, so one table's column may not appear in a shared condition.
  IF TG_TABLE_NAME = 'waitlist_entries' THEN
    IF TG_OP = 'UPDATE' AND NEW.dog_id IS NOT DISTINCT FROM OLD.dog_id
       AND NEW.class_id IS NOT DISTINCT FROM OLD.class_id THEN
      RETURN NEW;
    END IF;
    SELECT t.show_id INTO v_show_id
    FROM public.classes c
    JOIN public.trials t ON t.id = c.trial_id
    WHERE c.id = NEW.class_id;
  ELSE
    IF TG_OP = 'UPDATE' AND NEW.dog_id IS NOT DISTINCT FROM OLD.dog_id
       AND NEW.show_id IS NOT DISTINCT FROM OLD.show_id THEN
      RETURN NEW;
    END IF;
    v_show_id := NEW.show_id;
  END IF;

  -- Direct client writes. Entries are answered by the entries policies. A wait-list place or
  -- draw request is created only by the server functions, and no screen moves one to another
  -- dog or class: such a direct update is refused outright, whatever the dog, so the answer
  -- says nothing about it. (RLS has already kept the row from anyone who may not update it.)
  IF current_setting('myk9.dog_reach_direct_write', true) = 'on' THEN
    IF TG_OP = 'UPDATE' AND TG_TABLE_NAME <> 'entries' THEN
      RAISE EXCEPTION 'A wait-list place or draw request keeps its dog and class.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- BEFORE INSERT also fires for an upsert of an existing entry, which keeps its dog and show.
  IF TG_OP = 'INSERT' AND TG_TABLE_NAME = 'entries' THEN
    IF EXISTS (
      SELECT 1 FROM public.entries e
      WHERE e.id = NEW.id AND e.dog_id = NEW.dog_id AND e.show_id = v_show_id
    ) THEN
      RETURN NEW;
    END IF;
  END IF;

  IF NOT private.caller_may_enter_dog(NEW.dog_id, v_show_id) THEN
    RAISE EXCEPTION 'You can''t enter this dog. Ask its owner to enter it, or add the dog yourself.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.refuse_unreachable_entry_dog() FROM PUBLIC, anon, authenticated;

-- BEFORE triggers fire in name order: a_01 notes the writer, a_02 reads it. Both sort right
-- after a_00_map_merged_person and before any trigger with side effects.
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN SELECT * FROM (VALUES
    ('entries', 'dog_id, show_id'),
    ('waitlist_entries', 'dog_id, class_id'),
    ('entry_draw_requests', 'dog_id, show_id')
  ) AS v(tbl, cols) LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS a_01_note_dog_reach_direct_write ON public.%I', t.tbl);
    EXECUTE format('CREATE TRIGGER a_01_note_dog_reach_direct_write BEFORE INSERT OR UPDATE OF %s '
                   'ON public.%I FOR EACH ROW EXECUTE FUNCTION private.note_dog_reach_direct_write()',
                   t.cols, t.tbl);
    EXECUTE format('DROP TRIGGER IF EXISTS a_02_refuse_unreachable_dog ON public.%I', t.tbl);
    EXECUTE format('CREATE TRIGGER a_02_refuse_unreachable_dog BEFORE INSERT OR UPDATE OF %s '
                   'ON public.%I FOR EACH ROW EXECUTE FUNCTION private.refuse_unreachable_entry_dog()',
                   t.cols, t.tbl);
  END LOOP;
END;
$$;

-- record_entry_agreement: a paper form may be recorded only for a dog the staff member can
-- enter at this show. Unchanged otherwise (20261231021300_myk9_3832).
CREATE OR REPLACE FUNCTION public.record_entry_agreement(p_acceptance_id uuid, p_show_id uuid, p_dog_ids uuid[], p_method text, p_agreement_text text, p_accepted_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_dogs uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(p_dog_ids, '{}'::uuid[])) AS x WHERE x IS NOT NULL);
  v_organization text;
  v_current text;
  -- The wording she was shown. Staff keying a paper form may send none; the current wording is kept then.
  v_text text := NULLIF(p_agreement_text, '');
  v_caller_person_id uuid;
  v_bad uuid;
  v_count integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to accept the entry agreement.' USING ERRCODE = '42501';
  END IF;
  IF p_method IS NULL OR p_method NOT IN ('online', 'paper') THEN
    RAISE EXCEPTION 'invalid acceptance method: %', p_method USING ERRCODE = '22023';
  END IF;
  IF p_acceptance_id IS NULL OR cardinality(v_dogs) = 0 THEN
    RAISE EXCEPTION 'Name the acceptance and at least one dog.' USING ERRCODE = '22023';
  END IF;

  SELECT s.organization INTO v_organization FROM public.shows s WHERE s.id = p_show_id;
  IF NOT FOUND OR v_organization IS NULL THEN
    RAISE EXCEPTION 'show % not found', p_show_id USING ERRCODE = '22023';
  END IF;
  SELECT a.agreement_text INTO v_current
  FROM public.organization_agreements a WHERE a.organization = v_organization;
  SELECT p.id INTO v_caller_person_id FROM public.people p WHERE p.auth_user_id = auth.uid();

  IF p_method = 'online' THEN
    SELECT x INTO v_bad
    FROM unnest(v_dogs) AS x
    WHERE NOT EXISTS (
            SELECT 1 FROM public.dogs d
            WHERE d.id = x AND v_caller_person_id IN (d.owner_id, d.co_owner_id)
          )
    LIMIT 1;
    IF v_caller_person_id IS NULL OR v_bad IS NOT NULL THEN
      RAISE EXCEPTION 'caller does not own dog %', v_bad USING ERRCODE = '42501';
    END IF;
    -- A retry of an acceptance already recorded stands, even if the wording has been edited since.
    IF EXISTS (
         SELECT 1 FROM unnest(v_dogs) AS x
         WHERE NOT EXISTS (
                 SELECT 1 FROM public.entry_agreement_acceptances a
                 WHERE a.acceptance_id = p_acceptance_id AND a.dog_id = x AND a.recorded_by = auth.uid()
               )
       )
       AND (v_text IS NULL OR v_text IS DISTINCT FROM v_current) THEN
      RAISE EXCEPTION 'The entry agreement changed while you were entering. Read it and accept it again.'
        USING ERRCODE = '55000', HINT = 'entry_agreement_changed';
    END IF;
  ELSE
    IF NOT (
         public.is_site_admin()
         OR public.is_show_secretary(p_show_id)
         OR public.is_show_club_admin(p_show_id)
       ) THEN
      RAISE EXCEPTION 'Only show staff can record a signed paper form.' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM unnest(v_dogs) AS x WHERE NOT private.caller_may_enter_dog(x, p_show_id)) THEN
      RAISE EXCEPTION 'You can''t record a paper form for this dog.' USING ERRCODE = '42501';
    END IF;
    v_text := COALESCE(v_text, v_current);
    IF v_text IS NULL THEN
      RAISE EXCEPTION 'No entry agreement is set up for %.', v_organization USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.entry_agreement_acceptances
    (acceptance_id, show_id, dog_id, organization, agreement_text, signer_person_id, method, recorded_by, accepted_at)
  SELECT p_acceptance_id, p_show_id, x, v_organization, v_text,
         CASE WHEN p_method = 'online' THEN v_caller_person_id END,
         p_method, auth.uid(),
         CASE WHEN p_method = 'online' THEN clock_timestamp()
              ELSE LEAST(COALESCE(p_accepted_at, clock_timestamp()), clock_timestamp()) END
  FROM unnest(v_dogs) AS x
  ON CONFLICT (acceptance_id, dog_id) DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;
