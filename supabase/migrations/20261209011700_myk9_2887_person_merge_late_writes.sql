-- MYK9-2887: late writes after a person merge (phase 5 of docs/plan-merge-duplicate-people.md).
--
-- A device that was offline during a merge can later upload a write that still names the merged
-- record, for example a secretary's day-of entry. Two guards:
--
--   1. private.person_merge_map_late_write(): a BEFORE INSERT/UPDATE trigger on the three hot
--      offline-written columns (entries.handler_id, dogs.owner_id, enrollments.handler_id). It
--      maps a merged record's id to the record it was merged into, following a chain of merges.
--      Its name sorts first, so the ownership and money guards that follow see the kept record.
--      An undo in progress (set_config myk9.person_merge_undo, set below) is left alone: undo
--      puts rows back on the merged record on purpose.
--      public.person_live_id() lets a signed-in client resolve a cached id the same way, only to a
--      record it may already read, so the registration path can find the kept record's
--      enrollment after a mapped insert collides.
--   2. private.person_merge_late_write_check(): nightly (pg_cron, 08:47 UTC = 2:47 AM Central).
--      Counts rows in every column the merge moves or dedupes that still name a merged record,
--      and raises one operator_alerts row (source 'person-merge-late-writes', shown on
--      /admin/health) while any remain. A switched-off role (user_roles.is_active false) is
--      expected to keep naming the merged record and is not counted.
--
-- person_merge_undo is re-created from 20261208231900_myk9_2886_person_merge_undo.sql (the
-- latest definition); the only changes are the set_config lines that switch the mapping off
-- before the merge row is locked and back on before it returns.
--
-- Behavioral coverage (CI only): supabase/tests/myk9_2887_person_merge_late_writes_test.sql
-- Rollback: drop the three triggers and the four functions, unschedule 'person-merge-late-writes',
-- and re-create person_merge_undo from 20261208231900.

BEGIN;

