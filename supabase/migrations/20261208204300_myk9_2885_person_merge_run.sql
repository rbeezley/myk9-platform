-- MYK9-2885: merge two records for the same person, phase 3 of 5 (the merge itself).
--
-- Plan: docs/plan-merge-duplicate-people.md (MYK9-2560). Merging stays switched off
-- (platform_settings.person_merge_enabled = false) until phases 4 (undo) and 5 (late
-- offline writes) pass; phase 5 turns it on.
--
-- public.person_merge_run(kept, merged, actor, reason): service role only, called by the
--   admin-merge-people edge function after it checked a site admin and a fresh step-up.
--   In one transaction it locks both people rows, re-checks every block, re-points every
--   column the map marks moves or dedupes, settles collisions, fills blank fields, moves or
--   turns off the sign-in, soft-deletes the merged record with merged_into_id, and logs each
--   change to person_merge_moves (the undo script for phase 4).
--
-- Collisions are found by the database, not guessed: each row is moved in its own
-- subtransaction and a unique_violation means "the kept record already has this". The kept
-- record's row wins and the merged record's row is retired so nothing counts the person twice:
-- removed, with the whole row logged for undo (user_roles: switched off instead). When other
-- rows depend on it (volunteers, show_passcodes, show_lifecycle_email_jobs), the merge stops
-- and a person settles it by hand. Two tables need more: user_roles keeps the active grant (turning the kept one back
-- on), and user_milestones keeps the earliest achievement and the dismissal.
--
-- Show chat and support tickets stay with the sign-in that wrote them. Their rows are
-- immutable (trg_restrict_message_update, trg_restrict_support_*), so the sender cannot be
-- rewritten, and moving a thread without its messages would show the person's own words as
-- someone else's.
--
-- cart_fulfillments is immutable money history (trg_cart_fulfillments_immutable). Its
-- exhibitor_id now stays: the fulfillment still reaches the kept profile through its cart_id,
-- because entry_carts.exhibitor_id moves, and every reader of a fulfillment keys on the cart or
-- the Stripe session.
--
-- New block: both records enrolled in the same show. Folding two enrollments would move their
-- payments between them, so a person settles it first.
--
-- The other sign-in is banned (banned_until), not deleted, and its sessions are removed, in the
-- same transaction, so the merge never half-happens.

BEGIN;

-- ============================================================================
-- The switch
-- ============================================================================

ALTER TABLE public.platform_settings
  ADD COLUMN person_merge_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.platform_settings.person_merge_enabled IS
  'MYK9-2885: merging duplicate people runs only when true. Off until undo (MYK9-2886) and the late-write guard (MYK9-2887) pass.';

-- ============================================================================
-- History that stays: cart_fulfillments, chat and support
-- ============================================================================

UPDATE private.person_merge_column_map
SET rule = 'stays',
    note = 'immutable money history; the fulfillment follows the kept profile through its cart_id'
WHERE table_name = 'cart_fulfillments' AND column_name = 'exhibitor_id';

UPDATE private.person_merge_column_map
SET rule = 'stays',
    note = 'immutable message history; chat and support stay with the sign-in that wrote them'
WHERE (table_name, column_name) IN (('show_messages', 'sender_id'),
                                    ('show_message_threads', 'participant_id'),
                                    ('support_ticket_messages', 'sender_id'),
                                    ('support_tickets', 'owner_id'));

DO $$
BEGIN
  IF (SELECT count(*) FROM private.person_merge_column_map
      WHERE rule = 'stays'
        AND (table_name, column_name) IN (('cart_fulfillments', 'exhibitor_id'),
                                          ('show_messages', 'sender_id'),
                                          ('show_message_threads', 'participant_id'),
                                          ('support_ticket_messages', 'sender_id'),
                                          ('support_tickets', 'owner_id'))) <> 5 THEN
    RAISE EXCEPTION 'a column this migration settles is missing from the merge column map';
  END IF;
END;
$$;

-- ============================================================================
-- Blocks: the same list, plus two enrollments in one show
-- ============================================================================

CREATE OR REPLACE FUNCTION private.person_merge_blocks(p_kept uuid, p_merged uuid, p_actor uuid)
RETURNS TABLE (code text, message text, fix text)
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $$
DECLARE
  v_kept public.people%ROWTYPE;
  v_merged public.people%ROWTYPE;
  v_ids uuid[];
  v_entry_ids uuid[];
  v_profile_ids uuid[];
  v_list text;
  v_count integer;
  v_si record;
  v_map record;
  v_source uuid;
  v_target uuid;
  v_index record;
  v_match text;
