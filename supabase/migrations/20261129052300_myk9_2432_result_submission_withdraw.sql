-- MYK9-2432: undo "Mark as submitted", keeping the record and the reason (owner option 1).
--
-- A secretary who taps "Mark as submitted" by mistake recorded a filing that never happened, and
-- result_submissions had no update path, so the Finish the show list, the close step and the
-- registry deadline reminder all read the results as in with no way out. This adds a withdrawal
-- on the row itself instead of a delete: the record stays, and says who undid it, when and why.
--
-- COLUMNS. withdrawn_at / withdrawn_by / withdrawn_reason are all set or all null, and a set
-- reason is never blank (result_submissions_withdrawn_all_or_none). withdrawn_by is a people.id,
-- like submitted_by (126_result_submissions.sql): people.id is never auth.uid(), so the RPC
-- resolves the caller's people row through people.auth_user_id (UNIQUE since 012). Same FK
-- semantics as submitted_by (no ON DELETE action): SET NULL would break the all-or-none check.
-- Every reader of "results are in" skips a row with withdrawn_at set.
--
-- WRITE PATH. No UPDATE policy is added: the table is FORCE RLS with SELECT and INSERT policies
-- only, so an authenticated UPDATE still changes nothing. The one write is
-- withdraw_result_submission(), SECURITY DEFINER with an empty search_path. It authorizes with
-- the predicate the INSERT policy uses (secretary_admin_insert_result_submissions,
-- 20260912171500): show_id IN (SELECT public.trial_secretary_show_ids()), which is a club-scoped
-- secretary of the show's club or a site admin. Whoever may record a submission may undo one;
-- a club admin, who may read the history (20260924051700) but not record, may not undo.
--
-- It refuses: no signed-in caller, a blank reason, a reason over 500 characters, a row the caller
-- cannot record for (or that does not exist, with the same answer), a row that is not a
-- "Mark as submitted" record (status 'submitted'; an emailed 'sent' file did reach the registry
-- and cannot be taken back here), a row already undone, and a caller with no people row.
--
-- result_submissions is in no replication set and no realtime publication, so nothing else moves.
--
-- Behavioral coverage: supabase/tests/myk9_2432_result_submission_withdraw_test.sql.
--
-- MIGRATION FILE ONLY. `supabase db push` is still required after merge.

BEGIN;

ALTER TABLE public.result_submissions
  ADD COLUMN withdrawn_at timestamptz,
  ADD COLUMN withdrawn_by uuid REFERENCES public.people(id),
  ADD COLUMN withdrawn_reason text;

ALTER TABLE public.result_submissions
  ADD CONSTRAINT result_submissions_withdrawn_all_or_none CHECK (
    (withdrawn_at IS NULL AND withdrawn_by IS NULL AND withdrawn_reason IS NULL)
    OR (
      withdrawn_at IS NOT NULL
      AND withdrawn_by IS NOT NULL
      AND withdrawn_reason IS NOT NULL
      AND btrim(withdrawn_reason) <> ''
    )
  );

CREATE INDEX result_submissions_withdrawn_by_fk_idx
  ON public.result_submissions (withdrawn_by);

COMMENT ON COLUMN public.result_submissions.withdrawn_at IS
  'MYK9-2432: when a "Mark as submitted" record was undone. Set = the results are NOT in for '
  'every reader. Written only by withdraw_result_submission().';
COMMENT ON COLUMN public.result_submissions.withdrawn_by IS
  'MYK9-2432: the people.id (never auth.uid()) of who undid the record.';
COMMENT ON COLUMN public.result_submissions.withdrawn_reason IS
  'MYK9-2432: why the record was undone, as the secretary wrote it. Never blank.';

CREATE OR REPLACE FUNCTION public.withdraw_result_submission(p_submission_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_reason text := btrim(coalesce(p_reason, ''));
  v_status text;
  v_withdrawn_at timestamptz;
  v_person_id uuid;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Sign in to undo a submission record.' USING ERRCODE = '42501';
  END IF;

  IF v_reason = '' THEN
    RAISE EXCEPTION 'Say why this record is being undone.' USING ERRCODE = '22023';
  END IF;

  IF char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'Keep the reason to 500 characters or fewer.' USING ERRCODE = '22023';
  END IF;

  -- The INSERT policy's own predicate, checked before the row is locked so a caller who may not
  -- record for this show cannot hold a lock on its rows. A missing row gets the same answer.
  IF NOT EXISTS (
    SELECT 1
    FROM public.result_submissions rs
    WHERE rs.id = p_submission_id
      AND rs.show_id IN (SELECT public.trial_secretary_show_ids())
  ) THEN
    RAISE EXCEPTION 'You cannot undo this submission record.' USING ERRCODE = '42501';
  END IF;

  SELECT rs.status, rs.withdrawn_at
    INTO v_status, v_withdrawn_at
  FROM public.result_submissions rs
  WHERE rs.id = p_submission_id
  FOR UPDATE;

  IF v_status IS DISTINCT FROM 'submitted' THEN
    RAISE EXCEPTION 'Only a record marked as submitted can be undone.' USING ERRCODE = '22023';
  END IF;

  IF v_withdrawn_at IS NOT NULL THEN
    RAISE EXCEPTION 'This submission record was already undone.' USING ERRCODE = '55000';
  END IF;

  SELECT p.id INTO v_person_id
  FROM public.people p
  WHERE p.auth_user_id = (SELECT auth.uid());

  IF v_person_id IS NULL THEN
    RAISE EXCEPTION 'Your profile was not found.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.result_submissions
     SET withdrawn_at = now(),
         withdrawn_by = v_person_id,
         withdrawn_reason = v_reason
   WHERE id = p_submission_id;
END;
$$;

COMMENT ON FUNCTION public.withdraw_result_submission(uuid, text) IS
  'MYK9-2432: undo a "Mark as submitted" record, keeping it with who, when and why. Authorized '
  'by the result_submissions INSERT policy predicate (trial_secretary_show_ids()). Refuses a '
  'blank reason, a non-submitted row and an already-undone row.';

REVOKE ALL ON FUNCTION public.withdraw_result_submission(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.withdraw_result_submission(uuid, text) TO authenticated;

-- A record is born standing. The INSERT policy lets a secretary write rows on her own shows,
-- so without this a client could insert a row already marked undone, naming any person as
-- withdrawn_by. The RPC above is the only way a record becomes undone.
CREATE OR REPLACE FUNCTION private.result_submissions_born_standing()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.withdrawn_at IS NOT NULL OR NEW.withdrawn_by IS NOT NULL
     OR NEW.withdrawn_reason IS NOT NULL THEN
    RAISE EXCEPTION 'A new submission record cannot already be undone'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.result_submissions_born_standing() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_result_submissions_born_standing
  BEFORE INSERT ON public.result_submissions
  FOR EACH ROW EXECUTE FUNCTION private.result_submissions_born_standing();

COMMIT;
