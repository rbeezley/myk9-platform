-- MYK9-3064 (PR 1 of 3): club waivers. A club keeps a library of versioned waivers, a show can require some of
-- them, and every entry for that show needs the dog's acceptance on file before it can be filed.
--
-- Owner decisions 2026-12-15 (thread "Add a club waiver library", option A plus safeguards):
--   * one tick per waiver per checkout, naming every dog it covers; no typed-name signature;
--   * a saved waiver is never overwritten: an edit adds the next version, and an acceptance keeps the exact version
--     the exhibitor saw, forever. Earlier entrants are not asked to accept a new version;
--   * acceptance is never recorded against text the exhibitor did not see: an ONLINE acceptance must name the
--     waiver's CURRENT version (otherwise 55000, hint waiver_changed, and the client shows the new text);
--   * the feature stays unavailable to clubs until every entry path enforces it (online, card, mail-in, offline).
--     private.club_waivers_available() returns false in this PR, so set_show_waivers refuses to require anything;
--     PR 3 flips it with the setup card.
--   * accepted copies are readable by the show secretary only (is_show_secretary: the club's secretary or a site
--     admin), not by other club admins. Managing the library is a separate permission.
--
-- What this adds:
--   * public.club_waivers                 the club's waivers (retired, never deleted)
--   * public.club_waiver_versions         the text of each version; insert-only
--   * public.show_waivers                 which waivers a show requires (no rows = feature off for the show)
--   * public.waiver_acceptances           one row per show, dog and accepted version: signer, method, recorder
--   * public.waiver_acceptance_entries    which entries each acceptance covered when they were filed
--   * save_club_waiver, retire_club_waiver, set_show_waivers, get_show_waivers, record_waiver_acceptances
--   * triggers on public.entries: BEFORE INSERT (and BEFORE UPDATE of the dog, the show or a restore) refuses an
--     uncovered dog when a signed-in caller who could file the entry would put it into a show that requires a waiver
--     it has no acceptance for; AFTER INSERT links the entry to the acceptance most recently recorded for it. One rule
--     in one place, so submit_show_entries, wait-list promotion by staff, desk entries and replicated offline entries
--     all meet it without each restating it. Not enforced (but still linked) when there is no signed-in caller
--     (service role: card fulfilment after Stripe has taken the money must never be refused here; the card path is
--     checked before the Stripe session instead, in PR 2), for an entry moved from an entry of the same dog at the
--     same show (move-up, class change: acceptance already on file), and for an upsert of an existing entry with the
--     same dog and show (BEFORE INSERT fires before ON CONFLICT turns the insert into an update).
--
-- No foreign keys to shows or entries on purpose: hard_delete_show's reviewed FK manifest refuses any unclassified
-- edge into shows/trials/classes, and an accepted copy must outlive what it describes.
--
-- Access: no client writes any table directly; every write goes through the functions above. anon is revoked
-- explicitly (this project's default privileges grant anon full CRUD on every new table, MYK9-93).
--
-- Shared-system change: `supabase db push` needs the owner's typed approval naming this migration.
-- Behavioral test: supabase/tests/myk9_3064_club_waivers_test.sql.
-- Rollback: a follow-up migration that drops the three triggers on entries, the functions and the five tables.

BEGIN;

SET LOCAL lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
CREATE TABLE public.club_waivers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL REFERENCES public.clubs (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  retired_at timestamptz,
  retired_by uuid
);
CREATE INDEX club_waivers_club_idx ON public.club_waivers (club_id);

COMMENT ON TABLE public.club_waivers IS
  'MYK9-3064: a club''s waiver. Its text lives in club_waiver_versions. Retired, never deleted: a retired waiver leaves the library for new shows but stays required where a show already requires it.';

CREATE TABLE public.club_waiver_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  waiver_id uuid NOT NULL REFERENCES public.club_waivers (id) ON DELETE CASCADE,
  version integer NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  CONSTRAINT club_waiver_versions_version_positive CHECK (version > 0),
  CONSTRAINT club_waiver_versions_title_length CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  CONSTRAINT club_waiver_versions_body_length CHECK (char_length(btrim(body)) BETWEEN 1 AND 20000),
  CONSTRAINT club_waiver_versions_waiver_version_key UNIQUE (waiver_id, version)
);

