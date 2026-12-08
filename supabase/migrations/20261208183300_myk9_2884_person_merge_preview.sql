-- MYK9-2884: merge two records for the same person, phase 2 of 5 (read-only preview).
--
-- Plan: docs/plan-merge-duplicate-people.md (MYK9-2560). Writes nothing.
--
-- private.person_merge_sign_ins(kept, merged): which sign-in and exhibitor profile survive
--   (plan: "Sign-in", "Exhibitor profiles"). The kept record's sign-in is kept; when it has
--   none, the merged record's sign-in moves to it. The other sign-in exists only when both
--   records have one.
-- private.person_merge_entry_ids(person): the live entries a person handles or whose dog they
--   own or co-own.
-- private.person_merge_blocks(kept, merged, actor): every reason a merge is refused, with its
--   fix (plan: "When a merge is refused"). Phase 3's merge calls the same function again inside
--   its transaction, so a stale preview cannot skip a block.
-- public.person_merge_preview(kept, merged): site admins only. What moves (counts per mapped
--   column, read from private.person_merge_column_map), what may collapse under a unique rule,
--   every role that changes hands, which blank contact fields are filled, warnings, blocks, and
--   the suggested kept record (the one whose sign-in was used most recently, or the only one with
--   a sign-in).
--
-- "A show running today or tomorrow" is read with a day of slack on each side, so a show in any
-- US time zone is caught: start_date before now() + 2 days and end_date after now() - 1 day.
--
-- Money: payouts and financial reports total by entry, cart and show, never by person
-- (financial_report_* and payout functions key on show_id / entry ids), so re-pointing a
-- person moves no money between shows or clubs. Phase 3's SQL test checks the totals.

BEGIN;

-- ============================================================================
-- Sign-ins and exhibitor profiles
-- ============================================================================

CREATE FUNCTION private.person_merge_sign_ins(p_kept uuid, p_merged uuid)
RETURNS TABLE (
  kept_auth_user_id uuid,
  other_auth_user_id uuid,
  kept_profile_id uuid,
  other_profile_id uuid
)
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $$
DECLARE
  v_kept_auth uuid;
  v_merged_auth uuid;
