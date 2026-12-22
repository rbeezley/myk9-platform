-- MYK9-3356: signed-out visitors and exhibitors can open a cancelled show that had been public.
--
-- Owner decision 2026-12-22: cancelled shows are shown, labelled "Cancelled". A draft that was
-- cancelled stays hidden, and status alone cannot tell the two apart, so shows gains
-- first_public_at: stamped by trigger the first time a show is publicly visible, never cleared,
-- and not writable by a client. A cancelled show is public only when the stamp is set.
--
-- Read side: the shows / trials / classes / judge-assignment SELECT policies, and the SECURITY
-- DEFINER readers the public show page uses (copied from their latest definitions, only the
-- status test widened). Entry data is NOT opened: the entries policy, the TV board readers and
-- view_public_entry_results keep their four public statuses.
--
-- Write side: nothing is enterable. submit_show_entries never checked the show's status (the app
-- hid the way in), so a trigger refuses a new entry or wait-list row on a cancelled show from a
-- signed-in caller who does not manage it. Service-role writes are untouched: a card payment that
-- landed before the cancel is still recorded (refunds stay a person's act).
--
-- Rollback: ALTER the policies back to the four statuses, re-create the functions from the
-- migrations named above each one, DROP the three triggers, their functions, and the column.

BEGIN;

ALTER TABLE public.shows ADD COLUMN IF NOT EXISTS first_public_at timestamptz;

COMMENT ON COLUMN public.shows.first_public_at IS
  'MYK9-3356: when the show was first publicly visible. Set by trg_shows_stamp_first_public only, never cleared. Null on a show never published; a cancelled show is public only when set.';

-- A cancelled show carries no record of what it was. The one proof is its cancellation email,
-- queued only for a show cancelled from a public status (MYK9-2127). Runs before the trigger,
-- which would otherwise discard the value. Public shows need no backfill: cancelling one stamps
-- it from OLD.status.
-- The unproven rows were reviewed on 2026-12-22 (pre-launch): every cancelled show without that
-- email is test data (MYK9-639 cart/link walks, an old demo draft, a verification show), so they
-- stay hidden rather than being guessed public.
UPDATE public.shows s
   SET first_public_at = now()
 WHERE s.status = 'cancelled'
   AND EXISTS (
     SELECT 1 FROM public.show_lifecycle_email_jobs j
      WHERE j.show_id = s.id AND j.step_type = 'show_cancelled'
   );

CREATE OR REPLACE FUNCTION private.stamp_show_first_public()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.first_public_at :=
      CASE WHEN private.show_status_is_public(NEW.status) THEN now() END;
  ELSE
    -- Whatever the client sent, the stored stamp wins.
    NEW.first_public_at := COALESCE(
      OLD.first_public_at,
      CASE
        WHEN private.show_status_is_public(OLD.status)
          OR private.show_status_is_public(NEW.status) THEN now()
      END
    );
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.stamp_show_first_public() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_shows_stamp_first_public ON public.shows;
CREATE TRIGGER trg_shows_stamp_first_public
  BEFORE INSERT OR UPDATE ON public.shows
  FOR EACH ROW EXECUTE FUNCTION private.stamp_show_first_public();

-- ---------------------------------------------------------------------------
-- No new entries on a cancelled show
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.refuse_cancelled_show_entry()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_show_id uuid;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT s.id INTO v_show_id
    FROM public.classes c
    JOIN public.trials t ON t.id = c.trial_id
    JOIN public.shows s ON s.id = t.show_id
   WHERE c.id = NEW.class_id AND s.status = 'cancelled';

  IF v_show_id IS NOT NULL
     AND NOT (
       public.is_site_admin()
       OR public.is_show_secretary(v_show_id)
       OR public.is_show_club_admin(v_show_id)
     ) THEN
    RAISE EXCEPTION 'This show was cancelled, so it can no longer be entered.'
      USING ERRCODE = '23514', HINT = 'show_cancelled';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.refuse_cancelled_show_entry() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_02_entries_refuse_cancelled_show ON public.entries;
CREATE TRIGGER trg_02_entries_refuse_cancelled_show
  BEFORE INSERT ON public.entries
  FOR EACH ROW EXECUTE FUNCTION private.refuse_cancelled_show_entry();

DROP TRIGGER IF EXISTS trg_waitlist_refuse_cancelled_show ON public.waitlist_entries;
CREATE TRIGGER trg_waitlist_refuse_cancelled_show
  BEFORE INSERT ON public.waitlist_entries
  FOR EACH ROW EXECUTE FUNCTION private.refuse_cancelled_show_entry();

-- ---------------------------------------------------------------------------
-- Policies (ALTER keeps each one's roles)
-- ---------------------------------------------------------------------------
ALTER POLICY shows_anon_select ON public.shows
  USING (
    deleted_at IS NULL
    AND (status = ANY (ARRAY['published'::text, 'upcoming'::text, 'in_progress'::text, 'completed'::text])
      OR (status = 'cancelled' AND first_public_at IS NOT NULL))
  );

ALTER POLICY shows_select ON public.shows
  USING (
    (SELECT public.is_site_admin())
    OR (
      deleted_at IS NULL
      AND (
        (status = ANY (ARRAY['published'::text, 'upcoming'::text, 'in_progress'::text, 'completed'::text])
      OR (status = 'cancelled' AND first_public_at IS NOT NULL))
        OR (SELECT public.is_club_admin(shows.club_id))
        OR (SELECT public.is_show_secretary(shows.id))
        OR id IN (SELECT private.get_my_judge_assigned_show_ids())
        OR id::text = (SELECT private.get_current_ringside_staff_show_id())
      )
    )
  );

ALTER POLICY trials_anon_select ON public.trials
  USING (
    show_id IN (
      SELECT s.id FROM public.shows s
       WHERE s.deleted_at IS NULL
         AND (s.status = ANY (ARRAY['published'::text, 'upcoming'::text, 'in_progress'::text, 'completed'::text])
      OR (s.status = 'cancelled' AND s.first_public_at IS NOT NULL))
    )
  );

ALTER POLICY classes_anon_select ON public.classes
  USING (
    deleted_at IS NULL
    AND trial_id IN (
      SELECT t.id FROM public.trials t
        JOIN public.shows s ON s.id = t.show_id
       WHERE s.deleted_at IS NULL
         AND (s.status = ANY (ARRAY['published'::text, 'upcoming'::text, 'in_progress'::text, 'completed'::text])
      OR (s.status = 'cancelled' AND s.first_public_at IS NOT NULL))
    )
  );

ALTER POLICY judge_assignments_anon_select ON public.judge_assignments
  USING (
    EXISTS (
      SELECT 1 FROM public.shows s
       WHERE s.id = judge_assignments.show_id
         AND s.deleted_at IS NULL
         AND (s.status = ANY (ARRAY['published'::text, 'upcoming'::text, 'in_progress'::text, 'completed'::text])
      OR (s.status = 'cancelled' AND s.first_public_at IS NOT NULL))
    )
  );

ALTER POLICY judge_assignments_select ON public.judge_assignments
  USING (
    EXISTS (
      SELECT 1 FROM public.shows s
       WHERE s.id = judge_assignments.show_id
         AND s.deleted_at IS NULL
         AND (s.status = ANY (ARRAY['published'::text, 'upcoming'::text, 'in_progress'::text, 'completed'::text])
      OR (s.status = 'cancelled' AND s.first_public_at IS NOT NULL))
    )
    OR (SELECT public.is_site_admin())
    OR person_id = (SELECT public.get_my_person_id())
    OR show_id IN (SELECT public.entry_enrollment_select_show_ids())
    OR show_id IN (SELECT public.official_show_ids())
  );

-- ---------------------------------------------------------------------------
-- Readers that restate the show rule
-- ---------------------------------------------------------------------------
-- Latest definition: 20261221213700_myk9_3337_trials_select_hoist.sql
CREATE OR REPLACE FUNCTION public.trials_visible_show_ids()
RETURNS SETOF uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN QUERY
  SELECT s.id
  FROM public.shows s
  WHERE
    -- shows_select
    (
      (SELECT public.is_site_admin())
      OR (
        s.deleted_at IS NULL
        AND (
          (s.status = ANY (ARRAY['published', 'upcoming', 'in_progress', 'completed'])
      OR (s.status = 'cancelled' AND s.first_public_at IS NOT NULL))
          OR (SELECT public.is_club_admin(s.club_id))
          OR (SELECT public.is_show_secretary(s.id))
          OR s.id IN (SELECT private.get_my_judge_assigned_show_ids())
          OR s.id::text = (SELECT private.get_current_ringside_staff_show_id())
        )
      )
    )
    -- trials_select's own show rule
    AND (
      ((s.status = ANY (ARRAY['published', 'upcoming', 'in_progress', 'completed'])
      OR (s.status = 'cancelled' AND s.first_public_at IS NOT NULL)) AND s.deleted_at IS NULL)
      OR (SELECT public.is_club_admin(s.club_id))
      OR (SELECT public.is_trial_secretary(s.club_id))
      OR (SELECT public.is_platform_admin())
      OR s.id IN (SELECT private.get_my_judge_assigned_show_ids())
      OR (s.deleted_at IS NULL AND s.id::text = (SELECT private.get_current_ringside_staff_show_id()))
    );
END;
$$;

-- Latest definition: 20260916004500_club_authorization_gate.sql
CREATE OR REPLACE FUNCTION public.club_has_public_show(check_club_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.shows s
    WHERE s.club_id = check_club_id
      AND s.deleted_at IS NULL
      AND (s.status = ANY (ARRAY['published'::text, 'upcoming'::text, 'in_progress'::text, 'completed'::text])
      OR (s.status = 'cancelled' AND s.first_public_at IS NOT NULL))
  );
$$;

-- Latest definition: 20261116154300_myk9_2067_show_judges_city.sql
CREATE OR REPLACE FUNCTION public.get_show_judges(p_show_id uuid)
RETURNS TABLE(
  assignment_id uuid,
  person_id uuid,
  first_name text,
  last_name text,
  trial_id uuid,
  class_id uuid,
  status text,
  city text,
  state text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    ja.id AS assignment_id,
    ja.person_id,
    pe.first_name,
    pe.last_name,
    ja.trial_id,
    ja.class_id,
    ja.status,
    pe.city,
    pe.state
  FROM public.judge_assignments ja
  JOIN public.shows s ON s.id = ja.show_id
  JOIN public.people pe ON pe.id = ja.person_id
  WHERE ja.show_id = p_show_id
    AND s.deleted_at IS NULL
    -- Same gate as get_show_officials, and the same set MYK9-469 made anon-visible on
    -- judge_assignments itself, so the RPC cannot expose a show the table would have hidden.
    AND (
      (s.status IN ('published', 'upcoming', 'in_progress', 'completed')
      OR (s.status = 'cancelled' AND s.first_public_at IS NOT NULL))
      OR (SELECT public.is_club_admin(s.club_id))
      OR (SELECT public.is_show_secretary(s.id))
      OR (SELECT public.is_site_admin())
    )
    AND pe.deleted_at IS NULL;
$$;

-- Latest definition: 20261213233700_myk9_3030_get_shows_judges_set_based.sql
CREATE OR REPLACE FUNCTION public.get_shows_judges(p_show_ids uuid[])
RETURNS TABLE(
  show_id uuid,
  assignment_id uuid,
  person_id uuid,
  first_name text,
  last_name text,
  trial_id uuid,
  class_id uuid,
  status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(cardinality(p_show_ids), 0) > 200 THEN
    RAISE EXCEPTION 'get_shows_judges: at most 200 show ids per call (got %)',
      cardinality(p_show_ids)
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    s.id,
    ja.id,
    ja.person_id,
    pe.first_name,
    pe.last_name,
    ja.trial_id,
    ja.class_id,
    ja.status
  FROM (SELECT DISTINCT u.id FROM unnest(p_show_ids) AS u(id) WHERE u.id IS NOT NULL) AS ids
  JOIN public.shows s ON s.id = ids.id
  JOIN public.judge_assignments ja ON ja.show_id = s.id
  JOIN public.people pe ON pe.id = ja.person_id
  WHERE s.deleted_at IS NULL
    -- Same gate as get_show_judges. Cheapest test first; the site-admin check does not depend
    -- on the row, so it is evaluated once per call.
    AND (
      (s.status IN ('published', 'upcoming', 'in_progress', 'completed')
      OR (s.status = 'cancelled' AND s.first_public_at IS NOT NULL))
      OR (SELECT public.is_site_admin())
      OR (SELECT public.is_club_admin(s.club_id))
      OR (SELECT public.is_show_secretary(s.id))
    )
    AND pe.deleted_at IS NULL;
END;
$$;

-- Latest definition: 20261120001300_myk9_2204_show_officials_phone.sql
CREATE OR REPLACE FUNCTION public.get_show_officials(p_show_id uuid)
RETURNS TABLE (
  user_id uuid,
  first_name text,
  last_name text,
  email text,
  role text,
  premium_mailing_address text,
  phone text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    so.person_id AS user_id,
    pe.first_name,
    pe.last_name,
    CASE
      -- Secretary and chairman are the paperwork contacts the premium list
      -- publishes. Unchanged, deliberately public.
      WHEN so.role <> 'steward' THEN pe.email
      -- A steward's address is operational, not published. Managers only, via
      -- the CANONICAL predicate rather than a hand-rolled arm list.
      WHEN (SELECT public.can_manage_show(s.id)) THEN pe.email
      ELSE NULL
    END AS email,
    so.role,
    -- Printed on the premium, so only the two roles the premium names carry it.
    CASE WHEN so.role <> 'steward' THEN so.premium_mailing_address ELSE NULL END
      AS premium_mailing_address,
    -- MYK9-2204: the premium prints the official's CURRENT phone, read at publish time by a
    -- manager. Never public through this RPC (the premium carries it once published), and a
    -- steward's is never returned.
    CASE
      WHEN so.role <> 'steward' AND (SELECT public.can_manage_show(s.id)) THEN pe.phone
      ELSE NULL
    END AS phone
  FROM public.show_officials so
  JOIN public.shows s ON s.id = so.show_id
  JOIN public.people pe ON pe.id = so.person_id
  WHERE so.show_id = p_show_id
    AND s.deleted_at IS NULL
    AND (
      (s.status IN ('published', 'upcoming', 'in_progress', 'completed')
      OR (s.status = 'cancelled' AND s.first_public_at IS NOT NULL))
      OR (SELECT public.is_club_admin(s.club_id))
      OR (SELECT public.is_show_secretary(s.id))
      OR (SELECT public.is_site_admin())
    )
    AND pe.deleted_at IS NULL
  -- The premium prints the first-named official of a role (generate-premium orders by
  -- created_at), so the order is part of the contract, not an accident of the plan.
  ORDER BY so.created_at, so.person_id;
$$;

-- Latest definition: 20261115231300_myk9_2064_event_committee.sql
CREATE OR REPLACE FUNCTION public.get_show_committee(p_show_id uuid)
RETURNS TABLE ("name" text, sort_order integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH visible AS (
    SELECT s.id AS show_id, s.club_id AS club_id
    FROM public.shows s
    JOIN public.clubs c ON c.id = s.club_id AND c.deleted_at IS NULL
    WHERE s.id = p_show_id
      AND s.deleted_at IS NULL
      AND (
        (s.status IN ('published', 'upcoming', 'in_progress', 'completed')
      OR (s.status = 'cancelled' AND s.first_public_at IS NOT NULL))
        OR (SELECT public.is_club_admin(s.club_id))
        OR (SELECT public.is_show_secretary(s.id))
        OR (SELECT public.is_site_admin())
      )
  ),
  show_rows AS (
    SELECT m.id, m.person_id, m.display_name, m.sort_order, m.created_at
    FROM public.show_committee_members m
    JOIN visible v ON v.show_id = m.show_id
  ),
  chosen AS (
    SELECT r.id, r.person_id, r.display_name, r.sort_order, r.created_at FROM show_rows r
    UNION ALL
    SELECT m.id, m.person_id, m.display_name, m.sort_order, m.created_at
    FROM public.club_committee_members m
    JOIN visible v ON v.club_id = m.club_id
    WHERE NOT EXISTS (SELECT 1 FROM show_rows)
  )
  SELECT n.member_name AS "name", n.member_order AS sort_order
  FROM (
    SELECT
      COALESCE(
        NULLIF(btrim(concat_ws(' ', pe.first_name, pe.last_name)), ''),
        btrim(ch.display_name)
      ) AS member_name,
      ch.sort_order AS member_order,
      ch.created_at AS member_created,
      ch.id AS member_id
    FROM chosen ch
    LEFT JOIN public.people pe ON pe.id = ch.person_id AND pe.deleted_at IS NULL
  ) n
  WHERE n.member_name IS NOT NULL
  ORDER BY n.member_order, n.member_created, n.member_id;
$$;

-- Latest definition: 20261115213700_myk9_2045_club_officers_typed_name.sql
CREATE OR REPLACE FUNCTION public.get_show_club_officers(p_show_id uuid)
RETURNS TABLE ("position" text, name text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    co.position AS "position",
    COALESCE(
      NULLIF(btrim(concat_ws(' ', pe.first_name, pe.last_name)), ''),
      btrim(co.display_name)
    ) AS name
  FROM public.shows s
  JOIN public.clubs c ON c.id = s.club_id AND c.deleted_at IS NULL
  JOIN public.club_officers co ON co.club_id = c.id
  LEFT JOIN public.people pe ON pe.id = co.person_id AND pe.deleted_at IS NULL
  WHERE s.id = p_show_id
    AND s.deleted_at IS NULL
    AND (
      (s.status IN ('published', 'upcoming', 'in_progress', 'completed')
      OR (s.status = 'cancelled' AND s.first_public_at IS NOT NULL))
      OR (SELECT public.is_club_admin(s.club_id))
      OR (SELECT public.is_show_secretary(s.id))
      OR (SELECT public.is_site_admin())
    )
    AND COALESCE(
      NULLIF(btrim(concat_ws(' ', pe.first_name, pe.last_name)), ''),
      btrim(co.display_name)
    ) IS NOT NULL;
$$;

-- Execute grants, restated as they stand (CREATE OR REPLACE keeps them).
REVOKE ALL ON FUNCTION public.trials_visible_show_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trials_visible_show_ids() TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.club_has_public_show(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.club_has_public_show(uuid) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_show_judges(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_show_judges(uuid) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_shows_judges(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_shows_judges(uuid[]) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_show_officials(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_show_officials(uuid) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_show_committee(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_show_committee(uuid) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_show_club_officers(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_show_club_officers(uuid) TO anon, authenticated, service_role;

COMMIT;