COMMENT ON TABLE public.club_waiver_versions IS
  'MYK9-3064: the exact text of one version of a club waiver. Insert-only: an edit adds the next version, so the text an exhibitor accepted can always be shown again.';

CREATE TABLE public.show_waivers (
  show_id uuid NOT NULL,
  waiver_id uuid NOT NULL REFERENCES public.club_waivers (id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now(),
  added_by uuid,
  PRIMARY KEY (show_id, waiver_id)
);
CREATE INDEX show_waivers_waiver_idx ON public.show_waivers (waiver_id);

COMMENT ON TABLE public.show_waivers IS
  'MYK9-3064: the club waivers a show requires. No row for a show means the show requires none (the default). Written only by set_show_waivers.';

CREATE TABLE public.waiver_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  show_id uuid NOT NULL,
  dog_id uuid NOT NULL REFERENCES public.dogs (id),
  waiver_id uuid NOT NULL REFERENCES public.club_waivers (id),
  waiver_version_id uuid NOT NULL REFERENCES public.club_waiver_versions (id),
  signer_person_id uuid REFERENCES public.people (id),
  method text NOT NULL,
  recorded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT waiver_acceptances_method_check CHECK (method IN ('online', 'paper')),
  CONSTRAINT waiver_acceptances_paper_has_signer CHECK (method = 'online' OR signer_person_id IS NOT NULL),
  CONSTRAINT waiver_acceptances_show_dog_version_method_key UNIQUE (show_id, dog_id, waiver_version_id, method)
);
CREATE INDEX waiver_acceptances_show_dog_waiver_idx ON public.waiver_acceptances (show_id, dog_id, waiver_id);
CREATE INDEX waiver_acceptances_dog_idx ON public.waiver_acceptances (dog_id);
CREATE INDEX waiver_acceptances_waiver_idx ON public.waiver_acceptances (waiver_id);
CREATE INDEX waiver_acceptances_version_idx ON public.waiver_acceptances (waiver_version_id);
CREATE INDEX waiver_acceptances_signer_idx ON public.waiver_acceptances (signer_person_id)
  WHERE signer_person_id IS NOT NULL;

COMMENT ON COLUMN public.waiver_acceptances.created_at IS
  'MYK9-3064: when this acceptance was first recorded.';
COMMENT ON COLUMN public.waiver_acceptances.confirmed_at IS
  'MYK9-3064: when this acceptance was last recorded for a filing. record_waiver_acceptances runs right before each filing (checkout, desk entry, offline sync) and moves this forward when the same version and method are recorded again, so the entries filed next link to the acceptance used for them, not to whichever version is highest.';

COMMENT ON TABLE public.waiver_acceptances IS
  'MYK9-3064: a dog''s acceptance of one version of a club waiver for one show. online = the dog''s owner ticked it in the app (signer is the caller); paper = staff recorded a signed paper copy (signer is the dog''s owner, recorded_by is the staff sign-in). Never edited except by a person merge moving the signer.';

CREATE TABLE public.waiver_acceptance_entries (
  acceptance_id uuid NOT NULL REFERENCES public.waiver_acceptances (id) ON DELETE CASCADE,
  entry_id uuid NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (acceptance_id, entry_id)
);
CREATE INDEX waiver_acceptance_entries_entry_idx ON public.waiver_acceptance_entries (entry_id);

COMMENT ON TABLE public.waiver_acceptance_entries IS
  'MYK9-3064: the entries an acceptance covered, written when each entry was filed, so the record never depends on today''s entries. No foreign key to entries: it is history.';

