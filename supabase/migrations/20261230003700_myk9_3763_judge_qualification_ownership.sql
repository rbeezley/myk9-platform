-- MYK9-3763: a secretary may change or remove only the judge qualifications they added.
--
-- Owner decision, 2026-12-29 (supersedes the change/remove half of MYK9-354): a secretary of
-- an approved club may still ADD a qualification for any judge; changing or removing one is
-- for the account that added it, or a site admin. Rows that predate this have no recorded
-- author, so only a site admin may change them. A judge's own number stays with
-- set_my_judge_numbers (MYK9-970).

ALTER TABLE public.judge_qualifications ADD COLUMN IF NOT EXISTS added_by uuid;

COMMENT ON COLUMN public.judge_qualifications.added_by IS
  'auth.users id of the account that added the row. Set by trigger; no client may choose or change it. NULL: only a site admin may change the row (MYK9-3763).';

CREATE OR REPLACE FUNCTION public.set_judge_qualification_added_by()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.added_by := auth.uid();
  ELSE
    NEW.added_by := OLD.added_by;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_judge_qualification_added_by() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS judge_qualifications_set_added_by ON public.judge_qualifications;
CREATE TRIGGER judge_qualifications_set_added_by
  BEFORE INSERT OR UPDATE ON public.judge_qualifications
  FOR EACH ROW EXECUTE FUNCTION public.set_judge_qualification_added_by();

DROP POLICY IF EXISTS judge_qualifications_update ON public.judge_qualifications;
CREATE POLICY judge_qualifications_update ON public.judge_qualifications
  FOR UPDATE TO authenticated
  USING (
    public.has_role('site_admin')
    OR (public.has_role('secretary') AND added_by = (SELECT auth.uid()))
  )
  WITH CHECK (
    public.has_role('site_admin')
    OR (public.has_role('secretary') AND added_by = (SELECT auth.uid()))
  );

-- Same body as 20261128033300 (MYK9-2393) with these changes: a payload row marked "keep" is
-- left exactly as it is; an id may appear only once; and a caller who is not a site admin must
-- keep every row they did not add. The check refuses rather than silently skipping, so no edit
-- is lost unannounced. The UPDATE and DELETE carry the ownership condition themselves, so a row
-- another account commits while a save runs is left alone.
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

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(COALESCE(p_qualifications, '[]'::jsonb)) AS q(id uuid)
    WHERE q.id IS NOT NULL
    GROUP BY q.id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Qualification id is listed more than once';
  END IF;

  IF NOT v_site_admin AND EXISTS (
    SELECT 1
    FROM public.judge_qualifications AS jq
    WHERE jq.person_id = p_person_id
      AND jq.added_by IS DISTINCT FROM auth.uid()
      AND NOT EXISTS (
        SELECT 1
        FROM jsonb_to_recordset(COALESCE(p_qualifications, '[]'::jsonb)) AS q(id uuid, keep boolean)
        WHERE q.id = jq.id AND q.keep IS TRUE
      )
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
    status text,
    keep boolean
  )
  WHERE q.id IS NOT NULL
    AND q.keep IS NOT TRUE
    AND jq.id = q.id
    AND jq.person_id = p_person_id
    AND (v_site_admin OR jq.added_by = auth.uid());

  DELETE FROM public.judge_qualifications AS jq
  WHERE jq.person_id = p_person_id
    AND (v_site_admin OR jq.added_by = auth.uid())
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
  'Saves a person''s judge qualification list: updates rows by id (form-owned columns only), inserts rows without an id, deletes rows absent from the payload. A row sent with "keep": true is not touched. Secretaries and site admins only; a secretary must keep every row they did not add (MYK9-354, MYK9-2393, MYK9-3763).';

-- MYK9-2883: every column naming a person or sign-in has a merge rule. The right to change a
-- row belongs to the sign-in that added it, so a person merge leaves it alone.
INSERT INTO private.person_merge_column_map (table_name, column_name, refers_to, rule, note) VALUES
  ('judge_qualifications', 'added_by', 'sign_in', 'stays', 'who added it (MYK9-3763)');
