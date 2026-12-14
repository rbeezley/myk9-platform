-- MYK9-3031: make the entry-results "anything changed?" probe cheap.
--
-- Plan: docs/plan-entry-results-change-probe.md. The probe's two consent arms joined every entry
-- of the show to dogs and unnested three person ids per row to ask about two small tables (about
-- 22 ms of a 25 ms cold run on a 517-entry show). They now start from the people whose row, or whose
-- linked exhibitor profile, moved after the watermark, and probe entries / dogs for those ids only.
-- The answer is unchanged: `changed` is still TRUE exactly when any source of the view's updated_at
-- is at or after p_since for this show. Access check, answer shape, grants and leak budget are as
-- before.
--
-- Rollback: re-apply the body of 20261031014300_myk9_1521_changed_since_caller_access.sql (the
-- previous definition, verified equal to the live pg_get_functiondef on 2026-12-14). Same signature,
-- so CREATE OR REPLACE keeps the ACL; it is restated below anyway.

CREATE OR REPLACE FUNCTION public.entry_results_changed_since(
  p_show_id uuid,
  p_since timestamptz,
  OUT changed boolean,
  OUT server_now timestamptz,
  OUT caller_has_access boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  ctx record;
  v_club_id uuid;
  v_found boolean;
  v_authorized boolean;
  -- Millisecond resolution, rounded UP: a JS client carries watermarks as
  -- epoch milliseconds, so the row that set the watermark (microseconds
  -- truncated away) would otherwise sit above it forever and the answer would
  -- never be FALSE. A row in the SAME millisecond but committed after the
  -- caller's settled read needs a commit lag beyond the client's buffer.
  v_since timestamptz;
  -- MYK9-3031: the people whose own row, or whose linked exhibitor profile, moved after v_since.
  v_moved_people uuid[];
BEGIN
  -- Always filled in, for every caller: it names only the server's clock.
  server_now := now();
  -- Unknown never purges: every early return below reads TRUE.
  caller_has_access := true;

  IF p_show_id IS NULL OR p_since IS NULL THEN
    changed := true;
    RETURN;
  END IF;

  v_since := date_trunc('milliseconds', p_since) + interval '1 millisecond';

  SELECT * INTO ctx FROM private.entry_results_caller_context();

  SELECT s.club_id, true INTO v_club_id, v_found
  FROM public.shows s
  WHERE s.id = p_show_id;
  IF v_found IS NOT TRUE THEN
    changed := true;
    RETURN;
  END IF;

  -- Mirrors the view's access lateral: can_manage, is_show_steward and the
  -- ringside passcode claim need no entry row; the rest are per-entry.
  v_authorized := COALESCE(
    ctx.is_site_admin
    OR v_club_id = ANY(ctx.managed_club_ids)
    OR p_show_id = ANY(ctx.managed_show_ids)
    OR p_show_id = ANY(ctx.steward_show_ids)
    OR v_club_id = ANY(ctx.steward_club_ids)
    OR (
      ctx.claim_kind = 'ringside_passcode'
      AND ctx.claim_show_id = p_show_id::text
      AND ctx.claim_generation_current
      AND ctx.claim_role IN ('judge', 'steward', 'admin')
    ),
    false
  );

  IF NOT v_authorized AND ctx.assigned_class_ids IS NOT NULL THEN
    -- is_assigned_judge: a live entry of this show in an assigned class (a
    -- soft-deleted one is admitted only to its own people, handled below).
    v_authorized := EXISTS (
      SELECT 1
      FROM public.entries e
      WHERE e.show_id = p_show_id
        AND e.deleted_at IS NULL
        AND e.class_id = ANY(ctx.assigned_class_ids)
    );
  END IF;

  IF NOT v_authorized AND ctx.person_id IS NOT NULL THEN
    -- is_own_entry (any deleted/withdrawn state) or is_show_exhibitor (live,
    -- not withdrawn/scratched, as handler, owner or co-owner).
    v_authorized := EXISTS (
      SELECT 1
      FROM public.entries e
      LEFT JOIN public.dogs od ON od.id = e.dog_id
      WHERE e.show_id = p_show_id
        AND (
          e.handler_id = ctx.person_id
          OR od.owner_id = ctx.person_id
          OR (
            e.deleted_at IS NULL
            AND e.entry_status NOT IN ('withdrawn', 'scratched')
            AND od.co_owner_id = ctx.person_id
          )
        )
    );
  END IF;

  IF NOT v_authorized THEN
    changed := true;
    -- Definitely no access only for a signed-in caller; no auth.uid() is doubt.
    caller_has_access := auth.uid() IS NULL;
    RETURN;
  END IF;

  changed :=
    -- e
    EXISTS (
      SELECT 1 FROM public.entries e
      WHERE e.show_id = p_show_id AND e.updated_at >= v_since
    )
    -- sh
    OR EXISTS (
      SELECT 1 FROM public.shows s
      WHERE s.id = p_show_id AND s.updated_at >= v_since
    )
    -- show_vis
    OR EXISTS (
      SELECT 1 FROM public.show_visibility_settings sv
      WHERE sv.show_id = p_show_id AND sv.updated_at >= v_since
    )
    -- epoch
    OR EXISTS (
      SELECT 1 FROM private.results_privacy_epoch ep
      WHERE ep.updated_at >= v_since
    )
    -- caller access epoch (MYK9-1476): this caller's own role set changed
    OR COALESCE((SELECT private.entry_results_caller_access_epoch()) >= v_since, false)
    -- c
    OR EXISTS (
      SELECT 1
      FROM public.entries e
      JOIN public.classes c ON c.id = e.class_id
      WHERE e.show_id = p_show_id AND c.updated_at >= v_since
    )
    -- held_trial
    OR EXISTS (
      SELECT 1
      FROM public.entries e
      JOIN public.classes c ON c.id = e.class_id
      JOIN public.trials t ON t.id = c.trial_id
      WHERE e.show_id = p_show_id AND t.updated_at >= v_since
    )
    -- trial_vis
    OR EXISTS (
      SELECT 1
      FROM public.entries e
      JOIN public.classes c ON c.id = e.class_id
      JOIN public.trial_visibility_overrides tv ON tv.trial_id = c.trial_id
      WHERE e.show_id = p_show_id AND tv.updated_at >= v_since
    )
    -- class_vis
    OR EXISTS (
      SELECT 1
      FROM public.entries e
      JOIN public.class_visibility_overrides cv ON cv.class_id = e.class_id
      WHERE e.show_id = p_show_id AND cv.updated_at >= v_since
    )
    -- d
    OR EXISTS (
      SELECT 1
      FROM public.entries e
      JOIN public.dogs d ON d.id = e.dog_id
      WHERE e.show_id = p_show_id AND d.updated_at >= v_since
    );

  -- Cheaper arms first: an active show answers TRUE above without ever building the platform-wide
  -- people set below (Codex review, round 1).
  IF changed THEN
    RETURN;
  END IF;

  SELECT COALESCE(array_agg(m.id), '{}'::uuid[]) INTO v_moved_people
  FROM (
    SELECT p.id FROM public.people p WHERE p.updated_at >= v_since
    UNION
    SELECT tp.id
    FROM public.exhibitor_profiles tep
    JOIN public.people tp ON tp.auth_user_id = tep.auth_user_id
    WHERE tep.updated_at >= v_since
  ) AS m;

  changed :=
    FALSE
    -- consent (MYK9-3031): drive from the people who moved, not from every entry of the show.
    -- v_moved_people is empty almost always, so this costs nothing then; otherwise it probes
    -- entries.handler_id and the dogs' owner / co-owner for those ids only. Same set as before:
    -- the dog's owner, co-owner and the entry's handler, by people.updated_at or by the
    -- exhibitor_profiles row reached through people.auth_user_id.
    OR (
      cardinality(v_moved_people) > 0
      AND (
        EXISTS (
          SELECT 1 FROM public.entries e
          WHERE e.show_id = p_show_id AND e.handler_id = ANY (v_moved_people)
        )
        OR EXISTS (
          SELECT 1
          FROM public.entries e
          JOIN public.dogs d ON d.id = e.dog_id
          WHERE e.show_id = p_show_id
            AND (d.owner_id = ANY (v_moved_people) OR d.co_owner_id = ANY (v_moved_people))
        )
      )
    );
  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.entry_results_changed_since(uuid, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.entry_results_changed_since(uuid, timestamptz) FROM anon;
REVOKE ALL ON FUNCTION public.entry_results_changed_since(uuid, timestamptz) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.entry_results_changed_since(uuid, timestamptz) TO authenticated;
