-- MYK9-3064 (PR 3a): exhibitors sign club waivers by typing their full name once per checkout.
--
-- Richard, 2026-12-15 (decision card): an online acceptance is the exhibitor typing her full name once per
-- checkout, instead of a tick box per waiver. The typed name is kept on every acceptance it covers. The
-- safeguards approved on 2026-12-15 03:02Z stand: an online acceptance is only ever of the CURRENT version (the
-- text the app showed); a stale version is refused (55000 waiver_changed) and nothing is recorded.
--
-- waiver_acceptances.signed_name: the name as typed (trimmed, spaces collapsed, at most 200 characters).
-- Required for an online acceptance; optional for a paper copy (the desk may type the name printed on the
-- form). It is part of an acceptance's identity: a retry with the same name returns the existing rows, a
-- different name is a new acceptance with its own row. Immutable like every other column.
--
-- record_waiver_acceptances gains p_signed_name (default NULL); the five-argument version is replaced. An online
-- call without a name of at least 2 characters is refused with 22023 HINT waiver_name_missing. No online
-- acceptance exists yet (the library is unavailable to clubs, private.club_waivers_available() is false), so
-- the CHECK is validated immediately.
--
-- Rollback: DROP FUNCTION public.record_waiver_acceptances(uuid, uuid[], uuid[], text, uuid, text); re-create the
-- five-argument function from 20261215042300; ALTER TABLE public.waiver_acceptances DROP COLUMN signed_name;

ALTER TABLE public.waiver_acceptances ADD COLUMN signed_name text;
ALTER TABLE public.waiver_acceptances
  ADD CONSTRAINT waiver_acceptances_signed_name_length CHECK (signed_name IS NULL OR char_length(signed_name) BETWEEN 2 AND 200),
  ADD CONSTRAINT waiver_acceptances_online_signed_check CHECK (method <> 'online' OR signed_name IS NOT NULL);

COMMENT ON COLUMN public.waiver_acceptances.signed_name IS
  'MYK9-3064: the full name typed as the signature (online: required, by the exhibitor at checkout; paper: optional, the name on the signed form as the desk typed it).';

DROP FUNCTION public.record_waiver_acceptances(uuid, uuid[], uuid[], text, uuid);

-- From 20261215042300 (the only definition). Changed: p_signed_name; online requires it; the typed name is stored
-- and is part of the retry identity.
CREATE FUNCTION public.record_waiver_acceptances(
  p_show_id uuid,
  p_dog_ids uuid[],
  p_waiver_version_ids uuid[],
  p_method text DEFAULT 'online',
  p_signer_person_id uuid DEFAULT NULL,
  p_signed_name text DEFAULT NULL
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
  -- The captured signer as the live person it now stands for: a replay that still carries a person id from
  -- before a person merge records against the kept record, where the earlier acceptance already moved
  -- (Codex PR 5280 r4).
  v_signer uuid := private.person_merge_resolve(p_signer_person_id);
  v_is_official boolean;
  v_bad uuid;
  -- The name as typed: every run of whitespace collapsed to one space, then trimmed; blank is no name.
  v_name text := NULLIF(btrim(regexp_replace(COALESCE(p_signed_name, ''), '\s+', ' ', 'g')), '');
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to accept a waiver.' USING ERRCODE = '42501';
  END IF;
  IF p_method IS NULL OR p_method NOT IN ('online', 'paper') THEN
    RAISE EXCEPTION 'invalid acceptance method: %', p_method USING ERRCODE = '22023';
  END IF;
  IF char_length(v_name) NOT BETWEEN 2 AND 200 THEN
    RAISE EXCEPTION 'Type a full name of 2 to 200 characters.' USING ERRCODE = '22023', HINT = 'waiver_name_missing';
  END IF;
  -- An online acceptance is a typed-name signature (Richard, 2026-12-15): no name, no acceptance.
  IF p_method = 'online' AND (v_name IS NULL OR char_length(v_name) < 2) THEN
    RAISE EXCEPTION 'Type your full name to accept the club waivers.'
      USING ERRCODE = '22023', HINT = 'waiver_name_missing';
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
    -- A paper waiver names who signed it, as the desk captured it (Codex PR 5280 r2 and r3).
    IF v_signer IS NULL
       OR NOT EXISTS (SELECT 1 FROM public.people p WHERE p.id = v_signer AND p.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'Name the person who signed the paper waiver.'
        USING ERRCODE = '22023', HINT = 'waiver_signer_missing';
    END IF;
  END IF;

  IF p_method = 'online' AND v_caller_person_id IS NULL THEN
    RAISE EXCEPTION 'Your account has no person record, so it cannot accept a waiver.' USING ERRCODE = '42501';
  END IF;
  IF p_method = 'online' AND v_signer IS DISTINCT FROM NULL AND v_signer IS DISTINCT FROM v_caller_person_id THEN
    RAISE EXCEPTION 'An online waiver is accepted by the person signed in.' USING ERRCODE = '42501';
  END IF;

  -- Serialize recordings for each dog at this show, so two retries cannot both miss the other and insert twice.
  PERFORM pg_advisory_xact_lock(hashtextextended('waiver:' || p_show_id::text || ':' || x::text, 0))
  FROM unnest(v_dogs) AS x
  ORDER BY x;

  RETURN QUERY
  WITH wanted AS (
    SELECT d.id AS dog_id,
           cv.waiver_id,
           cv.id AS waiver_version_id,
           CASE WHEN p_method = 'online' THEN v_caller_person_id ELSE v_signer END AS signer_person_id
    FROM unnest(v_dogs) AS dx(id)
    JOIN public.dogs d ON d.id = dx.id
    CROSS JOIN unnest(v_versions) AS vx(id)
    JOIN public.club_waiver_versions cv ON cv.id = vx.id
  ),
  inserted AS (
    INSERT INTO public.waiver_acceptances
      (show_id, dog_id, waiver_id, waiver_version_id, signer_person_id, method, recorded_by, signed_name)
    SELECT p_show_id, w.dog_id, w.waiver_id, w.waiver_version_id, w.signer_person_id, p_method, auth.uid(), v_name
    FROM wanted w
    WHERE NOT EXISTS (
            SELECT 1 FROM public.waiver_acceptances a
            WHERE a.show_id = p_show_id AND a.dog_id = w.dog_id AND a.waiver_version_id = w.waiver_version_id
              AND a.method = p_method AND a.signer_person_id = w.signer_person_id AND a.recorded_by = auth.uid()
              AND a.signed_name IS NOT DISTINCT FROM v_name
          )
    RETURNING id, dog_id, waiver_version_id
  )
  SELECT i.id, i.dog_id, i.waiver_version_id FROM inserted i
  UNION ALL
  SELECT a.id, a.dog_id, a.waiver_version_id
  FROM wanted w
  JOIN public.waiver_acceptances a
    ON a.show_id = p_show_id AND a.dog_id = w.dog_id AND a.waiver_version_id = w.waiver_version_id
   AND a.method = p_method AND a.signer_person_id = w.signer_person_id AND a.recorded_by = auth.uid()
   AND a.signed_name IS NOT DISTINCT FROM v_name
  ORDER BY 2, 3;
END;
$$;
REVOKE ALL ON FUNCTION public.record_waiver_acceptances(uuid, uuid[], uuid[], text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_waiver_acceptances(uuid, uuid[], uuid[], text, uuid, text) TO authenticated, service_role;