BEGIN
  SELECT p.auth_user_id INTO v_kept_auth FROM public.people p WHERE p.id = p_kept;
  SELECT p.auth_user_id INTO v_merged_auth FROM public.people p WHERE p.id = p_merged;

  kept_auth_user_id := coalesce(v_kept_auth, v_merged_auth);
  other_auth_user_id := CASE WHEN v_kept_auth IS NOT NULL THEN v_merged_auth END;

  SELECT ep.id INTO kept_profile_id
  FROM public.exhibitor_profiles ep
  WHERE ep.auth_user_id = kept_auth_user_id;

  IF other_auth_user_id IS NOT NULL THEN
    SELECT ep.id INTO other_profile_id
    FROM public.exhibitor_profiles ep
    WHERE ep.auth_user_id = other_auth_user_id;
  END IF;

  -- The kept sign-in never entered online: the other profile becomes the kept profile.
  IF kept_profile_id IS NULL AND other_profile_id IS NOT NULL THEN
    kept_profile_id := other_profile_id;
    other_profile_id := NULL;
  END IF;

  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION private.person_merge_sign_ins(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.person_merge_sign_ins(uuid, uuid) TO service_role;

-- ============================================================================
-- A person's entries
-- ============================================================================

CREATE FUNCTION private.person_merge_entry_ids(p_person uuid)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SET search_path TO ''
AS $$
  SELECT e.id
  FROM public.entries e
  WHERE e.deleted_at IS NULL
    AND e.handler_id = p_person
  UNION
  SELECT e.id
  FROM public.entries e
  JOIN public.dogs d ON d.id = e.dog_id
  WHERE e.deleted_at IS NULL
    AND (d.owner_id = p_person OR d.co_owner_id = p_person);
$$;

REVOKE ALL ON FUNCTION private.person_merge_entry_ids(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.person_merge_entry_ids(uuid) TO service_role;

-- ============================================================================
-- Blocks
-- ============================================================================

CREATE FUNCTION private.person_merge_blocks(p_kept uuid, p_merged uuid, p_actor uuid)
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

  -- The same dog entered twice in one class (plan: "unless it is the same dog record") cannot
  -- exist: entries_dog_class_unique_idx already allows one live entry per dog and class,
  -- whoever handles it. Two different dogs in one class is a warning in the preview.
END;
$$;

REVOKE ALL ON FUNCTION private.person_merge_blocks(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.person_merge_blocks(uuid, uuid, uuid) TO service_role;

-- ============================================================================
-- The preview
-- ============================================================================

CREATE FUNCTION public.person_merge_preview(p_kept_person_id uuid, p_merged_person_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_actor uuid;
  v_kept public.people%ROWTYPE;
  v_merged public.people%ROWTYPE;
  v_si record;
  v_map record;
  v_key_cols text[];
  v_match text;
  v_rows bigint;
  v_collisions bigint;
  v_target uuid;
  v_source uuid;
  v_moves jsonb := '[]'::jsonb;
  v_roles jsonb;
  v_fills jsonb := '[]'::jsonb;
  v_warnings jsonb := '[]'::jsonb;
  v_blocks jsonb;
  v_suggested uuid;
  v_kept_seen timestamptz;
  v_merged_seen timestamptz;
  v_field text;
  v_kept_val text;
  v_merged_val text;
  v_list text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_site_admin() THEN
    RAISE EXCEPTION 'Only a site admin can merge people.' USING ERRCODE = '42501';
  END IF;

  SELECT p.id INTO v_actor FROM public.people p
  WHERE p.auth_user_id = auth.uid() AND p.deleted_at IS NULL;

  SELECT * INTO v_kept FROM public.people WHERE id = p_kept_person_id;
  SELECT * INTO v_merged FROM public.people WHERE id = p_merged_person_id;

  SELECT coalesce(jsonb_agg(jsonb_build_object('code', b.code, 'message', b.message, 'fix', b.fix)), '[]'::jsonb)
    INTO v_blocks
  FROM private.person_merge_blocks(p_kept_person_id, p_merged_person_id, v_actor) b;

  -- Nothing more to show for a pair that cannot be read.
  IF v_kept.id IS NULL OR v_merged.id IS NULL OR v_kept.id = v_merged.id THEN
    RETURN jsonb_build_object('blocks', v_blocks, 'moves', '[]'::jsonb, 'roles', '[]'::jsonb,
                              'fills', '[]'::jsonb, 'warnings', '[]'::jsonb);
  END IF;

  SELECT * INTO v_si FROM private.person_merge_sign_ins(v_kept.id, v_merged.id);

  -- Suggested kept record: the most recently used sign-in, else the only one with a sign-in.
  SELECT u.last_sign_in_at INTO v_kept_seen FROM auth.users u WHERE u.id = v_kept.auth_user_id;
  SELECT u.last_sign_in_at INTO v_merged_seen FROM auth.users u WHERE u.id = v_merged.auth_user_id;
  v_suggested := CASE
    WHEN v_kept.auth_user_id IS NULL AND v_merged.auth_user_id IS NOT NULL THEN v_merged.id
    WHEN v_merged.auth_user_id IS NULL THEN v_kept.id
    WHEN coalesce(v_merged_seen, '-infinity') > coalesce(v_kept_seen, '-infinity') THEN v_merged.id
    ELSE v_kept.id
  END;

  -- What moves: every mapped column that moves or dedupes, counted for this pair.
  FOR v_map IN
    SELECT m.table_name, m.column_name, m.refers_to, m.rule, m.note
    FROM private.person_merge_column_map m
    WHERE m.rule IN ('moves', 'dedupes')
    ORDER BY m.table_name, m.column_name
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
    CONTINUE WHEN v_source IS NULL;

    EXECUTE format('SELECT count(*) FROM public.%I WHERE %I = $1', v_map.table_name, v_map.column_name)
      INTO v_rows USING v_source;
    CONTINUE WHEN v_rows = 0;

    v_collisions := 0;
    IF v_map.rule = 'dedupes' AND v_target IS NOT NULL THEN
      -- Rows whose twin under the kept side would break a unique rule: the other key columns
      -- of each plain-column unique index on this column (primary keys included) match. Partial-index predicates are
      -- ignored, so this is an upper bound ("up to").
      FOR v_key_cols IN
        SELECT array_agg(a.attname::text ORDER BY a.attname)
        FROM pg_catalog.pg_index i
        JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
        WHERE i.indrelid = format('public.%I', v_map.table_name)::regclass
          AND i.indisunique
          AND 0 <> ALL (i.indkey)
          AND EXISTS (SELECT 1 FROM pg_catalog.pg_attribute c
                      WHERE c.attrelid = i.indrelid AND c.attnum = ANY (i.indkey)
                        AND c.attname = v_map.column_name)
        GROUP BY i.indexrelid
      LOOP
        SELECT coalesce(string_agg(format('k.%1$I IS NOT DISTINCT FROM m.%1$I', col), ' AND '), 'true')
          INTO v_match
        FROM unnest(v_key_cols) AS col
        WHERE col <> v_map.column_name;
        EXECUTE format(
          'SELECT count(*) FROM public.%1$I m WHERE m.%2$I = $1 AND EXISTS ('
          || 'SELECT 1 FROM public.%1$I k WHERE k.%2$I = $2 AND %3$s)',
          v_map.table_name, v_map.column_name, v_match)
          INTO v_rows USING v_source, v_target;
        v_collisions := greatest(v_collisions, v_rows);
      END LOOP;
      EXECUTE format('SELECT count(*) FROM public.%I WHERE %I = $1', v_map.table_name, v_map.column_name)
        INTO v_rows USING v_source;
    END IF;

    v_moves := v_moves || jsonb_build_object(
      'table', v_map.table_name,
      'column', v_map.column_name,
      'refers_to', v_map.refers_to,
      'rule', v_map.rule,
      'rows', v_rows,
      'collisions', v_collisions,
      'note', v_map.note
    );
  END LOOP;

  -- Every role that changes hands (plan: "Roles and access").
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'role', r.name,
           'club', c.name,
           'show', s.name,
           'active', ur.is_active AND (ur.expires_at IS NULL OR ur.expires_at > now()),
           -- Phase 3 keeps the active grant of a pair, so a kept grant that
           -- is off now turns back on when the merged one is active.
           'kept_already_has', k.has_any AND (k.has_active OR NOT (ur.is_active AND (ur.expires_at IS NULL OR ur.expires_at > now()))),
           'turns_on', k.has_any AND NOT k.has_active AND ur.is_active AND (ur.expires_at IS NULL OR ur.expires_at > now())
         ) ORDER BY r.name, c.name, s.name), '[]'::jsonb)
    INTO v_roles
  FROM public.user_roles ur
  JOIN public.roles r ON r.id = ur.role_id
  LEFT JOIN public.clubs c ON c.id = ur.club_id
  LEFT JOIN public.shows s ON s.id = ur.show_id
  CROSS JOIN LATERAL (
    SELECT count(*) > 0 AS has_any,
           coalesce(bool_or(kr.is_active AND (kr.expires_at IS NULL OR kr.expires_at > now())), false) AS has_active
    FROM public.user_roles kr
    WHERE kr.user_id = v_kept.id AND kr.role_id = ur.role_id
      AND kr.club_id IS NOT DISTINCT FROM ur.club_id
      AND kr.show_id IS NOT DISTINCT FROM ur.show_id
  ) k
  WHERE ur.user_id = v_merged.id;

  -- Blank contact fields on the kept record filled from the merged record.
  FOREACH v_field IN ARRAY ARRAY['phone', 'street_address', 'city', 'state', 'zip_code', 'country',
                                  'bio', 'profile_image', 'judge_affiliation'] LOOP
    EXECUTE format('SELECT nullif(btrim(($1).%1$I::text), ''''), nullif(btrim(($2).%1$I::text), '''')', v_field)
      INTO v_kept_val, v_merged_val USING v_kept, v_merged;
    IF v_kept_val IS NULL AND v_merged_val IS NOT NULL THEN
      v_fills := v_fills || jsonb_build_object('field', v_field, 'value', v_merged_val);
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM public.people_private pp WHERE pp.person_id = v_kept.id AND pp.date_of_birth IS NOT NULL)
     AND EXISTS (SELECT 1 FROM public.people_private pp WHERE pp.person_id = v_merged.id AND pp.date_of_birth IS NOT NULL) THEN
    v_fills := v_fills || jsonb_build_object('field', 'date_of_birth', 'value', 'on file');
  END IF;

  -- Warnings: listed, not refused.
  SELECT string_agg(DISTINCT a.name, ', ') INTO v_list
  FROM public.dogs a
  JOIN public.dogs b ON lower(btrim(b.name)) = lower(btrim(a.name)) AND b.id <> a.id
  WHERE a.deleted_at IS NULL AND b.deleted_at IS NULL
    AND v_kept.id IN (a.owner_id, a.co_owner_id)
    AND v_merged.id IN (b.owner_id, b.co_owner_id);
  IF v_list IS NOT NULL THEN
    v_warnings := v_warnings || jsonb_build_object('code', 'maybe_same_dog',
      'message', format('These dogs may be the same dog under each record: %s. Both move; merging dogs is a separate job.', v_list));
  END IF;

  SELECT string_agg(DISTINCT cl.name, ', ') INTO v_list
  FROM public.entries a
  JOIN public.entries b ON b.class_id = a.class_id AND b.dog_id <> a.dog_id
  JOIN public.classes cl ON cl.id = a.class_id
  WHERE a.id IN (SELECT private.person_merge_entry_ids(v_kept.id))
    AND b.id IN (SELECT private.person_merge_entry_ids(v_merged.id))
    AND a.entry_status NOT IN ('withdrawn', 'not_accepted', 'moved')
    AND b.entry_status NOT IN ('withdrawn', 'not_accepted', 'moved');
  IF v_list IS NOT NULL THEN
    v_warnings := v_warnings || jsonb_build_object('code', 'two_dogs_same_class',
      'message', format('Both records have a dog entered in the same class: %s. Both entries stay.', v_list));
  END IF;

  IF v_si.other_auth_user_id IS NOT NULL THEN
    v_warnings := v_warnings || jsonb_build_object('code', 'two_sign_ins',
      'message', 'Both records have a sign-in. Merge only when the person asked for it, and name where they asked in the reason.');
  END IF;

  RETURN jsonb_build_object(
    'kept', jsonb_build_object(
      'id', v_kept.id,
      'name', btrim(concat_ws(' ', v_kept.first_name, v_kept.last_name)),
      'email', v_kept.email,
      'has_sign_in', v_kept.auth_user_id IS NOT NULL,
      'last_sign_in_at', v_kept_seen),
    'merged', jsonb_build_object(
      'id', v_merged.id,
      'name', btrim(concat_ws(' ', v_merged.first_name, v_merged.last_name)),
      'email', v_merged.email,
      'has_sign_in', v_merged.auth_user_id IS NOT NULL,
      'last_sign_in_at', v_merged_seen),
    'kept_sign_in_email', (SELECT u.email FROM auth.users u WHERE u.id = v_si.kept_auth_user_id),
    'other_sign_in_email', (SELECT u.email FROM auth.users u WHERE u.id = v_si.other_auth_user_id),
    'suggested_kept_id', v_suggested,
    'moves', v_moves,
    'roles', v_roles,
    'fills', v_fills,
    'warnings', v_warnings,
    'blocks', v_blocks
  );
END;
$$;

COMMENT ON FUNCTION public.person_merge_preview(uuid, uuid) IS
  'MYK9-2884: read-only preview of merging p_merged_person_id into p_kept_person_id. Site admins only. Writes nothing.';

REVOKE ALL ON FUNCTION public.person_merge_preview(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.person_merge_preview(uuid, uuid) TO authenticated, service_role;

COMMIT;