BEGIN
  IF p_kept IS NULL OR p_merged IS NULL OR p_kept = p_merged THEN
    RETURN QUERY SELECT 'same_record'::text,
      'Pick two different records.'::text,
      'Choose the other record for this person.'::text;
    RETURN;
  END IF;

  SELECT * INTO v_kept FROM public.people WHERE id = p_kept;
  SELECT * INTO v_merged FROM public.people WHERE id = p_merged;
  IF v_kept.id IS NULL OR v_merged.id IS NULL THEN
    RETURN QUERY SELECT 'missing'::text,
      'One of these records no longer exists.'::text,
      'Reload the page and pick the records again.'::text;
    RETURN;
  END IF;

  v_ids := ARRAY[p_kept, p_merged];

  -- A merge chain, then any other removed record.
  IF v_kept.merged_into_id IS NOT NULL OR v_merged.merged_into_id IS NOT NULL THEN
    RETURN QUERY SELECT 'merge_chain'::text,
      'One of these records was already merged into another record.'::text,
      'Merge into the record it was merged into instead.'::text;
  ELSIF v_kept.deleted_at IS NOT NULL OR v_merged.deleted_at IS NOT NULL THEN
    RETURN QUERY SELECT 'removed'::text,
      'One of these records is removed.'::text,
      'Restore it first, or leave it removed.'::text;
  END IF;

  IF p_actor = ANY (v_ids) THEN
    RETURN QUERY SELECT 'own_record'::text,
      'One of these records is your own.'::text,
      'Ask another site admin to do this merge.'::text;
  END IF;

  IF EXISTS (SELECT 1 FROM private.person_merge_unmapped_columns()) THEN
    RETURN QUERY SELECT 'unmapped_columns'::text,
      'The database has a person column with no merge rule.'::text,
      'A developer must add it to the merge column map before any merge can run.'::text;
  END IF;

  SELECT array_agg(DISTINCT x) INTO v_entry_ids
  FROM (
    SELECT private.person_merge_entry_ids(p_kept) AS x
    UNION ALL
    SELECT private.person_merge_entry_ids(p_merged)
  ) s;
  v_entry_ids := coalesce(v_entry_ids, ARRAY[]::uuid[]);

  SELECT array_agg(ep.id) INTO v_profile_ids
  FROM public.exhibitor_profiles ep
  WHERE ep.person_id = ANY (v_ids)
     OR ep.auth_user_id IN (v_kept.auth_user_id, v_merged.auth_user_id);
  v_profile_ids := coalesce(v_profile_ids, ARRAY[]::uuid[]);

  -- Money in flight.
  SELECT string_agg(reason, '; ' ORDER BY reason) INTO v_list
  FROM (
    SELECT format('%s open cart%s', count(*), CASE WHEN count(*) = 1 THEN '' ELSE 's' END) AS reason
    FROM public.entry_carts c
    WHERE c.status IN ('active', 'fulfilling', 'refund_pending')
      AND (
        c.exhibitor_id = ANY (v_profile_ids)
        -- Someone else's cart that names either record as a handler: the
        -- merge re-points entry_cart_items.handler_id under that checkout.
        OR EXISTS (SELECT 1 FROM public.entry_cart_items i
                   WHERE i.cart_id = c.id AND i.handler_id = ANY (v_ids))
      )
    HAVING count(*) > 0
    UNION ALL
    SELECT format('%s unpaid payment link%s', count(*), CASE WHEN count(*) = 1 THEN '' ELSE 's' END)
    FROM public.entry_payment_links l
    WHERE l.status = 'open'
      AND l.entry_ids && v_entry_ids
    HAVING count(*) > 0
    UNION ALL
    SELECT format('%s open refund request%s', count(*), CASE WHEN count(*) = 1 THEN '' ELSE 's' END)
    FROM public.refund_requests r
    WHERE r.status IN ('pending', 'awaiting_stripe', 'failed')
      AND (
        r.cart_id IN (SELECT c.id FROM public.entry_carts c WHERE c.exhibitor_id = ANY (v_profile_ids))
        OR r.entry_payment_link_id IN (
          SELECT l.id FROM public.entry_payment_links l WHERE l.entry_ids && v_entry_ids
        )
        OR r.stripe_payment_intent_id IN (
          SELECT e.stripe_payment_intent_id FROM public.entries e
          WHERE e.id = ANY (v_entry_ids) AND e.stripe_payment_intent_id IS NOT NULL
        )
      )
    HAVING count(*) > 0
    UNION ALL
    SELECT format('%s entr%s waiting for payment', count(*), CASE WHEN count(*) = 1 THEN 'y' ELSE 'ies' END)
    FROM public.entries e
    WHERE e.id = ANY (v_entry_ids)
      AND e.payment_status = 'pending'
      AND e.entry_status NOT IN ('withdrawn', 'not_accepted', 'moved')
    HAVING count(*) > 0
  ) m;
  IF v_list IS NOT NULL THEN
    RETURN QUERY SELECT 'money_in_flight'::text,
      format('Money is still moving: %s.', v_list),
      'Finish or cancel each payment or refund first.'::text;
  END IF;

  -- A show running today or tomorrow [D4].
  SELECT string_agg(DISTINCT s.name, ', '), count(DISTINCT s.id) INTO v_list, v_count
  FROM public.shows s
  WHERE s.deleted_at IS NULL
    -- Show dates are calendar days stored as midnight UTC, and the show runs
    -- in its own time zone. Compare calendar days with a day's slack each
    -- side, so "today or tomorrow" holds wherever the show is (D4).
    AND s.start_date::date <= (now() AT TIME ZONE 'UTC')::date + 2
    AND s.end_date::date >= (now() AT TIME ZONE 'UTC')::date - 1
    AND (
      EXISTS (SELECT 1 FROM public.entries e WHERE e.show_id = s.id AND e.id = ANY (v_entry_ids))
      OR EXISTS (SELECT 1 FROM public.judge_assignments ja
                 WHERE ja.show_id = s.id AND ja.person_id = ANY (v_ids)
                   AND ja.status IN ('invited', 'confirmed'))
      OR EXISTS (SELECT 1 FROM public.show_officials so WHERE so.show_id = s.id AND so.person_id = ANY (v_ids))
      OR EXISTS (SELECT 1 FROM public.show_committee_members sc WHERE sc.show_id = s.id AND sc.person_id = ANY (v_ids))
      OR EXISTS (SELECT 1 FROM public.volunteers v WHERE v.show_id = s.id AND v.person_id = ANY (v_ids))
      OR EXISTS (SELECT 1 FROM public.show_passcodes sp WHERE sp.show_id = s.id AND sp.person_id = ANY (v_ids))
      OR EXISTS (SELECT 1 FROM public.user_roles ur
                 WHERE ur.show_id = s.id AND ur.user_id = ANY (v_ids) AND ur.is_active)
    );
  IF v_count > 0 THEN
    RETURN QUERY SELECT 'show_under_way'::text,
      format('This person is in %s running today or tomorrow: %s.',
             CASE WHEN v_count = 1 THEN 'a show' ELSE v_count || ' shows' END, v_list),
      'Merge after the show is over. Devices at the show hold these records offline.'::text;
  END IF;

  -- Judging her own entry once the two records are one person.
  SELECT string_agg(DISTINCT format('%s, %s', s.name, cl.name), '; ') INTO v_list
  FROM public.judge_assignments ja
  JOIN public.classes cl
    ON cl.deleted_at IS NULL
   AND (cl.id = ja.class_id OR (ja.class_id IS NULL AND cl.trial_id = ja.trial_id))
  JOIN public.trials t ON t.id = cl.trial_id
  JOIN public.shows s ON s.id = t.show_id
  JOIN public.entries e ON e.class_id = cl.id AND e.id = ANY (v_entry_ids)
  WHERE ja.person_id = ANY (v_ids)
    AND ja.status IN ('invited', 'confirmed')
    AND e.entry_status NOT IN ('withdrawn', 'not_accepted', 'moved', 'scratched');
  IF v_list IS NOT NULL THEN
    RETURN QUERY SELECT 'judging_own_entry'::text,
      format('After the merge this person would judge a class their own dog is entered in: %s.', v_list),
      'Change the judge or the entry first.'::text;
  END IF;

  -- Both records enrolled in the same show (MYK9-2885). An enrollment carries the show's
  -- payments (show_payments, stripe_orders), so two cannot be folded into one without moving
  -- money between them. A person adjusts them by hand first.
  SELECT string_agg(DISTINCT s.name, ', ') INTO v_list
  FROM public.enrollments a
  JOIN public.enrollments b ON b.show_id = a.show_id
  JOIN public.shows s ON s.id = a.show_id
  WHERE a.handler_id = p_kept AND b.handler_id = p_merged;
  IF v_list IS NOT NULL THEN
    RETURN QUERY SELECT 'two_enrollments'::text,
      format('Both records are enrolled in the same show: %s. Each enrollment holds its own payments.', v_list),
      'Ask the show secretary to move the entries onto one enrollment first.'::text;
  END IF;

  -- A duplicate other rows depend on (MYK9-2885). The merge retires a row the kept record
  -- already has a twin of, but never one that other rows point at (its dependents would go
  -- with it or lose their link). This is the one place that rule lives: the preview shows it
  -- and person_merge_run refuses on it. Twins are matched on each plain-column unique index
  -- that holds the person column, as the preview counts collisions.
  SELECT * INTO v_si FROM private.person_merge_sign_ins(p_kept, p_merged);
  FOR v_map IN
    SELECT m.table_name, m.column_name, m.refers_to
    FROM private.person_merge_column_map m
    WHERE m.rule = 'dedupes'
      AND m.table_name NOT IN ('user_roles', 'user_milestones')
      AND to_regclass(format('public.%I', m.table_name)) IS NOT NULL
      AND EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c
                  WHERE c.contype = 'f' AND c.confrelid = format('public.%I', m.table_name)::regclass)
    ORDER BY m.table_name, m.column_name
  LOOP
    v_source := CASE v_map.refers_to
      WHEN 'person' THEN p_merged
      WHEN 'sign_in' THEN v_si.other_auth_user_id
      WHEN 'exhibitor_profile' THEN v_si.other_profile_id
    END;
    v_target := CASE v_map.refers_to
      WHEN 'person' THEN p_kept
      WHEN 'sign_in' THEN v_si.kept_auth_user_id
      WHEN 'exhibitor_profile' THEN v_si.kept_profile_id
    END;
    CONTINUE WHEN v_source IS NULL OR v_target IS NULL OR v_source = v_target;
    v_count := 0;
    FOR v_index IN
      SELECT array_agg(a.attname::text ORDER BY a.attname) AS key_cols,
             coalesce(pg_catalog.pg_get_expr(i.indpred, i.indrelid), 'true') AS pred
      FROM pg_catalog.pg_index i
      JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
      WHERE i.indrelid = format('public.%I', v_map.table_name)::regclass
        AND i.indisunique
        AND 0 <> ALL (i.indkey)
        AND EXISTS (SELECT 1 FROM pg_catalog.pg_attribute c
                    WHERE c.attrelid = i.indrelid AND c.attnum = ANY (i.indkey)
                      AND c.attname = v_map.column_name)
      GROUP BY i.indexrelid, pg_catalog.pg_get_expr(i.indpred, i.indrelid)
    LOOP
      SELECT coalesce(string_agg(format('k.%1$I IS NOT DISTINCT FROM m.%1$I', col), ' AND '), 'true')
        INTO v_match
      FROM unnest(v_index.key_cols) AS col
      WHERE col <> v_map.column_name;
      -- Only rows inside a partial index's predicate can collide on it (a sent email job does
      -- not clash with an unsent one), so both sides are filtered by it. Unlike the preview's
      -- "up to" count, a block must not fire on rows that could never collide.
      EXECUTE format(
        'SELECT count(*) FROM (SELECT * FROM public.%1$I WHERE %4$s) m WHERE m.%2$I = $1 AND EXISTS ('
        || 'SELECT 1 FROM (SELECT * FROM public.%1$I WHERE %4$s) k WHERE k.%2$I = $2 AND %3$s)',
        v_map.table_name, v_map.column_name, v_match, v_index.pred)
        INTO v_count USING v_source, v_target;
      EXIT WHEN v_count > 0;
    END LOOP;
    IF v_count > 0 THEN
      RETURN QUERY SELECT 'shared_' || v_map.table_name,
        format('Both records have a %s row for the same thing, and other records depend on it.',
               replace(v_map.table_name, '_', ' ')),
        'Remove one of the two by hand first.'::text;
    END IF;
  END LOOP;

  -- The same dog entered twice in one class (plan: "unless it is the same dog record") cannot
  -- exist: entries_dog_class_unique_idx already allows one live entry per dog and class,
  -- whoever handles it. Two different dogs in one class is a warning in the preview.
