-- MYK9-2886: undo a merge of two records for the same person (phase 4 of
-- docs/plan-merge-duplicate-people.md).
--
-- public.person_merge_undo(merge, actor, reason) replays person_merge_moves backwards in one
-- transaction. Only the service role may call it: the edge function admin-merge-people checks a
-- site admin and a fresh step-up first.
--
-- A logged row goes back only when nobody has changed it since the merge:
--   * its whole-row hash still equals the one the merge logged, and
--   * for a column change, the column still holds the logged new value.
-- Every hash is read before anything is put back, so two logged changes to one row are judged
-- against the row as the merge left it.
--
-- Sign-in pointers (people.auth_user_id and email, exhibitor_profiles.person_id/auth_user_id and
-- the ban on auth.users) are checked on their own columns only, not on the whole-row hash: an
-- edit to the kept record's phone must not strand the other sign-in on the wrong record.
--
-- Anything left in place is marked undo_result = 'left_in_place' on its log row and returned,
-- so the undo screen can list it, each with a recognizable label. Rows that point at the kept
-- record and were created after the merge are returned too ('added_since'): undo cannot tell
-- whose they are, so they stay and the screen lists them. Undo is refused while the kept record has since been merged
-- into a third record, and by the merge's own show-day and money blocks.

BEGIN;

-- What the undo did, kept with the merge so the person page can show it after any refresh or
-- visit: {restored, left_in_place[], added_since[], sign_in_restored}. NULL until undone.
ALTER TABLE public.person_merges ADD COLUMN undo_report jsonb;
COMMENT ON COLUMN public.person_merges.undo_report IS
  'MYK9-2886: what the undo put back, left in place, and found added since the merge; shown on the person page.';