-- The live record a person id now stands for: itself, or the record it was merged into
-- (following merges of merges, at most 10 deep). NULL in, NULL out.
CREATE FUNCTION private.person_merge_resolve(p_person_id uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $$
DECLARE
  v_id uuid := p_person_id;
  v_next uuid;
BEGIN
  FOR i IN 1..10 LOOP
    SELECT p.merged_into_id INTO v_next
    FROM public.people p
    WHERE p.id = v_id AND p.deleted_at IS NOT NULL;
    EXIT WHEN v_next IS NULL;
    v_id := v_next;
  END LOOP;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION private.person_merge_resolve(uuid) FROM PUBLIC, anon, authenticated;

-- For a signed-in client holding a person id from before a merge (a cached record): the id of
-- the live record it now stands for, but only when the caller may already read that record under
-- people's own select policy (its own record, or show staff: can_read_dog_directory). Anyone
-- else gets their id back unchanged, the same answer as for an id that was never merged, so the
-- merge history stays private (Richard's choice at Codex round 2 on PR 5066). The registration
-- path uses it when its insert was mapped onto the kept record and hit that record's existing
-- enrollment (createShowRegistration). Keep the visibility test in step with people_select.
CREATE FUNCTION public.person_live_id(p_person_id uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_live uuid := private.person_merge_resolve(p_person_id);
BEGIN
  IF v_live IS NULL OR v_live = p_person_id THEN
    RETURN p_person_id;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.people p
    WHERE p.id = v_live AND p.deleted_at IS NULL
      AND (p.auth_user_id = (SELECT auth.uid()) OR (SELECT public.can_read_dog_directory()))
  ) THEN
    RETURN v_live;
  END IF;
  RETURN p_person_id;
END;
$$;

REVOKE ALL ON FUNCTION public.person_live_id(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.person_live_id(uuid) TO authenticated, service_role;

-- TG_ARGV[0] names the person column. SECURITY DEFINER so a device's write (authenticated) can
-- read merged_into_id on a soft-deleted person it may not see.
CREATE FUNCTION private.person_merge_map_late_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_col constant text := TG_ARGV[0];
  v_id uuid := (pg_catalog.to_jsonb(NEW) ->> v_col)::uuid;
  v_kept uuid;
BEGIN
  IF v_id IS NULL OR coalesce(pg_catalog.current_setting('myk9.person_merge_undo', true), '') = 'on' THEN
    RETURN NEW;
  END IF;
  v_kept := private.person_merge_resolve(v_id);
  IF v_kept IS DISTINCT FROM v_id THEN
    NEW := pg_catalog.jsonb_populate_record(NEW, pg_catalog.jsonb_build_object(v_col, v_kept));
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.person_merge_map_late_write() FROM PUBLIC, anon, authenticated;

-- "a_00_" sorts before every other BEFORE trigger on these tables (auto_assign..., dogs_...,
-- entries_00_..., trg_00_guard_owner_change, ...).
CREATE TRIGGER a_00_map_merged_person
  BEFORE INSERT OR UPDATE OF handler_id ON public.entries
  FOR EACH ROW WHEN (NEW.handler_id IS NOT NULL)
  EXECUTE FUNCTION private.person_merge_map_late_write('handler_id');

CREATE TRIGGER a_00_map_merged_person
  BEFORE INSERT OR UPDATE OF owner_id ON public.dogs
  FOR EACH ROW WHEN (NEW.owner_id IS NOT NULL)
  EXECUTE FUNCTION private.person_merge_map_late_write('owner_id');

CREATE TRIGGER a_00_map_merged_person
  BEFORE INSERT OR UPDATE OF handler_id ON public.enrollments
  FOR EACH ROW WHEN (NEW.handler_id IS NOT NULL)
  EXECUTE FUNCTION private.person_merge_map_late_write('handler_id');

CREATE OR REPLACE FUNCTION public.person_merge_undo(
  p_merge_id uuid,
  p_actor_person_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_actor public.people%ROWTYPE;
  v_merge public.person_merges%ROWTYPE;
  v_kept public.people%ROWTYPE;
  v_merged public.people%ROWTYPE;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_blocks jsonb;
  v_log record;
  v_pk record;
  v_hash text;
  v_ok jsonb := '{}'::jsonb;
  v_current text;
  v_bump text;
  v_restored integer := 0;
  v_left jsonb := '[]'::jsonb;
  v_done boolean;
  v_note text;
  v_old jsonb;
  v_unbanned boolean := false;
  v_report jsonb;
BEGIN
  IF char_length(v_reason) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'Say why this merge is being undone.' USING ERRCODE = '22023', HINT = 'reason_required';
  END IF;

  -- The actor is a live site admin (the edge function checked too).
  SELECT * INTO v_actor FROM public.people WHERE id = p_actor_person_id AND deleted_at IS NULL;
  IF v_actor.id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = v_actor.id AND r.name = 'site_admin'
      AND ur.is_active AND (ur.expires_at IS NULL OR ur.expires_at > now())
  ) THEN
    RAISE EXCEPTION 'Only a site admin can undo a merge.' USING ERRCODE = '42501';
  END IF;

  -- MYK9-2887: this undo puts rows back on the merged record on purpose; the late-write
  -- mapping trigger must not send them back to the kept record.
  PERFORM pg_catalog.set_config('myk9.person_merge_undo', 'on', true);

  SELECT * INTO v_merge FROM public.person_merges WHERE id = p_merge_id FOR UPDATE;
  IF v_merge.id IS NULL THEN
    RAISE EXCEPTION 'That merge was not found.' USING ERRCODE = 'P0002', HINT = 'undo_not_found';
  END IF;
  IF v_merge.undone_at IS NOT NULL THEN
    RAISE EXCEPTION 'This merge was already undone.' USING ERRCODE = 'P0001', HINT = 'undo_done';
  END IF;

  -- Lock both records, in a fixed order, as the merge does.
  PERFORM 1 FROM public.people p
  WHERE p.id IN (v_merge.kept_person_id, v_merge.merged_person_id)
  ORDER BY p.id
  FOR UPDATE;
  SELECT * INTO v_kept FROM public.people WHERE id = v_merge.kept_person_id;
  SELECT * INTO v_merged FROM public.people WHERE id = v_merge.merged_person_id;

  IF v_kept.merged_into_id IS NOT NULL THEN
    RAISE EXCEPTION 'The kept record has since been merged into another record. Undo that merge first.'
      USING ERRCODE = 'P0001', HINT = 'undo_blocked',
            DETAIL = jsonb_build_array(jsonb_build_object(
              'code', 'merge_chain',
              'message', 'The kept record has since been merged into another record.',
              'fix', 'Undo that later merge first.'))::text;
  END IF;
  IF v_kept.deleted_at IS NOT NULL
     OR v_merged.merged_into_id IS DISTINCT FROM v_kept.id OR v_merged.deleted_at IS NULL THEN
    RAISE EXCEPTION 'These records changed since the merge, so it cannot be undone here.'
      USING ERRCODE = 'P0001', HINT = 'undo_blocked',
            DETAIL = jsonb_build_array(jsonb_build_object(
              'code', 'records_changed',
              'message', 'One of the two records was removed or restored since the merge.',
              'fix', 'Ask a developer to look at the merge log.'))::text;
  END IF;

  -- The merge's own show-day and money blocks, checked inside this transaction. Blocks about
  -- choosing the pair (same record, already removed, unmapped columns) do not apply to undo.
  SELECT coalesce(jsonb_agg(jsonb_build_object('code', b.code, 'message', b.message, 'fix', b.fix)), '[]'::jsonb)
    INTO v_blocks
  FROM private.person_merge_blocks(v_kept.id, v_merged.id, v_actor.id) b
  WHERE b.code IN ('own_record', 'money_in_flight', 'show_under_way', 'judging_own_entry');
  IF jsonb_array_length(v_blocks) > 0 THEN
    RAISE EXCEPTION '%', v_blocks -> 0 ->> 'message'
      USING ERRCODE = 'P0001', HINT = 'undo_blocked', DETAIL = v_blocks::text;
  END IF;

  -- --------------------------------------------------------------------------
  -- Which logged rows are as the merge left them, judged before anything moves back.
  -- --------------------------------------------------------------------------
  FOR v_log IN
    SELECT DISTINCT mv.table_name, mv.row_id, mv.row_hash FROM public.person_merge_moves mv
    WHERE mv.merge_id = v_merge.id AND mv.table_name <> 'auth.users'
  LOOP
    SELECT * INTO v_pk FROM private.person_merge_pk('public.' || v_log.table_name, 1);
    EXECUTE format('SELECT md5(to_jsonb(t.*)::text) FROM public.%I t WHERE %s', v_log.table_name, v_pk.where_expr)
      INTO v_hash USING v_log.row_id::jsonb;
    v_ok := v_ok || jsonb_build_object(v_log.table_name || ' ' || v_log.row_id,
                                       coalesce(v_hash, md5('')) = v_log.row_hash);
  END LOOP;

  -- --------------------------------------------------------------------------
  -- Replay, last change first.
  -- --------------------------------------------------------------------------
  FOR v_log IN
    SELECT mv.* FROM public.person_merge_moves mv
    WHERE mv.merge_id = v_merge.id
    ORDER BY mv.seq DESC
  LOOP
    v_done := false;
    v_note := NULL;
    BEGIN
      IF v_log.table_name = 'auth.users' THEN
        -- The other sign-in is let back in while the merge's ban is still on it.
        UPDATE auth.users SET banned_until = nullif(v_log.old_value, '')::timestamptz
        WHERE id = (v_log.row_id::jsonb ->> 'id')::uuid
          AND banned_until > now() + interval '90 years';
        v_done := FOUND;
        v_unbanned := v_done;
        IF NOT v_done THEN v_note := 'the sign-in was changed since the merge'; END IF;

      ELSIF v_log.action = 'sign_in' AND v_log.table_name = 'people' THEN
        SELECT p.auth_user_id::text INTO v_current FROM public.people p
        WHERE p.id = (v_log.row_id::jsonb ->> 'id')::uuid;
        IF v_current IS NOT DISTINCT FROM v_log.new_value THEN
          IF v_log.detail ? 'old_email' THEN
            UPDATE public.people
            SET auth_user_id = v_log.old_value::uuid, email = v_log.detail ->> 'old_email', updated_at = now()
            WHERE id = (v_log.row_id::jsonb ->> 'id')::uuid;
          ELSE
            UPDATE public.people SET auth_user_id = v_log.old_value::uuid, updated_at = now()
            WHERE id = (v_log.row_id::jsonb ->> 'id')::uuid;
          END IF;
          v_done := true;
        ELSE
          v_note := 'the record''s sign-in was changed since the merge';
        END IF;

      ELSIF v_log.action = 'sign_in' AND v_log.table_name = 'exhibitor_profiles' THEN
        UPDATE public.exhibitor_profiles
        SET person_id = v_log.old_value::uuid,
            auth_user_id = (v_log.detail ->> 'old_auth_user_id')::uuid,
            updated_at = now()
        WHERE id = (v_log.row_id::jsonb ->> 'id')::uuid
          AND person_id::text IS NOT DISTINCT FROM v_log.new_value;
        v_done := FOUND;
        IF NOT v_done THEN v_note := 'the exhibitor profile was moved since the merge'; END IF;

      ELSIF NOT coalesce((v_ok ->> (v_log.table_name || ' ' || v_log.row_id))::boolean, false) THEN
        v_note := CASE WHEN v_log.action = 'dedupe' AND v_log.new_value = 'deleted'
                       THEN 'a row with the same key was added since the merge'
                       ELSE 'the row was changed since the merge' END;

      ELSE
        SELECT * INTO v_pk FROM private.person_merge_pk('public.' || v_log.table_name, 1);

        IF v_log.action = 'move' THEN
          EXECUTE format('SELECT t.%I::text FROM public.%I t WHERE %s',
                         v_log.column_name, v_log.table_name, v_pk.where_expr)
            INTO v_current USING v_log.row_id::jsonb;
          IF v_current IS NOT DISTINCT FROM v_log.new_value THEN
            v_bump := CASE WHEN EXISTS (
              SELECT 1 FROM pg_attribute a
              WHERE a.attrelid = ('public.' || v_log.table_name)::regclass
                AND a.attname = 'updated_at' AND NOT a.attisdropped
            ) AND v_log.column_name <> 'updated_at' THEN ', updated_at = now()' ELSE '' END;
            EXECUTE format('UPDATE public.%I t SET %I = $2::uuid%s WHERE %s',
                           v_log.table_name, v_log.column_name, v_bump,
                           v_pk.where_expr)
              USING v_log.row_id::jsonb, v_log.old_value;
            v_done := true;
            IF v_log.table_name = 'user_roles' AND v_log.column_name = 'user_id' THEN
              INSERT INTO public.permission_audit_log (user_id, action, target_type, target_id, old_value, new_value)
              VALUES (v_merged.id, 'person_merge_undo_role_moved', 'user_role', (v_log.row_id::jsonb ->> 'id')::uuid,
                      jsonb_build_object('user_id', v_log.new_value, 'merge_id', v_merge.id),
                      jsonb_build_object('user_id', v_log.old_value, 'merge_id', v_merge.id));
            END IF;
          ELSE
            v_note := 'the row was moved again since the merge';
          END IF;

        ELSIF v_log.action = 'dedupe' AND v_log.new_value = 'deleted' THEN
          -- The retired row comes back exactly as it was.
          EXECUTE format('INSERT INTO public.%I SELECT (jsonb_populate_record(NULL::public.%I, $1)).*',
                         v_log.table_name, v_log.table_name)
            USING v_log.detail -> 'old_row';
          v_done := true;

        ELSIF v_log.action = 'dedupe' AND v_log.new_value = 'deactivated' THEN
          v_old := v_log.detail -> 'old_row';
          UPDATE public.user_roles
          SET is_active = (v_old ->> 'is_active')::boolean
          WHERE id = (v_log.row_id::jsonb ->> 'id')::uuid;
          v_done := true;
          IF (v_old ->> 'is_active')::boolean THEN
            INSERT INTO public.permission_audit_log (user_id, action, target_type, target_id, old_value, new_value)
            VALUES (v_merged.id, 'person_merge_undo_role_turned_on', 'user_role', (v_log.row_id::jsonb ->> 'id')::uuid,
                    jsonb_build_object('is_active', false, 'merge_id', v_merge.id),
                    jsonb_build_object('is_active', true, 'merge_id', v_merge.id));
          END IF;

        ELSIF v_log.action = 'fill' AND v_log.table_name = 'user_roles' THEN
          v_old := v_log.detail -> 'old_row';
          UPDATE public.user_roles
          SET is_active = (v_old ->> 'is_active')::boolean,
              expires_at = (v_old ->> 'expires_at')::timestamptz
          WHERE id = (v_log.row_id::jsonb ->> 'id')::uuid;
          v_done := true;
          INSERT INTO public.permission_audit_log (user_id, action, target_type, target_id, old_value, new_value)
          VALUES (v_kept.id, 'person_merge_undo_role_turned_off', 'user_role', (v_log.row_id::jsonb ->> 'id')::uuid,
                  jsonb_build_object('is_active', true, 'merge_id', v_merge.id),
                  jsonb_build_object('is_active', (v_old ->> 'is_active')::boolean, 'merge_id', v_merge.id));

        ELSIF v_log.action = 'fill' AND v_log.table_name = 'user_milestones' THEN
          v_old := v_log.detail -> 'old';
          UPDATE public.user_milestones k
          SET achieved_at = (v_old ->> 'achieved_at')::timestamptz,
              tip_dismissed = (v_old ->> 'tip_dismissed')::boolean
          WHERE k.user_id = (v_log.row_id::jsonb ->> 'user_id')::uuid
            AND k.milestone_key = v_log.row_id::jsonb ->> 'milestone_key';
          v_done := true;

        ELSIF v_log.action = 'fill' AND v_log.table_name = 'people' THEN
          EXECUTE format('SELECT t.%I::text FROM public.people t WHERE t.id = $1', v_log.column_name)
            INTO v_current USING (v_log.row_id::jsonb ->> 'id')::uuid;
          IF v_current IS NOT DISTINCT FROM v_log.new_value THEN
            EXECUTE format('UPDATE public.people SET %I = $2, updated_at = now() WHERE id = $1', v_log.column_name)
              USING (v_log.row_id::jsonb ->> 'id')::uuid, v_log.old_value;
            v_done := true;
          ELSE
            v_note := 'the field was changed since the merge';
          END IF;

        ELSIF v_log.action = 'fill' AND v_log.table_name = 'people_private' THEN
          IF coalesce((v_log.detail ->> 'inserted')::boolean, false) THEN
            DELETE FROM public.people_private WHERE person_id = (v_log.row_id::jsonb ->> 'person_id')::uuid;
          ELSE
            UPDATE public.people_private SET date_of_birth = NULL
            WHERE person_id = (v_log.row_id::jsonb ->> 'person_id')::uuid;
          END IF;
          v_done := true;

        ELSIF v_log.action = 'fill' AND v_log.table_name = 'exhibitor_profiles' THEN
          v_old := v_log.detail -> 'old';
          UPDATE public.exhibitor_profiles
          SET default_handler_id = (v_old ->> 'default_handler_id')::uuid,
              onboarding_completed_at = (v_old ->> 'onboarding_completed_at')::timestamptz,
              onboarded_roles = ARRAY(SELECT jsonb_array_elements_text(coalesce(v_old -> 'onboarded_roles', '[]'::jsonb))),
              updated_at = now()
          WHERE id = (v_log.row_id::jsonb ->> 'id')::uuid;
          v_done := true;

        ELSE
          v_note := 'this kind of change has no undo step';
        END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- One row that cannot go back (a key taken since, a trigger refusing) stays where it is;
      -- the rest of the undo goes on.
      v_done := false;
      v_note := 'the row could not be put back: ' || SQLERRM;
    END;

    UPDATE public.person_merge_moves mv
    SET undone_at = now(),
        undo_result = CASE WHEN v_done THEN 'restored' ELSE 'left_in_place' END,
        detail = CASE WHEN v_done THEN mv.detail ELSE mv.detail || jsonb_build_object('undo_note', v_note) END
    WHERE mv.id = v_log.id;
    IF v_done THEN
      v_restored := v_restored + 1;
    ELSE
      v_left := v_left || jsonb_build_object(
        'table', v_log.table_name, 'column', v_log.column_name, 'action', v_log.action,
        'row_id', v_log.row_id::jsonb, 'note', v_note,
        'label', private.person_merge_row_label(v_log.table_name, v_log.row_id::jsonb));
    END IF;
  END LOOP;

  -- The merged record comes back. Its email is still its own: the kept record gave back the
  -- sign-in email above, or never took it.
  BEGIN
    UPDATE public.people
    SET deleted_at = NULL, deleted_by = NULL, merged_into_id = NULL, updated_at = now()
    WHERE id = v_merged.id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'The merged record''s email or sign-in is now used by another record.'
      USING ERRCODE = 'P0001', HINT = 'undo_blocked',
            DETAIL = jsonb_build_array(jsonb_build_object(
              'code', 'email_taken',
              'message', 'The merged record''s email or sign-in is now used by another record.',
              'fix', 'Change that other record''s email first, then undo again.'))::text;
  END;
  UPDATE public.people SET updated_at = now() WHERE id = v_kept.id;

  v_report := jsonb_build_object(
    'restored', v_restored,
    'left_in_place', v_left,
    'added_since', private.person_merge_added_since(v_merge.id),
    'sign_in_restored', v_unbanned);

  UPDATE public.person_merges
  SET undone_at = now(), undone_by_person_id = v_actor.id, undo_reason = v_reason,
      undo_report = v_report
  WHERE id = v_merge.id;

  INSERT INTO public.activity_log (action_type, description, actor_id, actor_name, metadata, record_type, record_id)
  VALUES ('updated',
          format('Undid the merge of %s into %s', btrim(concat_ws(' ', v_merged.first_name, v_merged.last_name)),
                 btrim(concat_ws(' ', v_kept.first_name, v_kept.last_name))),
          v_actor.auth_user_id, btrim(concat_ws(' ', v_actor.first_name, v_actor.last_name)),
          jsonb_build_object('event', 'person_merge_undone', 'merge_id', v_merge.id,
                             'merged_person_id', v_merged.id, 'kept_person_id', v_kept.id,
                             'restored', v_restored, 'left_in_place', jsonb_array_length(v_left)),
          'person', v_merged.id);

  -- The mapping is back on for anything else this transaction writes.
  PERFORM pg_catalog.set_config('myk9.person_merge_undo', '', true);

  RETURN jsonb_build_object(
    'merge_id', v_merge.id,
    'kept_person_id', v_kept.id,
    'merged_person_id', v_merged.id,
    'merged_name', btrim(concat_ws(' ', v_merged.first_name, v_merged.last_name)),
    'restored', v_restored,
    'left_in_place', v_left,
    'added_since', v_report -> 'added_since',
    'sign_in_restored', v_unbanned
  );
END;
$$;

REVOKE ALL ON FUNCTION public.person_merge_undo(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.person_merge_undo(uuid, uuid, text) TO service_role;

-- The nightly check. Returns what it found; raises (or refreshes) one open alert while any
-- column still names a merged record, and resolves its open alert once none do.
CREATE FUNCTION private.person_merge_late_write_check()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_map record;
  v_count bigint;
  v_found jsonb := '[]'::jsonb;
  v_total bigint := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.people WHERE merged_into_id IS NOT NULL AND deleted_at IS NOT NULL) THEN
    UPDATE public.operator_alerts SET resolved_at = now()
    WHERE source = 'person-merge-late-writes' AND resolved_at IS NULL;
    RETURN jsonb_build_object('total', 0, 'columns', v_found);
  END IF;

  FOR v_map IN
    SELECT m.table_name, m.column_name
    FROM private.person_merge_column_map m
    WHERE m.rule IN ('moves', 'dedupes') AND m.refers_to = 'person'
      AND to_regclass(format('public.%I', m.table_name)) IS NOT NULL
    ORDER BY m.table_name, m.column_name
  LOOP
    EXECUTE format(
      'SELECT count(*) FROM public.%I t JOIN public.people p ON p.id = t.%I
        WHERE p.merged_into_id IS NOT NULL AND p.deleted_at IS NOT NULL%s',
      v_map.table_name, v_map.column_name,
      CASE WHEN v_map.table_name = 'user_roles' THEN ' AND t.is_active' ELSE '' END)
    INTO v_count;
    IF v_count > 0 THEN
      v_found := v_found || jsonb_build_object('table', v_map.table_name, 'column', v_map.column_name,
                                               'rows', v_count);
      v_total := v_total + v_count;
    END IF;
  END LOOP;

  IF v_total = 0 THEN
    UPDATE public.operator_alerts SET resolved_at = now()
    WHERE source = 'person-merge-late-writes' AND resolved_at IS NULL;
  ELSE
    INSERT INTO public.operator_alerts (source, severity, title, detail, dedupe_key)
    VALUES ('person-merge-late-writes', 'warn',
            format('%s row(s) still name a merged person record', v_total),
            jsonb_build_object('columns', v_found,
                               'fix', 'Move each row to the record it was merged into, or undo the merge.'),
            'person-merge-late-writes')
    ON CONFLICT (source, dedupe_key) WHERE resolved_at IS NULL AND dedupe_key IS NOT NULL
    DO UPDATE SET title = EXCLUDED.title, detail = EXCLUDED.detail;
  END IF;

  RETURN jsonb_build_object('total', v_total, 'columns', v_found);
END;
$$;

REVOKE ALL ON FUNCTION private.person_merge_late_write_check() FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION private.person_merge_late_write_check() IS
  'MYK9-2887: nightly; raises one operator_alerts row (source person-merge-late-writes) while a moved or deduped person column still names a merged record.';

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'person-merge-late-writes';
SELECT cron.schedule('person-merge-late-writes', '47 8 * * *',
                     'select private.person_merge_late_write_check()');

COMMIT;