-- ---------------------------------------------------------------------------
-- Grants and row-level security
-- ---------------------------------------------------------------------------
ALTER TABLE public.club_waivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_waivers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.club_waiver_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_waiver_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.show_waivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.show_waivers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.waiver_acceptances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.waiver_acceptances FORCE ROW LEVEL SECURITY;
ALTER TABLE public.waiver_acceptance_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.waiver_acceptance_entries FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.club_waivers FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.club_waiver_versions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.show_waivers FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.waiver_acceptances FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.waiver_acceptance_entries FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.club_waivers TO authenticated;
GRANT SELECT ON public.club_waiver_versions TO authenticated;
GRANT SELECT ON public.show_waivers TO authenticated;
GRANT SELECT ON public.waiver_acceptances TO authenticated;
GRANT SELECT ON public.waiver_acceptance_entries TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.club_waivers TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.club_waiver_versions TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.show_waivers TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.waiver_acceptances TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.waiver_acceptance_entries TO service_role;

-- Who may manage a club's waiver library: a site admin, the club's secretary, or a club admin.
-- Reading accepted copies is a different, narrower permission (is_show_secretary, below).
CREATE FUNCTION private.can_manage_club_waivers(p_club_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_club_id IS NOT NULL
     AND ((SELECT public.is_site_admin())
          OR (SELECT public.is_trial_secretary(p_club_id))
          OR (SELECT public.is_club_admin(p_club_id)));
$$;
REVOKE ALL ON FUNCTION private.can_manage_club_waivers(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.can_manage_club_waivers(uuid) TO authenticated, service_role;

-- The switch that keeps the feature off until every entry path enforces it (owner safeguard 4). PR 3 replaces the
-- body with `SELECT true` in the same change that ships the setup card.
CREATE FUNCTION private.club_waivers_available()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT false;
$$;
REVOKE ALL ON FUNCTION private.club_waivers_available() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.club_waivers_available() TO authenticated, service_role;

CREATE POLICY club_waivers_manager_select ON public.club_waivers
  FOR SELECT TO authenticated
  USING ((SELECT private.can_manage_club_waivers(club_id)));

CREATE POLICY club_waiver_versions_manager_select ON public.club_waiver_versions
  FOR SELECT TO authenticated
  USING (waiver_id IN (SELECT w.id FROM public.club_waivers w));

-- The show secretary also reads the versions behind the acceptances she can see, even after the waiver moved on.
CREATE POLICY club_waiver_versions_secretary_select ON public.club_waiver_versions
  FOR SELECT TO authenticated
  USING (id IN (SELECT a.waiver_version_id FROM public.waiver_acceptances a));

CREATE POLICY show_waivers_manager_select ON public.show_waivers
  FOR SELECT TO authenticated
  USING (show_id IN (SELECT public.manageable_show_ids()));

CREATE POLICY waiver_acceptances_secretary_select ON public.waiver_acceptances
  FOR SELECT TO authenticated
  USING ((SELECT public.is_show_secretary(show_id)));

CREATE POLICY waiver_acceptance_entries_secretary_select ON public.waiver_acceptance_entries
  FOR SELECT TO authenticated
  USING (acceptance_id IN (SELECT a.id FROM public.waiver_acceptances a));

-- ---------------------------------------------------------------------------
-- Insert-only records
-- ---------------------------------------------------------------------------
CREATE FUNCTION private.club_waiver_versions_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'A waiver version is never changed. Save the waiver again to add a new version.'
    USING ERRCODE = '55000', HINT = 'waiver_version_immutable';
END;
$$;
REVOKE ALL ON FUNCTION private.club_waiver_versions_immutable() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER club_waiver_versions_immutable
  BEFORE UPDATE ON public.club_waiver_versions
  FOR EACH ROW EXECUTE FUNCTION private.club_waiver_versions_immutable();

-- Only the signer may change, and only to another person (a person merge moving the signature to the kept person);
-- confirmed_at may only move forward (record_waiver_acceptances recording the same acceptance for a new filing).
CREATE FUNCTION private.waiver_acceptances_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF (to_jsonb(NEW) - 'signer_person_id' - 'confirmed_at') IS DISTINCT FROM (to_jsonb(OLD) - 'signer_person_id' - 'confirmed_at')
     OR (OLD.signer_person_id IS NOT NULL AND NEW.signer_person_id IS NULL)
     OR NEW.confirmed_at < OLD.confirmed_at THEN
    RAISE EXCEPTION 'A waiver acceptance is a record and is never changed.'
      USING ERRCODE = '55000', HINT = 'waiver_acceptance_immutable';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.waiver_acceptances_immutable() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER waiver_acceptances_immutable
  BEFORE UPDATE ON public.waiver_acceptances
  FOR EACH ROW EXECUTE FUNCTION private.waiver_acceptances_immutable();

-- The person-merge column map (MYK9-2883) must name every column that points at a person or a sign-in.
INSERT INTO private.person_merge_column_map (table_name, column_name, refers_to, rule, note) VALUES
  ('club_waivers', 'created_by', 'sign_in', 'stays', 'history'),
  ('club_waivers', 'retired_by', 'sign_in', 'stays', 'history'),
  ('club_waiver_versions', 'created_by', 'sign_in', 'stays', 'history'),
  ('show_waivers', 'added_by', 'sign_in', 'stays', 'history'),
  ('waiver_acceptances', 'signer_person_id', 'person', 'moves', 'the signature follows the kept person'),
  ('waiver_acceptances', 'recorded_by', 'sign_in', 'stays', 'history: the staff sign-in that recorded a paper copy')
ON CONFLICT (table_name, column_name) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Library: save (create or add a version) and retire
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.save_club_waiver(
  p_club_id uuid,
  p_waiver_id uuid,
  p_title text,
  p_body text
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_title text := btrim(COALESCE(p_title, ''));
  v_body text := btrim(COALESCE(p_body, ''));
  v_waiver public.club_waivers;
  v_latest public.club_waiver_versions;
  v_version_id uuid;
  v_next integer;
BEGIN
  IF NOT (SELECT private.can_manage_club_waivers(p_club_id)) THEN
    RAISE EXCEPTION 'Only the club''s secretary or a club admin can change its waivers.'
      USING ERRCODE = '42501';
  END IF;

  IF char_length(v_title) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Give the waiver a name of up to 120 characters.' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_body) NOT BETWEEN 1 AND 20000 THEN
    RAISE EXCEPTION 'Enter the waiver text (up to 20,000 characters).' USING ERRCODE = '22023';
  END IF;

  IF p_waiver_id IS NULL THEN
    INSERT INTO public.club_waivers (club_id, created_by)
    VALUES (p_club_id, auth.uid())
    RETURNING * INTO v_waiver;

    INSERT INTO public.club_waiver_versions (waiver_id, version, title, body, created_by)
    VALUES (v_waiver.id, 1, v_title, v_body, auth.uid())
    RETURNING id INTO v_version_id;

    RETURN jsonb_build_object('waiver_id', v_waiver.id, 'version_id', v_version_id, 'version', 1,
                              'created_new_version', true);
  END IF;

  -- Lock the waiver so two saves cannot both take the same next version number.
  SELECT * INTO v_waiver FROM public.club_waivers w WHERE w.id = p_waiver_id FOR UPDATE;
  IF NOT FOUND OR v_waiver.club_id IS DISTINCT FROM p_club_id THEN
    RAISE EXCEPTION 'That waiver is not in this club''s library.' USING ERRCODE = '22023';
  END IF;
  IF v_waiver.retired_at IS NOT NULL THEN
    RAISE EXCEPTION 'That waiver is retired, so it can no longer be edited.' USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_latest
  FROM public.club_waiver_versions v
  WHERE v.waiver_id = p_waiver_id
  ORDER BY v.version DESC
  LIMIT 1;

  IF v_latest.title = v_title AND v_latest.body = v_body THEN
    RETURN jsonb_build_object('waiver_id', p_waiver_id, 'version_id', v_latest.id, 'version', v_latest.version,
                              'created_new_version', false);
  END IF;

  v_next := COALESCE(v_latest.version, 0) + 1;
  INSERT INTO public.club_waiver_versions (waiver_id, version, title, body, created_by)
  VALUES (p_waiver_id, v_next, v_title, v_body, auth.uid())
  RETURNING id INTO v_version_id;

  RETURN jsonb_build_object('waiver_id', p_waiver_id, 'version_id', v_version_id, 'version', v_next,
                            'created_new_version', true);
END;
$$;
REVOKE ALL ON FUNCTION public.save_club_waiver(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_club_waiver(uuid, uuid, text, text) TO authenticated, service_role;

CREATE FUNCTION public.retire_club_waiver(p_waiver_id uuid)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_club_id uuid;
BEGIN
  SELECT w.club_id INTO v_club_id FROM public.club_waivers w WHERE w.id = p_waiver_id;
  IF NOT FOUND OR NOT (SELECT private.can_manage_club_waivers(v_club_id)) THEN
    RAISE EXCEPTION 'Only the club''s secretary or a club admin can retire its waivers.'
      USING ERRCODE = '42501';
  END IF;

  -- Shows that already require it keep requiring it until the secretary unticks it there: retiring never
  -- silently removes a requirement.
  UPDATE public.club_waivers
     SET retired_at = now(), retired_by = auth.uid()
   WHERE id = p_waiver_id AND retired_at IS NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.retire_club_waiver(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.retire_club_waiver(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Show: which waivers it requires
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.set_show_waivers(p_show_id uuid, p_waiver_ids uuid[])
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_club_id uuid;
  v_ids uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(p_waiver_ids, '{}'::uuid[])) AS x WHERE x IS NOT NULL);
  v_bad uuid;
BEGIN
  SELECT s.club_id INTO v_club_id FROM public.shows s WHERE s.id = p_show_id;
  IF NOT FOUND OR NOT (SELECT public.can_manage_show(p_show_id)) THEN
    RAISE EXCEPTION 'Only the show''s secretary or a club admin can change its waivers.'
      USING ERRCODE = '42501';
  END IF;

  IF cardinality(v_ids) > 0 AND NOT private.club_waivers_available() THEN
    RAISE EXCEPTION 'Club waivers are not available yet.'
      USING ERRCODE = '55000', HINT = 'club_waivers_unavailable';
  END IF;

  -- Every waiver is this club's. A retired waiver may stay where it is already required, but is not added anew.
  SELECT x INTO v_bad
  FROM unnest(v_ids) AS x
  WHERE NOT EXISTS (
          SELECT 1 FROM public.club_waivers w
          WHERE w.id = x
            AND w.club_id = v_club_id
            AND (w.retired_at IS NULL
                 OR EXISTS (SELECT 1 FROM public.show_waivers sw WHERE sw.show_id = p_show_id AND sw.waiver_id = x))
        )
  LIMIT 1;
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'That waiver is not in this club''s library, or it is retired.' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.show_waivers sw
   WHERE sw.show_id = p_show_id AND NOT (sw.waiver_id = ANY (v_ids));

  INSERT INTO public.show_waivers (show_id, waiver_id, added_by)
  SELECT p_show_id, x, auth.uid() FROM unnest(v_ids) AS x
  ON CONFLICT (show_id, waiver_id) DO NOTHING;

  RETURN cardinality(v_ids);
END;
$$;
REVOKE ALL ON FUNCTION public.set_show_waivers(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_show_waivers(uuid, uuid[]) TO authenticated, service_role;

-- What an exhibitor must accept for a show: the CURRENT version of each required waiver. Any signed-in caller may
-- read it for a show that is not a draft (it is the text she is asked to accept); staff may read a draft's.
-- An empty result means "this show requires no club waivers", never "could not load": a failure raises.
CREATE FUNCTION public.get_show_waivers(p_show_id uuid)
RETURNS TABLE (waiver_id uuid, version_id uuid, version integer, title text, body text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT v.waiver_id, v.id, v.version, v.title, v.body
  FROM public.shows s
  JOIN public.show_waivers sw ON sw.show_id = s.id
  JOIN LATERAL (
    SELECT cv.*
    FROM public.club_waiver_versions cv
    WHERE cv.waiver_id = sw.waiver_id
    ORDER BY cv.version DESC
    LIMIT 1
  ) v ON true
  WHERE s.id = p_show_id
    AND (s.status IS DISTINCT FROM 'draft' OR (SELECT public.can_manage_show(s.id)))
  ORDER BY v.title, v.waiver_id;
$$;
REVOKE ALL ON FUNCTION public.get_show_waivers(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_show_waivers(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Recording an acceptance
-- ---------------------------------------------------------------------------
-- p_method 'online': the caller owns every dog (dogs.owner_id, the same ownership rule submit_show_entries uses)
--   and each version must be its waiver's CURRENT version, because that is the only text the app shows. A stale
--   version raises 55000 with hint waiver_changed: the client reloads the waiver and asks again.
-- p_method 'paper': the caller is a show official (the same rule submit_show_entries uses for desk entries) and
--   holds a signed paper copy. Any version of a required waiver is accepted (it is the version the desk device
--   showed, possibly while offline); the signer is the dog's owner and recorded_by is the staff sign-in.
-- Idempotent: recording the same dog, version and method again returns the existing acceptance and moves its
-- confirmed_at forward, so the entries filed next link to it (see link_entry_waivers).
CREATE FUNCTION public.record_waiver_acceptances(
  p_show_id uuid,
  p_dog_ids uuid[],
  p_waiver_version_ids uuid[],
  p_method text DEFAULT 'online'
)
RETURNS TABLE (acceptance_id uuid, dog_id uuid, waiver_version_id uuid)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_dogs uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(p_dog_ids, '{}'::uuid[])) AS x WHERE x IS NOT NULL);
  v_versions uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(p_waiver_version_ids, '{}'::uuid[])) AS x
                             WHERE x IS NOT NULL);
  v_caller_person_id uuid;
  v_is_official boolean;
  v_bad uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to accept a waiver.' USING ERRCODE = '42501';
  END IF;
  IF p_method IS NULL OR p_method NOT IN ('online', 'paper') THEN
    RAISE EXCEPTION 'invalid acceptance method: %', p_method USING ERRCODE = '22023';
  END IF;
  IF cardinality(v_dogs) = 0 OR cardinality(v_versions) = 0 THEN
    RAISE EXCEPTION 'Name at least one dog and one waiver.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.shows s WHERE s.id = p_show_id) THEN
    RAISE EXCEPTION 'show % not found', p_show_id USING ERRCODE = '22023';
  END IF;

  -- Every version belongs to a waiver this show requires.
  SELECT x INTO v_bad
  FROM unnest(v_versions) AS x
  WHERE NOT EXISTS (
          SELECT 1
          FROM public.club_waiver_versions cv
          JOIN public.show_waivers sw ON sw.waiver_id = cv.waiver_id AND sw.show_id = p_show_id
          WHERE cv.id = x
        )
  LIMIT 1;
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'This show does not ask for that waiver.' USING ERRCODE = '22023', HINT = 'waiver_not_required';
  END IF;

  -- One acceptance per waiver: two versions of the same waiver in one call is a client bug, not a choice.
  IF (SELECT count(DISTINCT cv.waiver_id) FROM public.club_waiver_versions cv WHERE cv.id = ANY (v_versions))
     <> cardinality(v_versions) THEN
    RAISE EXCEPTION 'Accept one version of each waiver.' USING ERRCODE = '22023';
  END IF;

  SELECT p.id INTO v_caller_person_id FROM public.people p WHERE p.auth_user_id = auth.uid();

  IF p_method = 'online' THEN
    SELECT x INTO v_bad
    FROM unnest(v_dogs) AS x
    WHERE NOT EXISTS (
            SELECT 1 FROM public.dogs d
            JOIN public.people p ON p.id = d.owner_id
            WHERE d.id = x AND p.auth_user_id = auth.uid()
          )
    LIMIT 1;
    IF v_bad IS NOT NULL THEN
      RAISE EXCEPTION 'caller does not own dog %', v_bad USING ERRCODE = '42501';
    END IF;

    SELECT x INTO v_bad
    FROM unnest(v_versions) AS x
    JOIN public.club_waiver_versions cv ON cv.id = x
    WHERE cv.version < (SELECT max(l.version) FROM public.club_waiver_versions l WHERE l.waiver_id = cv.waiver_id)
    LIMIT 1;
    IF v_bad IS NOT NULL THEN
      RAISE EXCEPTION 'The club changed this waiver while you were entering. Read the new version and accept it again.'
        USING ERRCODE = '55000', HINT = 'waiver_changed';
    END IF;
  ELSE
    v_is_official := (
      public.is_site_admin()
      OR public.is_show_secretary(p_show_id)
      OR public.is_show_club_admin(p_show_id)
    );
    IF NOT v_is_official THEN
      RAISE EXCEPTION 'Only show staff can record a paper waiver.' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM unnest(v_dogs) AS x WHERE NOT EXISTS (SELECT 1 FROM public.dogs d WHERE d.id = x)) THEN
      RAISE EXCEPTION 'dog not found' USING ERRCODE = '22023';
    END IF;
    -- A paper waiver names who signed it. The signer is the dog's owner, so a dog with no owner on file cannot
    -- have one recorded until the owner is added (Codex PR 5280, P2).
    IF EXISTS (SELECT 1 FROM public.dogs d WHERE d.id = ANY (v_dogs) AND d.owner_id IS NULL) THEN
      RAISE EXCEPTION 'Add the dog''s owner before recording a paper waiver: the owner is the person who signed it.'
        USING ERRCODE = '22023', HINT = 'waiver_signer_missing';
    END IF;
  END IF;

  INSERT INTO public.waiver_acceptances
    (show_id, dog_id, waiver_id, waiver_version_id, signer_person_id, method, recorded_by)
  SELECT p_show_id,
         d.id,
         cv.waiver_id,
         cv.id,
         CASE WHEN p_method = 'online' THEN v_caller_person_id ELSE d.owner_id END,
         p_method,
         auth.uid()
  FROM unnest(v_dogs) AS dx(id)
  JOIN public.dogs d ON d.id = dx.id
  CROSS JOIN unnest(v_versions) AS vx(id)
  JOIN public.club_waiver_versions cv ON cv.id = vx.id
  ON CONFLICT (show_id, dog_id, waiver_version_id, method) DO UPDATE
    SET confirmed_at = GREATEST(public.waiver_acceptances.confirmed_at, clock_timestamp());

  RETURN QUERY
  SELECT a.id, a.dog_id, a.waiver_version_id
  FROM public.waiver_acceptances a
  WHERE a.show_id = p_show_id
    AND a.dog_id = ANY (v_dogs)
    AND a.waiver_version_id = ANY (v_versions)
    AND a.method = p_method
  ORDER BY a.dog_id, a.waiver_version_id;
END;
$$;
REVOKE ALL ON FUNCTION public.record_waiver_acceptances(uuid, uuid[], uuid[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_waiver_acceptances(uuid, uuid[], uuid[], text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Entries: the one rule, and the link
-- ---------------------------------------------------------------------------
-- The titles of the waivers a show requires that the dog has not accepted, or NULL when it is covered.
CREATE FUNCTION private.entry_waivers_missing(p_show_id uuid, p_dog_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT string_agg(v.title, ', ' ORDER BY v.title)
  FROM public.show_waivers sw
  JOIN LATERAL (
    SELECT cv.title FROM public.club_waiver_versions cv
    WHERE cv.waiver_id = sw.waiver_id ORDER BY cv.version DESC LIMIT 1
  ) v ON true
  WHERE sw.show_id = p_show_id
    AND NOT EXISTS (
          SELECT 1 FROM public.waiver_acceptances a
          WHERE a.show_id = p_show_id AND a.dog_id = p_dog_id AND a.waiver_id = sw.waiver_id
        );
$$;
REVOKE ALL ON FUNCTION private.entry_waivers_missing(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Refuse when a signed-in caller who could file this entry (a show manager, or the dog's owner through an entry
-- function) would put an uncovered dog into a show that requires waivers. Anyone else is left to the entries
-- policies, so the refusal never tells a stranger whether a dog has a waiver on file (Codex PR 5280, P2).
CREATE FUNCTION private.check_entry_waivers(p_show_id uuid, p_dog_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_missing text;
BEGIN
  IF auth.uid() IS NULL OR p_show_id IS NULL OR p_dog_id IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.show_waivers sw WHERE sw.show_id = p_show_id) THEN
    RETURN;
  END IF;

  IF NOT (
       (SELECT public.can_manage_show(p_show_id))
       OR EXISTS (SELECT 1 FROM public.dogs d JOIN public.people p ON p.id = d.owner_id
                  WHERE d.id = p_dog_id AND p.auth_user_id = auth.uid())
     ) THEN
    RETURN;
  END IF;

  v_missing := private.entry_waivers_missing(p_show_id, p_dog_id);
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'Accept the club''s waivers for this show before entering: %', v_missing
      USING ERRCODE = '23514', HINT = 'waiver_required';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.check_entry_waivers(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.enforce_entry_waivers()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old public.entries;
BEGIN
  IF auth.uid() IS NULL OR NEW.deleted_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- A move (move-up, class change) keeps the dog's acceptance only when it really is the same dog at the same
    -- show; any other moved_from_entry_id is checked like a new entry (Codex PR 5280, P1).
    IF NEW.moved_from_entry_id IS NOT NULL AND EXISTS (
         SELECT 1 FROM public.entries src
         WHERE src.id = NEW.moved_from_entry_id AND src.dog_id = NEW.dog_id AND src.show_id = NEW.show_id
       ) THEN
      RETURN NEW;
    END IF;

    -- An upsert of an entry that already exists becomes an update after this trigger. It is not a new entry when
    -- the stored row is the same dog at the same show and not deleted; the update trigger below rechecks a change.
    SELECT * INTO v_old FROM public.entries e WHERE e.id = NEW.id;
    IF FOUND AND v_old.dog_id IS NOT DISTINCT FROM NEW.dog_id AND v_old.show_id IS NOT DISTINCT FROM NEW.show_id
       AND v_old.deleted_at IS NULL THEN
      RETURN NEW;
    END IF;
  ELSE
    -- UPDATE: only a new dog, a new show or a restored entry needs a waiver it did not need before.
    IF NEW.dog_id IS NOT DISTINCT FROM OLD.dog_id AND NEW.show_id IS NOT DISTINCT FROM OLD.show_id
       AND NOT (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL) THEN
      RETURN NEW;
    END IF;
  END IF;

  PERFORM private.check_entry_waivers(NEW.show_id, NEW.dog_id);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.enforce_entry_waivers() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER entries_enforce_waivers
  BEFORE INSERT ON public.entries
  FOR EACH ROW EXECUTE FUNCTION private.enforce_entry_waivers();

CREATE TRIGGER entries_enforce_waivers_on_change
  BEFORE UPDATE OF dog_id, show_id, deleted_at ON public.entries
  FOR EACH ROW EXECUTE FUNCTION private.enforce_entry_waivers();

-- Link the new entry to the acceptance used for it, for every caller (card fulfilment included), so the accepted
-- copy names the entries it covered at the time they were filed. "Used for it" is the acceptance of each required
-- waiver most recently recorded for this dog and show (confirmed_at): every filing path records its acceptances
-- right before filing, and recording again moves confirmed_at forward. Never inferred from the version number
-- (Codex PR 5280, P1: a paper version 1 recorded after an online version 2 must link to the paper version 1).
CREATE FUNCTION private.link_entry_waivers()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.show_id IS NULL OR NEW.dog_id IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.show_waivers sw WHERE sw.show_id = NEW.show_id) THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.waiver_acceptance_entries (acceptance_id, entry_id)
  SELECT latest.id, NEW.id
  FROM public.show_waivers sw
  JOIN LATERAL (
    SELECT a.id
    FROM public.waiver_acceptances a
    WHERE a.show_id = NEW.show_id AND a.dog_id = NEW.dog_id AND a.waiver_id = sw.waiver_id
    ORDER BY a.confirmed_at DESC, a.created_at DESC, a.id
    LIMIT 1
  ) latest ON true
  WHERE sw.show_id = NEW.show_id
  ON CONFLICT (acceptance_id, entry_id) DO NOTHING;

  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.link_entry_waivers() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER entries_link_waivers
  AFTER INSERT ON public.entries
  FOR EACH ROW EXECUTE FUNCTION private.link_entry_waivers();


COMMIT;