-- A short, recognizable name for one row of a person-linked table, for the undo report: the
-- first name-like column the table has (a dog's call name, a goal's title), else the role's
-- name, else the name of the dog the row is about, else NULL (the screen then shows the row's short id). p_row_id is the
-- row's primary key as JSON, as person_merge_moves logs it.
CREATE FUNCTION private.person_merge_row_label(p_table text, p_row_id jsonb)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $$
DECLARE
  v_where text;
  v_col text;
  v_label text;
BEGIN
  IF p_table IS NULL OR p_row_id IS NULL OR jsonb_typeof(p_row_id) <> 'object'
     OR to_regclass(format('public.%I', p_table)) IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT string_agg(format('t.%I::text = %L', k.key, k.value), ' AND ')
  INTO v_where
  FROM jsonb_each_text(p_row_id) k;
  IF v_where IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT c.column_name INTO v_col
  FROM information_schema.columns c
  JOIN unnest(ARRAY['call_name', 'registered_name', 'name', 'title', 'subject']) WITH ORDINALITY AS o(name, ord)
    ON o.name = c.column_name
  WHERE c.table_schema = 'public' AND c.table_name = p_table
  ORDER BY o.ord
  LIMIT 1;

  IF v_col IS NOT NULL THEN
    EXECUTE format('SELECT left(t.%I::text, 80) FROM public.%I t WHERE %s', v_col, p_table, v_where)
      INTO v_label;
  ELSIF EXISTS (SELECT 1 FROM information_schema.columns c
                WHERE c.table_schema = 'public' AND c.table_name = p_table AND c.column_name = 'role_id') THEN
    EXECUTE format(
      'SELECT replace(r.name, ''_'', '' '') FROM public.%I t JOIN public.roles r ON r.id = t.role_id WHERE %s',
      p_table, v_where)
      INTO v_label;
  ELSIF EXISTS (SELECT 1 FROM information_schema.columns c
                WHERE c.table_schema = 'public' AND c.table_name = p_table AND c.column_name = 'dog_id') THEN
    EXECUTE format(
      'SELECT left(coalesce(d.call_name, d.registered_name), 80) FROM public.%I t JOIN public.dogs d ON d.id = t.dog_id WHERE %s',
      p_table, v_where)
      INTO v_label;
  END IF;
  RETURN nullif(btrim(v_label), '');
EXCEPTION WHEN OTHERS THEN
  -- A label is a courtesy: never let it stop an undo.
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.person_merge_row_label(text, jsonb) FROM PUBLIC, anon, authenticated;

-- The column that says when a row of a person-linked table was made, for the undo report:
-- created_at, else granted_at (roles), else achieved_at (milestones). NULL for the tables the
-- report leaves out on purpose: machine-written rows (notifications, queues, email jobs, quota
-- counters) and read receipts. The behavioral test fails when any other mapped table has none,
-- so a new table cannot drop out of the report unnoticed.
-- Tables the undo report leaves out on purpose (see person_merge_made_at_column).
CREATE FUNCTION private.person_merge_report_skips()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT ARRAY['notifications', 'notification_queue', 'show_lifecycle_email_jobs',
               'premium_generation_attempts', 'announcement_reads', 'show_announcement_reads']
$$;

REVOKE ALL ON FUNCTION private.person_merge_report_skips() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.person_merge_made_at_column(p_table text)
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO ''
AS $$
  SELECT c.column_name::text
  FROM information_schema.columns c
  JOIN unnest(ARRAY['created_at', 'granted_at', 'achieved_at']) WITH ORDINALITY AS o(name, ord)
    ON o.name = c.column_name
  WHERE c.table_schema = 'public' AND c.table_name = p_table
    AND p_table <> ALL (private.person_merge_report_skips())
  ORDER BY o.ord
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION private.person_merge_made_at_column(text) FROM PUBLIC, anon, authenticated;

-- Rows that point at the kept record and were made after the merge (plan: "rows changed or
-- created after the merge stay where they are, and the undo screen lists them"). Undo cannot know
-- whose they are, so it leaves them with the kept record and reports them. Read from the column
-- map's moving and deduping columns. At most 100 rows, newest first.
CREATE FUNCTION private.person_merge_added_since(p_merge_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $$
DECLARE
  v_merge public.person_merges%ROWTYPE;
  v_kept public.people%ROWTYPE;
  v_map record;
  v_pk text;
  v_rows jsonb;
  v_made text;
  v_out jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO v_merge FROM public.person_merges WHERE id = p_merge_id;
  SELECT * INTO v_kept FROM public.people WHERE id = v_merge.kept_person_id;
  IF v_merge.id IS NULL OR v_kept.id IS NULL THEN
    RETURN v_out;
  END IF;

  FOR v_map IN
    SELECT m.table_name, m.column_name, m.refers_to,
           private.person_merge_made_at_column(m.table_name) AS made_at
    FROM private.person_merge_column_map m
    WHERE m.rule IN ('moves', 'dedupes')
      AND m.refers_to IN ('person', 'sign_in', 'exhibitor_profile')
      AND to_regclass(format('public.%I', m.table_name)) IS NOT NULL
    ORDER BY m.table_name, m.column_name
  LOOP
    v_made := v_map.made_at;
    IF v_made IS NULL THEN
      CONTINUE;
    END IF;
    IF v_map.refers_to = 'sign_in' AND v_kept.auth_user_id IS NULL THEN
      CONTINUE;
    END IF;
    SELECT string_agg(format('%L, t.%I', a.attname, a.attname), ', ' ORDER BY k.ord)
    INTO v_pk
    FROM pg_catalog.pg_index i
    CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS k(attnum, ord)
    JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
    WHERE i.indrelid = format('public.%I', v_map.table_name)::regclass AND i.indisprimary;
    IF v_pk IS NULL THEN
      CONTINUE;
    END IF;

    EXECUTE format(
      'SELECT coalesce(jsonb_agg(jsonb_build_object(''table'', %L, ''column'', %L, ''row_id'', x.row_id, ''created_at'', x.made_at) ORDER BY x.made_at DESC), ''[]''::jsonb)
         FROM (SELECT jsonb_build_object(%s) AS row_id, t.%I AS made_at
                 FROM public.%I t
                WHERE t.%I::text = ANY ($1) AND t.%I > $2
                ORDER BY t.%I DESC LIMIT 100) x',
      v_map.table_name, v_map.column_name, v_pk, v_made, v_map.table_name, v_map.column_name,
      v_made, v_made)
    INTO v_rows
    USING (CASE v_map.refers_to
             WHEN 'person' THEN ARRAY[v_kept.id::text]
             WHEN 'sign_in' THEN ARRAY[v_kept.auth_user_id::text]
             ELSE ARRAY(SELECT ep.id::text FROM public.exhibitor_profiles ep WHERE ep.person_id = v_kept.id)
           END),
          v_merge.merged_at;
    v_out := v_out || v_rows;
  END LOOP;

  RETURN coalesce((
    SELECT jsonb_agg(e.item || jsonb_build_object(
             'label', private.person_merge_row_label(e.item ->> 'table', e.item -> 'row_id'))
           ORDER BY (e.item ->> 'created_at')::timestamptz DESC)
    FROM (SELECT item
          FROM (SELECT DISTINCT ON (j.item ->> 'table', j.item -> 'row_id') j.item
                FROM jsonb_array_elements(v_out) AS j(item)
                ORDER BY j.item ->> 'table', j.item -> 'row_id', j.item ->> 'column') one_per_row
          ORDER BY (item ->> 'created_at')::timestamptz DESC LIMIT 100) e
  ), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION private.person_merge_added_since(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.person_merge_undo(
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

-- A merged record comes back only through undo, which clears merged_into_id in the same
-- statement. The ordinary restore (restore_person, the person page's banner) would otherwise
-- bring back a live record that still points at the kept one, with its dogs and roles elsewhere.
CREATE FUNCTION private.block_restore_of_merged_person()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL AND NEW.merged_into_id IS NOT NULL THEN
    RAISE EXCEPTION 'This record was merged into another record. Undo the merge instead of restoring it.'
      USING ERRCODE = 'P0001', HINT = 'undo_the_merge';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.block_restore_of_merged_person() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_block_restore_of_merged_person
  BEFORE UPDATE OF deleted_at ON public.people
  FOR EACH ROW
  WHEN (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL)
  EXECUTE FUNCTION private.block_restore_of_merged_person();

COMMENT ON FUNCTION public.person_merge_undo(uuid, uuid, text) IS
  'MYK9-2886: undoes a person merge in one transaction, replaying person_merge_moves backwards. A row goes back only while it is as the merge left it; the rest is marked left_in_place and returned. Service role only (edge function admin-merge-people checks site admin and step-up).';

COMMIT;
