-- MYK9-3763: a secretary may change or remove only the judge qualifications they added.
--
-- Owner decision, 2026-12-29 (supersedes the change/remove half of MYK9-354): a secretary of
-- an approved club may still ADD a qualification for any judge; changing or removing one is
-- for the account that added it, or a site admin. Rows that predate this have no recorded
-- author, so only a site admin may change them. A judge's own number stays with
-- set_my_judge_numbers (MYK9-970).
--
-- Authorship lives in a private table: judge_qualifications is readable by every signed-in
-- account, which must not learn who added a row. A client asks only "did I add this?".

CREATE TABLE IF NOT EXISTS private.judge_qualification_authors (
  qualification_id uuid PRIMARY KEY
    REFERENCES public.judge_qualifications (id) ON DELETE CASCADE,
  auth_user_id uuid NOT NULL
);

COMMENT ON TABLE private.judge_qualification_authors IS
  'Which sign-in added each judge qualification (MYK9-3763). Written by trigger only. No row: only a site admin may change that qualification.';

REVOKE ALL ON private.judge_qualification_authors FROM PUBLIC, anon, authenticated;
GRANT ALL ON private.judge_qualification_authors TO service_role;
ALTER TABLE private.judge_qualification_authors ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.record_judge_qualification_author()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    INSERT INTO private.judge_qualification_authors (qualification_id, auth_user_id)
    VALUES (NEW.id, auth.uid());
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.record_judge_qualification_author() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS judge_qualifications_record_author ON public.judge_qualifications;
CREATE TRIGGER judge_qualifications_record_author
  AFTER INSERT ON public.judge_qualifications
  FOR EACH ROW EXECUTE FUNCTION private.record_judge_qualification_author();

-- Also a PostgREST computed column: select=*,added_by_me.
CREATE OR REPLACE FUNCTION public.added_by_me(q public.judge_qualifications)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM private.judge_qualification_authors AS a
    WHERE a.qualification_id = q.id
      AND a.auth_user_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.added_by_me(public.judge_qualifications) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.added_by_me(public.judge_qualifications) TO authenticated, service_role;

DROP POLICY IF EXISTS judge_qualifications_update ON public.judge_qualifications;
CREATE POLICY judge_qualifications_update ON public.judge_qualifications
  FOR UPDATE TO authenticated
  USING (
    public.has_role('site_admin')
    OR (public.has_role('secretary') AND public.added_by_me(judge_qualifications))
  )
  WITH CHECK (
    public.has_role('site_admin')
    OR (public.has_role('secretary') AND public.added_by_me(judge_qualifications))
  );

-- Same body as 20261128033300 (MYK9-2393) plus ownership: for a caller who is not a site
-- admin, the UPDATE and DELETE touch only rows that caller added. Other rows stay as they are
-- whether or not the payload knows about them, so a stale list cannot remove or block on
-- them. A payload that names someone else's row is refused, so no edit is silently dropped.
CREATE OR REPLACE FUNCTION public.replace_judge_qualifications(
  p_person_id uuid,
  p_qualifications jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_site_admin boolean := public.is_site_admin();
BEGIN
  IF NOT (
    v_site_admin
    OR public.has_role('secretary')
  ) THEN
    RAISE EXCEPTION 'Not authorized to replace judge qualifications';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(COALESCE(p_qualifications, '[]'::jsonb)) AS q(person_id uuid)
    WHERE q.person_id IS DISTINCT FROM p_person_id
  ) THEN
    RAISE EXCEPTION 'Qualification person_id does not match target person';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(COALESCE(p_qualifications, '[]'::jsonb)) AS q(id uuid)
    WHERE q.id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM public.judge_qualifications AS jq
        WHERE jq.id = q.id
          AND jq.person_id = p_person_id
      )
  ) THEN
    RAISE EXCEPTION 'Qualification id does not belong to target person';
  END IF;

  IF NOT v_site_admin AND EXISTS (
    SELECT 1
    FROM public.judge_qualifications AS jq
    JOIN jsonb_to_recordset(COALESCE(p_qualifications, '[]'::jsonb)) AS q(id uuid)
      ON q.id = jq.id
    WHERE NOT public.added_by_me(jq)
  ) THEN
    RAISE EXCEPTION 'Only the person who added a qualification, or a site admin, can change or remove it';
  END IF;

  UPDATE public.judge_qualifications AS jq
  SET
    organization = q.organization,
    qualification_level = q.qualification_level,
    disciplines = q.disciplines,
    judge_number = q.judge_number,
    date_obtained = q.date_obtained,
    expiration_date = q.expiration_date,
    is_active = COALESCE(q.is_active, jq.is_active),
    -- The form status reconciles suspension data the way suspend/reinstate do: Active or
    -- Expired clears it, Suspended keeps the existing date (or starts today), no status
    -- leaves it alone, so an unchanged row round-trips untouched.
    suspension_date = CASE
      WHEN q.status = 'Suspended' THEN COALESCE(jq.suspension_date, current_date)
      WHEN q.status IN ('Active', 'Expired') THEN NULL
      ELSE jq.suspension_date
    END,
    suspension_reason = CASE
      WHEN q.status IN ('Active', 'Expired') THEN NULL
      ELSE jq.suspension_reason
    END,
    updated_at = now()
  FROM jsonb_to_recordset(COALESCE(p_qualifications, '[]'::jsonb)) AS q(
    id uuid,
    organization text,
    qualification_level text,
    disciplines text[],
    judge_number text,
    date_obtained date,
    expiration_date date,
    is_active boolean,
    status text
  )
  WHERE q.id IS NOT NULL
    AND jq.id = q.id
    AND jq.person_id = p_person_id
    AND (v_site_admin OR public.added_by_me(jq));

  DELETE FROM public.judge_qualifications AS jq
  WHERE jq.person_id = p_person_id
    AND (v_site_admin OR public.added_by_me(jq))
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_to_recordset(COALESCE(p_qualifications, '[]'::jsonb)) AS q(id uuid)
      WHERE q.id = jq.id
    );

  INSERT INTO public.judge_qualifications (
    person_id,
    organization,
    qualification_level,
    disciplines,
    judge_number,
    date_obtained,
    expiration_date,
    is_active,
    suspension_date
  )
  SELECT
    q.person_id,
    q.organization,
    q.qualification_level,
    q.disciplines,
    q.judge_number,
    q.date_obtained,
    q.expiration_date,
    COALESCE(q.is_active, true),
    CASE WHEN q.status = 'Suspended' THEN current_date END
  FROM jsonb_to_recordset(COALESCE(p_qualifications, '[]'::jsonb)) AS q(
    id uuid,
    person_id uuid,
    organization text,
    qualification_level text,
    disciplines text[],
    judge_number text,
    date_obtained date,
    expiration_date date,
    is_active boolean,
    status text
  )
  WHERE q.id IS NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_judge_qualifications(uuid, jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.replace_judge_qualifications(uuid, jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.replace_judge_qualifications(uuid, jsonb) TO authenticated;

COMMENT ON FUNCTION public.replace_judge_qualifications(uuid, jsonb) IS
  'Saves a person''s judge qualification list: updates rows by id (form-owned columns only), inserts rows without an id, deletes rows absent from the payload. Secretaries and site admins only. For a secretary it updates and deletes only rows they added: others are left alone, and naming one is refused (MYK9-354, MYK9-2393, MYK9-3763).';