END;
$$;

REVOKE ALL ON FUNCTION private.person_merge_blocks(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.person_merge_blocks(uuid, uuid, uuid) TO service_role;
-- ============================================================================
-- Primary keys, for logging and finding a row again
-- ============================================================================

-- json_expr builds the key of row "t" as jsonb; where_expr finds that row from a jsonb key
-- passed as parameter $<p_param>.
CREATE FUNCTION private.person_merge_pk(p_table text, p_param integer)
RETURNS TABLE (json_expr text, where_expr text)
LANGUAGE sql
STABLE
SET search_path TO ''
AS $$
  SELECT
    'jsonb_build_object(' || string_agg(format('%L, t.%I', a.attname, a.attname), ', ' ORDER BY k.n) || ')',
    string_agg(format('t.%I = ($%s ->> %L)::%s', a.attname, p_param, a.attname,
                      format_type(a.atttypid, a.atttypmod)), ' AND ' ORDER BY k.n)
  FROM pg_index i
  CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, n)
  JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
  WHERE i.indrelid = to_regclass(p_table)
    AND i.indisprimary
  HAVING count(*) > 0;
$$;

REVOKE ALL ON FUNCTION private.person_merge_pk(text, integer) FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- The merge
-- ============================================================================

CREATE FUNCTION public.person_merge_run(
  p_kept_person_id uuid,
  p_merged_person_id uuid,
  p_actor_person_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_kept public.people%ROWTYPE;
  v_merged public.people%ROWTYPE;
  v_actor public.people%ROWTYPE;
  v_si record;
  v_blocks jsonb;
  v_merge_id uuid;
  v_seq integer := 0;
  v_map record;
  v_source uuid;
  v_target uuid;
  v_pk record;
  v_extra text;
  v_bump text;
  v_row record;
  v_key jsonb;
  v_after jsonb;
  v_hit record;
  v_counts jsonb := '{}'::jsonb;
  v_moved integer;
  v_field text;
  v_kept_val text;
  v_merged_val text;
  v_old jsonb;
  v_kept_sign_in_email text;
  v_other_sign_in_email text;
  v_log record;
  v_hash text;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_inserted boolean;
BEGIN
  IF NOT coalesce((SELECT ps.person_merge_enabled FROM public.platform_settings ps WHERE ps.id), false) THEN
    RAISE EXCEPTION 'Merging is switched off.' USING ERRCODE = 'P0001', HINT = 'merge_switched_off';
  END IF;
  IF char_length(v_reason) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'Say why these records are being merged.' USING ERRCODE = '22023', HINT = 'reason_required';
  END IF;

  -- The actor is a live site admin (the edge function checked too).
  SELECT * INTO v_actor FROM public.people WHERE id = p_actor_person_id AND deleted_at IS NULL;
  IF v_actor.id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = v_actor.id AND r.name = 'site_admin'
      AND ur.is_active AND (ur.expires_at IS NULL OR ur.expires_at > now())
  ) THEN
    RAISE EXCEPTION 'Only a site admin can merge people.' USING ERRCODE = '42501';
  END IF;

  -- Lock both records, in a fixed order, so two merges or a merge and an edit cannot interleave.
  PERFORM 1 FROM public.people p
  WHERE p.id IN (p_kept_person_id, p_merged_person_id)
  ORDER BY p.id
  FOR UPDATE;

  SELECT coalesce(jsonb_agg(jsonb_build_object('code', b.code, 'message', b.message, 'fix', b.fix)), '[]'::jsonb)
    INTO v_blocks
  FROM private.person_merge_blocks(p_kept_person_id, p_merged_person_id, v_actor.id) b;
  IF jsonb_array_length(v_blocks) > 0 THEN
    RAISE EXCEPTION '%', v_blocks -> 0 ->> 'message'
      USING ERRCODE = 'P0001', HINT = 'merge_blocked', DETAIL = v_blocks::text;
  END IF;

  SELECT * INTO v_kept FROM public.people WHERE id = p_kept_person_id;
  SELECT * INTO v_merged FROM public.people WHERE id = p_merged_person_id;
  SELECT * INTO v_si FROM private.person_merge_sign_ins(v_kept.id, v_merged.id);
  SELECT u.email INTO v_kept_sign_in_email FROM auth.users u WHERE u.id = v_si.kept_auth_user_id;
  SELECT u.email INTO v_other_sign_in_email FROM auth.users u WHERE u.id = v_si.other_auth_user_id;

  INSERT INTO public.person_merges (kept_person_id, merged_person_id, kept_auth_user_id,
                                    other_auth_user_id, merged_by_person_id, reason)
  VALUES (v_kept.id, v_merged.id, v_si.kept_auth_user_id, v_si.other_auth_user_id, v_actor.id, v_reason)
  RETURNING id INTO v_merge_id;

  -- --------------------------------------------------------------------------
  -- Every mapped column: person columns first, so a sign-in column can skip the rows
  -- whose person stayed behind.
  -- --------------------------------------------------------------------------
  FOR v_map IN
    SELECT m.table_name, m.column_name, m.refers_to, m.rule
    FROM private.person_merge_column_map m
    WHERE m.rule IN ('moves', 'dedupes')
    ORDER BY CASE m.refers_to WHEN 'person' THEN 1 WHEN 'exhibitor_profile' THEN 2 ELSE 3 END,
             m.table_name, m.column_name
  LOOP
    v_source := CASE v_map.refers_to
      WHEN 'person' THEN v_merged.id
      WHEN 'sign_in' THEN v_si.other_auth_user_id
      WHEN 'exhibitor_profile' THEN v_si.other_profile_id
    END;
    v_target := CASE v_map.refers_to
      WHEN 'person' THEN v_kept.id
      WHEN 'sign_in' THEN v_si.kept_auth_user_id
      WHEN 'exhibitor_profile' THEN v_si.kept_profile_id
    END;
    CONTINUE WHEN v_source IS NULL OR v_target IS NULL OR v_source = v_target;

    SELECT * INTO v_pk FROM private.person_merge_pk('public.' || v_map.table_name, 2);
    IF v_pk.json_expr IS NULL THEN
      RAISE EXCEPTION 'public.% has no primary key to log a merge against', v_map.table_name;
    END IF;

    -- A sign-in column does not follow a row whose person column stayed with the merged record.
    SELECT coalesce(string_agg(format(' AND t.%I IS DISTINCT FROM %L::uuid', p.column_name, v_merged.id), ''), '')
      INTO v_extra
    FROM private.person_merge_column_map p
    WHERE v_map.refers_to = 'sign_in'
      AND p.table_name = v_map.table_name
      AND p.refers_to = 'person'
      AND p.rule IN ('moves', 'dedupes');

    v_bump := CASE WHEN EXISTS (
      SELECT 1 FROM pg_attribute a
      WHERE a.attrelid = ('public.' || v_map.table_name)::regclass
        AND a.attname = 'updated_at' AND NOT a.attisdropped
    ) AND v_map.column_name <> 'updated_at' THEN ', updated_at = now()' ELSE '' END;

    v_moved := 0;
    FOR v_row IN EXECUTE format('SELECT %s AS k, to_jsonb(t.*) AS j FROM public.%I t WHERE t.%I = $1%s',
                                v_pk.json_expr, v_map.table_name, v_map.column_name, v_extra)
                 USING v_source
    LOOP
      v_key := v_row.k;

      -- user_roles: the unique key treats NULL club and show as different, so find the kept
      -- record's equal grant by hand. The active grant is the one kept.
      IF v_map.table_name = 'user_roles' AND v_map.column_name = 'user_id' THEN
        SELECT k.* INTO v_hit FROM public.user_roles k
        WHERE k.user_id = v_kept.id
          AND k.role_id = (v_row.j ->> 'role_id')::uuid
          AND k.club_id IS NOT DISTINCT FROM (v_row.j ->> 'club_id')::uuid
          AND k.show_id IS NOT DISTINCT FROM (v_row.j ->> 'show_id')::uuid
        ORDER BY (k.is_active AND (k.expires_at IS NULL OR k.expires_at > now())) DESC
        LIMIT 1;
        IF v_hit.id IS NOT NULL THEN
          IF (v_row.j ->> 'is_active')::boolean
             AND ((v_row.j ->> 'expires_at') IS NULL OR (v_row.j ->> 'expires_at')::timestamptz > now())
             AND NOT (v_hit.is_active AND (v_hit.expires_at IS NULL OR v_hit.expires_at > now())) THEN
            UPDATE public.user_roles SET is_active = true, expires_at = (v_row.j ->> 'expires_at')::timestamptz
            WHERE id = v_hit.id;
            v_seq := v_seq + 1;
            INSERT INTO public.person_merge_moves (merge_id, seq, table_name, row_id, column_name, action,
                                                   old_value, new_value, row_hash, detail)
            VALUES (v_merge_id, v_seq, 'user_roles', jsonb_build_object('id', v_hit.id)::text, 'is_active', 'fill',
                    v_hit.is_active::text, 'true', md5(''),
                    jsonb_build_object('old_row', to_jsonb(v_hit), 'from_row', v_key));
            INSERT INTO public.permission_audit_log (user_id, action, target_type, target_id, old_value, new_value)
            VALUES (v_kept.id, 'person_merge_role_turned_on', 'user_role', v_hit.id,
                    jsonb_build_object('is_active', v_hit.is_active, 'merge_id', v_merge_id),
                    jsonb_build_object('is_active', true, 'merge_id', v_merge_id));
          END IF;
          -- The merged record's equal grant is switched off, so nothing counts it twice.
          UPDATE public.user_roles SET is_active = false WHERE id = (v_row.j ->> 'id')::uuid AND is_active;
          v_seq := v_seq + 1;
          INSERT INTO public.person_merge_moves (merge_id, seq, table_name, row_id, column_name, action,
                                                 old_value, new_value, row_hash, detail)
          VALUES (v_merge_id, v_seq, 'user_roles', v_key::text, 'user_id', 'dedupe',
                  v_source::text, 'deactivated', md5(''),
                  jsonb_build_object('kept_row', jsonb_build_object('id', v_hit.id), 'old_row', v_row.j));
          IF (v_row.j ->> 'is_active')::boolean THEN
            INSERT INTO public.permission_audit_log (user_id, action, target_type, target_id, old_value, new_value)
            VALUES (v_merged.id, 'person_merge_role_deactivated', 'user_role', (v_row.j ->> 'id')::uuid,
                    jsonb_build_object('is_active', true, 'merge_id', v_merge_id),
                    jsonb_build_object('is_active', false, 'merge_id', v_merge_id));
          END IF;
          CONTINUE;
        END IF;
      END IF;

      BEGIN
        EXECUTE format('UPDATE public.%I t SET %I = $1%s WHERE %s RETURNING to_jsonb(t.*)',
                       v_map.table_name, v_map.column_name, v_bump, v_pk.where_expr)
          INTO v_after USING v_target, v_key;
        -- The key may hold the moved column (user_milestones): log the key the row has now.
        EXECUTE format('SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1) t',
                       v_pk.json_expr, v_map.table_name)
          INTO v_key USING v_after;
        v_seq := v_seq + 1;
        v_moved := v_moved + 1;
        INSERT INTO public.person_merge_moves (merge_id, seq, table_name, row_id, column_name, action,
                                               old_value, new_value, row_hash)
        VALUES (v_merge_id, v_seq, v_map.table_name, v_key::text, v_map.column_name, 'move',
                v_source::text, v_target::text, md5(''));
        IF v_map.table_name = 'user_roles' AND v_map.column_name = 'user_id' THEN
          INSERT INTO public.permission_audit_log (user_id, action, target_type, target_id, old_value, new_value)
          VALUES (v_kept.id, 'person_merge_role_moved', 'user_role', (v_key ->> 'id')::uuid,
                  jsonb_build_object('user_id', v_source, 'merge_id', v_merge_id),
                  jsonb_build_object('user_id', v_target, 'merge_id', v_merge_id));
        END IF;
      EXCEPTION WHEN unique_violation THEN
        IF v_map.rule = 'moves' THEN
          RAISE;
        END IF;

        IF v_map.table_name = 'user_milestones' THEN
          -- One row per milestone: the earliest achievement, dismissed if either was.
          SELECT to_jsonb(k.*) INTO v_old FROM public.user_milestones k
          WHERE k.user_id = v_target AND k.milestone_key = v_row.j ->> 'milestone_key';
          UPDATE public.user_milestones k
          SET achieved_at = least(k.achieved_at, (v_row.j ->> 'achieved_at')::timestamptz),
              tip_dismissed = k.tip_dismissed OR (v_row.j ->> 'tip_dismissed')::boolean
          WHERE k.user_id = v_target AND k.milestone_key = v_row.j ->> 'milestone_key';
          v_seq := v_seq + 1;
          INSERT INTO public.person_merge_moves (merge_id, seq, table_name, row_id, column_name, action,
                                                 old_value, new_value, row_hash, detail)
          VALUES (v_merge_id, v_seq, 'user_milestones',
                  jsonb_build_object('milestone_key', v_row.j ->> 'milestone_key', 'user_id', v_target)::text,
                  NULL, 'fill', NULL, NULL, md5(''), jsonb_build_object('old', v_old));
        END IF;

        -- The merged record's row is retired, so nothing counts the person twice: removed, with
        -- the whole row logged for undo. A row other rows depend on is never removed (its
        -- dependents would go with it or lose their link): the merge stops instead.
        IF EXISTS (SELECT 1 FROM pg_constraint c
                   WHERE c.contype = 'f' AND c.confrelid = ('public.' || v_map.table_name)::regclass) THEN
          RAISE EXCEPTION 'Both records have a % row for the same thing, and other records depend on it.',
                          replace(v_map.table_name, '_', ' ')
            USING ERRCODE = 'P0001', HINT = 'merge_blocked',
                  DETAIL = jsonb_build_array(jsonb_build_object(
                    'code', 'shared_' || v_map.table_name,
                    'message', format('Both records have a %s row for the same thing.', replace(v_map.table_name, '_', ' ')),
                    'fix', 'Remove one of the two by hand first.'))::text;
        END IF;
        EXECUTE format('DELETE FROM public.%I t WHERE %s', v_map.table_name, v_pk.where_expr) USING NULL::uuid, v_key;
        v_seq := v_seq + 1;
        INSERT INTO public.person_merge_moves (merge_id, seq, table_name, row_id, column_name, action,
                                               old_value, new_value, row_hash, detail)
        VALUES (v_merge_id, v_seq, v_map.table_name, v_key::text, v_map.column_name, 'dedupe',
                v_source::text, 'deleted', md5(''), jsonb_build_object('old_row', v_row.j));
      END;
    END LOOP;

    IF v_moved > 0 THEN
      v_counts := v_counts || jsonb_build_object(v_map.table_name || '.' || v_map.column_name, v_moved);
    END IF;
  END LOOP;

  -- --------------------------------------------------------------------------
  -- Blank contact fields on the kept record, filled from the merged record.
  -- --------------------------------------------------------------------------
  FOREACH v_field IN ARRAY ARRAY['phone', 'street_address', 'city', 'state', 'zip_code', 'country',
                                  'bio', 'profile_image', 'judge_affiliation'] LOOP
    EXECUTE format('SELECT nullif(btrim(($1).%1$I::text), ''''), nullif(btrim(($2).%1$I::text), '''')', v_field)
      INTO v_kept_val, v_merged_val USING v_kept, v_merged;
    IF v_kept_val IS NULL AND v_merged_val IS NOT NULL THEN
      EXECUTE format('UPDATE public.people SET %1$I = $2.%1$I WHERE id = $1', v_field)
        USING v_kept.id, v_merged;
      v_seq := v_seq + 1;
      INSERT INTO public.person_merge_moves (merge_id, seq, table_name, row_id, column_name, action,
                                             old_value, new_value, row_hash)
      VALUES (v_merge_id, v_seq, 'people', jsonb_build_object('id', v_kept.id)::text, v_field, 'fill',
              v_kept_val, v_merged_val, md5(''));
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM public.people_private pp WHERE pp.person_id = v_kept.id AND pp.date_of_birth IS NOT NULL)
     AND EXISTS (SELECT 1 FROM public.people_private pp WHERE pp.person_id = v_merged.id AND pp.date_of_birth IS NOT NULL) THEN
    INSERT INTO public.people_private (person_id, date_of_birth)
    SELECT v_kept.id, pp.date_of_birth FROM public.people_private pp WHERE pp.person_id = v_merged.id
    ON CONFLICT (person_id) DO UPDATE SET date_of_birth = EXCLUDED.date_of_birth
    RETURNING (xmax = 0) INTO v_inserted;
    v_seq := v_seq + 1;
    INSERT INTO public.person_merge_moves (merge_id, seq, table_name, row_id, column_name, action,
                                           old_value, new_value, row_hash, detail)
    VALUES (v_merge_id, v_seq, 'people_private', jsonb_build_object('person_id', v_kept.id)::text,
            'date_of_birth', 'fill', NULL, 'on file', md5(''),
            jsonb_build_object('inserted', v_inserted));
  END IF;

  -- --------------------------------------------------------------------------
  -- Exhibitor profiles: blank fields on the kept profile, filled from the other profile.
  -- --------------------------------------------------------------------------
  IF v_si.kept_profile_id IS NOT NULL AND v_si.other_profile_id IS NOT NULL THEN
    SELECT to_jsonb(ep.*) INTO v_old FROM public.exhibitor_profiles ep WHERE ep.id = v_si.kept_profile_id;
    UPDATE public.exhibitor_profiles k
    SET default_handler_id = coalesce(k.default_handler_id, o.default_handler_id),
        onboarding_completed_at = coalesce(k.onboarding_completed_at, o.onboarding_completed_at),
        onboarded_roles = ARRAY(SELECT DISTINCT r FROM unnest(k.onboarded_roles || o.onboarded_roles) r ORDER BY r),
        updated_at = now()
    FROM public.exhibitor_profiles o
    WHERE k.id = v_si.kept_profile_id AND o.id = v_si.other_profile_id
      AND (k.default_handler_id IS NULL AND o.default_handler_id IS NOT NULL
           OR k.onboarding_completed_at IS NULL AND o.onboarding_completed_at IS NOT NULL
           OR NOT (o.onboarded_roles <@ k.onboarded_roles));
    IF FOUND THEN
      v_seq := v_seq + 1;
      INSERT INTO public.person_merge_moves (merge_id, seq, table_name, row_id, column_name, action,
                                             old_value, new_value, row_hash, detail)
      VALUES (v_merge_id, v_seq, 'exhibitor_profiles', jsonb_build_object('id', v_si.kept_profile_id)::text,
              NULL, 'fill', NULL, NULL, md5(''), jsonb_build_object('old', v_old));
    END IF;
  END IF;

  -- --------------------------------------------------------------------------
  -- Sign-in [D2].
  -- --------------------------------------------------------------------------
  IF v_kept.auth_user_id IS NULL AND v_merged.auth_user_id IS NOT NULL THEN
    -- The kept record is contact-only: the merged record's sign-in moves to it, with its email
    -- (people.email must match the sign-in) and its exhibitor profile.
    UPDATE public.people SET auth_user_id = NULL WHERE id = v_merged.id;
    v_seq := v_seq + 1;
    INSERT INTO public.person_merge_moves (merge_id, seq, table_name, row_id, column_name, action,
                                           old_value, new_value, row_hash)
    VALUES (v_merge_id, v_seq, 'people', jsonb_build_object('id', v_merged.id)::text, 'auth_user_id', 'sign_in',
            v_merged.auth_user_id::text, NULL, md5(''));

    -- The merged record is retired before the kept record takes its email (unique among live rows).
    UPDATE public.people SET deleted_at = now(), deleted_by = v_actor.auth_user_id, merged_into_id = v_kept.id
    WHERE id = v_merged.id;

    UPDATE public.people SET auth_user_id = v_merged.auth_user_id, email = v_kept_sign_in_email
    WHERE id = v_kept.id;
    v_seq := v_seq + 1;
    INSERT INTO public.person_merge_moves (merge_id, seq, table_name, row_id, column_name, action,
                                           old_value, new_value, row_hash, detail)
    VALUES (v_merge_id, v_seq, 'people', jsonb_build_object('id', v_kept.id)::text, 'auth_user_id', 'sign_in',
            NULL, v_merged.auth_user_id::text, md5(''), jsonb_build_object('old_email', v_kept.email));
  END IF;

  IF v_si.kept_profile_id IS NOT NULL THEN
    SELECT to_jsonb(ep.*) INTO v_old FROM public.exhibitor_profiles ep WHERE ep.id = v_si.kept_profile_id;
    IF (v_old ->> 'person_id')::uuid IS DISTINCT FROM v_kept.id
       OR (v_old ->> 'auth_user_id')::uuid IS DISTINCT FROM v_si.kept_auth_user_id THEN
      -- The profile came with the merged record's sign-in, or the kept sign-in had none.
      UPDATE public.exhibitor_profiles
      SET person_id = v_kept.id, auth_user_id = v_si.kept_auth_user_id, updated_at = now()
      WHERE id = v_si.kept_profile_id;
      v_seq := v_seq + 1;
      INSERT INTO public.person_merge_moves (merge_id, seq, table_name, row_id, column_name, action,
                                             old_value, new_value, row_hash, detail)
      VALUES (v_merge_id, v_seq, 'exhibitor_profiles', jsonb_build_object('id', v_si.kept_profile_id)::text,
              'person_id', 'sign_in', v_old ->> 'person_id', v_kept.id::text, md5(''),
              jsonb_build_object('old_auth_user_id', v_old ->> 'auth_user_id'));
    END IF;
  END IF;

  IF v_si.other_auth_user_id IS NOT NULL THEN
    -- Both records had a sign-in: the other one is turned off, not deleted, and signed out.
    SELECT to_jsonb(u.banned_until) INTO v_old FROM auth.users u WHERE u.id = v_si.other_auth_user_id;
    UPDATE auth.users SET banned_until = now() + interval '100 years' WHERE id = v_si.other_auth_user_id;
    DELETE FROM auth.sessions WHERE user_id = v_si.other_auth_user_id;
    v_seq := v_seq + 1;
    INSERT INTO public.person_merge_moves (merge_id, seq, table_name, row_id, column_name, action,
                                           old_value, new_value, row_hash)
    VALUES (v_merge_id, v_seq, 'auth.users', jsonb_build_object('id', v_si.other_auth_user_id)::text,
            'banned_until', 'sign_in', v_old #>> '{}', 'banned', md5(''));
  END IF;

  -- The merged record is retired (soft-deleted, pointing at the kept record).
  UPDATE public.people SET deleted_at = now(), deleted_by = v_actor.auth_user_id, merged_into_id = v_kept.id
  WHERE id = v_merged.id AND merged_into_id IS NULL;
  UPDATE public.people SET updated_at = now() WHERE id = v_kept.id;

  -- --------------------------------------------------------------------------
  -- Each logged row's hash, taken now that the merge is done with it (phase 4's undo puts a
  -- row back only while it still matches).
  -- --------------------------------------------------------------------------
  FOR v_log IN
    SELECT DISTINCT mv.table_name, mv.row_id FROM public.person_merge_moves mv
    WHERE mv.merge_id = v_merge_id AND mv.table_name <> 'auth.users'
  LOOP
    SELECT * INTO v_pk FROM private.person_merge_pk(
      CASE WHEN v_log.table_name LIKE '%.%' THEN v_log.table_name ELSE 'public.' || v_log.table_name END, 1);
    EXECUTE format('SELECT md5(to_jsonb(t.*)::text) FROM public.%I t WHERE %s', v_log.table_name, v_pk.where_expr)
      INTO v_hash USING v_log.row_id::jsonb;
    UPDATE public.person_merge_moves mv SET row_hash = coalesce(v_hash, md5(''))
    WHERE mv.merge_id = v_merge_id AND mv.table_name = v_log.table_name AND mv.row_id = v_log.row_id;
  END LOOP;
  UPDATE public.person_merge_moves mv SET row_hash = md5(coalesce(mv.new_value, ''))
  WHERE mv.merge_id = v_merge_id AND mv.table_name = 'auth.users';

  UPDATE public.person_merges SET preview = jsonb_build_object('moved', v_counts, 'logged', v_seq)
  WHERE id = v_merge_id;

  INSERT INTO public.activity_log (action_type, description, actor_id, actor_name, metadata, record_type, record_id)
  VALUES ('updated',
          format('Merged %s into %s', btrim(concat_ws(' ', v_merged.first_name, v_merged.last_name)),
                 btrim(concat_ws(' ', v_kept.first_name, v_kept.last_name))),
          v_actor.auth_user_id, btrim(concat_ws(' ', v_actor.first_name, v_actor.last_name)),
          jsonb_build_object('event', 'person_merged', 'merge_id', v_merge_id,
                             'merged_person_id', v_merged.id, 'kept_person_id', v_kept.id),
          'person', v_kept.id);

  RETURN jsonb_build_object(
    'merge_id', v_merge_id,
    'kept_person_id', v_kept.id,
    'merged_person_id', v_merged.id,
    'kept_name', btrim(concat_ws(' ', v_kept.first_name, v_kept.last_name)),
    'kept_sign_in_email', v_kept_sign_in_email,
    'other_auth_user_id', v_si.other_auth_user_id,
    'moved', v_counts,
    -- Every address that belonged to either record gets the notice [D3].
    'notify_emails', (
      SELECT coalesce(jsonb_agg(DISTINCT lower(e)), '[]'::jsonb)
      FROM unnest(ARRAY[v_kept.email, v_merged.email, v_kept_sign_in_email, v_other_sign_in_email]) e
      WHERE nullif(btrim(e), '') IS NOT NULL
    )
  );
END;
$$;

COMMENT ON FUNCTION public.person_merge_run(uuid, uuid, uuid, text) IS
  'MYK9-2885: merge p_merged_person_id into p_kept_person_id. Service role only (admin-merge-people). Logged to person_merge_moves for undo.';

REVOKE ALL ON FUNCTION public.person_merge_run(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.person_merge_run(uuid, uuid, uuid, text) TO service_role;

COMMIT;
