-- MYK9-3832: keep who accepted a registry's entry agreement (AKC, UKC, ASCA), when, and which wording.
--
-- Until now the tick only gated the Submit button, so a club had no record. UKC and AKC treat an unsigned entry
-- form as invalid.
--
-- One row per acceptance, per dog and show, as for club waivers (20261215042300): no link to an entry row, because
-- which acceptance "belongs" to which entry can only be guessed once card, desk and offline filings interleave.
-- Every row keeps the full wording, so a later edit of organization_agreements never changes what was accepted.
--
--   online  the exhibitor ticked it signed in as the dog's owner or co-owner; the wording must be the current one.
--   paper   show staff keyed a signed paper form and confirmed it; signer is the dog's owner as the desk had it
--           when she confirmed, recorded_by the staff sign-in. It never says the exhibitor ticked online. Staff can
--           only name a dog they can already see (the arms of dogs_select, MYK9-3411), so a record never
--           reveals an owner the directory hides.
--
-- acceptance_id is chosen by the app when the box is ticked and reused by every retry and offline upload, so a
-- retry adds nothing and a new tick is a new record. accepted_at is when it was ticked (paper: the desk's clock,
-- never later than the upload; online: the server's), created_at when the server received it.
--
-- Recording does not gate entries: no trigger refuses an entry without a row. The app records before it files or
-- pays, and an offline desk queues the row beside the entry without holding the entry back.
--
-- No foreign keys on purpose: an accepted copy must outlive the show, dog and person it names, and a new edge into
-- dogs would block deleting any dog that was ever entered.
--
-- Behavioral test: supabase/tests/myk9_3832_entry_agreement_acceptances_test.sql.
-- Rollback: DROP FUNCTION public.record_entry_agreement(uuid, uuid, uuid[], text, text, uuid[], timestamptz),
-- public.get_show_entry_agreements(uuid, uuid[]); DROP TABLE public.entry_agreement_acceptances;
-- DROP FUNCTION private.entry_agreement_acceptances_immutable();
-- DELETE FROM private.person_merge_column_map WHERE table_name = 'entry_agreement_acceptances';

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TABLE public.entry_agreement_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  acceptance_id uuid NOT NULL,
  show_id uuid NOT NULL,
  dog_id uuid NOT NULL,
  organization text NOT NULL,
  agreement_text text NOT NULL,
  signer_person_id uuid,
  method text NOT NULL,
  recorded_by uuid NOT NULL,
  accepted_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT entry_agreement_acceptances_once UNIQUE (acceptance_id, dog_id),
  CONSTRAINT entry_agreement_acceptances_method_check CHECK (method IN ('online', 'paper')),
  -- A dog with no owner on file can still be entered from its paper form; an online tick always has a signer.
  CONSTRAINT entry_agreement_acceptances_online_signer_check CHECK (method <> 'online' OR signer_person_id IS NOT NULL)
);
CREATE INDEX entry_agreement_acceptances_show_dog_idx ON public.entry_agreement_acceptances (show_id, dog_id);
CREATE INDEX entry_agreement_acceptances_signer_idx ON public.entry_agreement_acceptances (signer_person_id)
  WHERE signer_person_id IS NOT NULL;

COMMENT ON TABLE public.entry_agreement_acceptances IS
  'MYK9-3832: one acceptance of a registry''s entry agreement for one dog at one show, with the exact wording. online = the owner or co-owner ticked it in the app; paper = staff confirmed a signed paper form. Never edited except by a person merge moving the signer.';

ALTER TABLE public.entry_agreement_acceptances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entry_agreement_acceptances FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.entry_agreement_acceptances FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.entry_agreement_acceptances TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.entry_agreement_acceptances TO service_role;

CREATE POLICY entry_agreement_acceptances_secretary_select ON public.entry_agreement_acceptances
  FOR SELECT TO authenticated
  USING ((SELECT public.is_show_secretary(show_id)));

CREATE FUNCTION private.entry_agreement_acceptances_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF (to_jsonb(NEW) - 'signer_person_id') IS DISTINCT FROM (to_jsonb(OLD) - 'signer_person_id')
     OR (NEW.signer_person_id IS NULL AND OLD.signer_person_id IS NOT NULL) THEN
    RAISE EXCEPTION 'An entry agreement acceptance is a record and is never changed.'
      USING ERRCODE = '55000', HINT = 'entry_agreement_immutable';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.entry_agreement_acceptances_immutable() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER entry_agreement_acceptances_immutable
  BEFORE UPDATE ON public.entry_agreement_acceptances
  FOR EACH ROW EXECUTE FUNCTION private.entry_agreement_acceptances_immutable();

INSERT INTO private.person_merge_column_map (table_name, column_name, refers_to, rule, note) VALUES
  ('entry_agreement_acceptances', 'signer_person_id', 'person', 'moves', 'the acceptance follows the kept person'),
  ('entry_agreement_acceptances', 'recorded_by', 'sign_in', 'stays', 'history: the sign-in that recorded it')
ON CONFLICT (table_name, column_name) DO NOTHING;

CREATE FUNCTION public.record_entry_agreement(
  p_acceptance_id uuid,
  p_show_id uuid,
  p_dog_ids uuid[],
  p_method text,
  p_agreement_text text,
  -- Paper only: who signed for each dog, in the order of p_dog_ids.
  p_signer_person_ids uuid[] DEFAULT NULL,
  p_accepted_at timestamptz DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_dogs uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(COALESCE(p_dog_ids, '{}'::uuid[])) AS x WHERE x IS NOT NULL);
  v_organization text;
  v_current text;
  -- The wording she was shown. Staff keying a paper form may send none; the current wording is kept then.
  v_text text := NULLIF(p_agreement_text, '');
  v_caller_person_id uuid;
  v_directory boolean;
  v_staff boolean;
  v_bad uuid;
  v_count integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to accept the entry agreement.' USING ERRCODE = '42501';
  END IF;
  IF p_method IS NULL OR p_method NOT IN ('online', 'paper') THEN
    RAISE EXCEPTION 'invalid acceptance method: %', p_method USING ERRCODE = '22023';
  END IF;
  IF p_acceptance_id IS NULL OR cardinality(v_dogs) = 0 THEN
    RAISE EXCEPTION 'Name the acceptance and at least one dog.' USING ERRCODE = '22023';
  END IF;

  SELECT s.organization INTO v_organization FROM public.shows s WHERE s.id = p_show_id;
  IF NOT FOUND OR v_organization IS NULL THEN
    RAISE EXCEPTION 'show % not found', p_show_id USING ERRCODE = '22023';
  END IF;
  SELECT a.agreement_text INTO v_current
  FROM public.organization_agreements a WHERE a.organization = v_organization;
  SELECT p.id INTO v_caller_person_id FROM public.people p WHERE p.auth_user_id = auth.uid();

  IF p_method = 'online' THEN
    SELECT x INTO v_bad
    FROM unnest(v_dogs) AS x
    WHERE NOT EXISTS (
            SELECT 1 FROM public.dogs d
            WHERE d.id = x AND v_caller_person_id IN (d.owner_id, d.co_owner_id)
          )
    LIMIT 1;
    IF v_caller_person_id IS NULL OR v_bad IS NOT NULL THEN
      RAISE EXCEPTION 'caller does not own dog %', v_bad USING ERRCODE = '42501';
    END IF;
    -- A retry of an acceptance already recorded stands, even if the wording has been edited since.
    IF EXISTS (
         SELECT 1 FROM unnest(v_dogs) AS x
         WHERE NOT EXISTS (
                 SELECT 1 FROM public.entry_agreement_acceptances a
                 WHERE a.acceptance_id = p_acceptance_id AND a.dog_id = x AND a.recorded_by = auth.uid()
               )
       )
       AND (v_text IS NULL OR v_text IS DISTINCT FROM v_current) THEN
      RAISE EXCEPTION 'The entry agreement changed while you were entering. Read it and accept it again.'
        USING ERRCODE = '55000', HINT = 'entry_agreement_changed';
    END IF;
  ELSE
    IF NOT (
         public.is_site_admin()
         OR public.is_show_secretary(p_show_id)
         OR public.is_show_club_admin(p_show_id)
       ) THEN
      RAISE EXCEPTION 'Only show staff can record a signed paper form.' USING ERRCODE = '42501';
    END IF;
    v_directory := public.can_read_dog_directory();
    v_staff := public.holds_staff_role();
    IF EXISTS (
         SELECT 1 FROM unnest(v_dogs) AS x
         WHERE NOT EXISTS (
                 SELECT 1 FROM public.dogs d
                 WHERE d.id = x
                   AND (
                     v_directory
                     OR v_caller_person_id IN (d.owner_id, d.co_owner_id)
                     OR (v_staff AND d.created_by = auth.uid())
                     OR d.id IN (SELECT public.get_my_handled_dog_ids())
                   )
               )
       ) THEN
      RAISE EXCEPTION 'dog not found' USING ERRCODE = '42501';
    END IF;
    v_text := COALESCE(v_text, v_current);
    IF v_text IS NULL THEN
      RAISE EXCEPTION 'No entry agreement is set up for %.', v_organization USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.entry_agreement_acceptances
    (acceptance_id, show_id, dog_id, organization, agreement_text, signer_person_id, method, recorded_by, accepted_at)
  SELECT p_acceptance_id, p_show_id, w.dog, v_organization, v_text,
         -- A signer the caller cannot see, or one who is gone, is left blank rather than refused.
         CASE WHEN p_method = 'online' THEN v_caller_person_id ELSE (
           SELECT p.id FROM public.people p
           WHERE p.id = private.person_merge_resolve(w.signer) AND p.deleted_at IS NULL
             AND (v_directory OR p.auth_user_id = auth.uid()
                  OR (v_staff AND p.auth_user_id IS NULL AND p.created_by = auth.uid()))
         ) END,
         p_method, auth.uid(),
         CASE WHEN p_method = 'online' THEN clock_timestamp()
              ELSE LEAST(COALESCE(p_accepted_at, clock_timestamp()), clock_timestamp()) END
  FROM (
    SELECT DISTINCT ON (t.dog) t.dog, t.signer
    FROM unnest(p_dog_ids, p_signer_person_ids) AS t(dog, signer)
    WHERE t.dog IS NOT NULL
    ORDER BY t.dog
  ) AS w
  ON CONFLICT (acceptance_id, dog_id) DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.record_entry_agreement(uuid, uuid, uuid[], text, text, uuid[], timestamptz)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_entry_agreement(uuid, uuid, uuid[], text, text, uuid[], timestamptz)
  TO authenticated, service_role;

-- The secretary's read, for the dogs of one entry form. Same permission as club waiver acceptances.
CREATE FUNCTION public.get_show_entry_agreements(p_show_id uuid, p_dog_ids uuid[])
RETURNS TABLE (
  acceptance_id uuid,
  dog_id uuid,
  organization text,
  agreement_text text,
  method text,
  signer_name text,
  recorded_by_name text,
  accepted_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT public.is_show_secretary(p_show_id)) THEN
    RAISE EXCEPTION 'Only the show''s secretary can see accepted entry agreements.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT a.id, a.dog_id, a.organization, a.agreement_text, a.method,
         (SELECT NULLIF(btrim(concat_ws(' ', p.first_name, p.last_name)), '')
          FROM public.people p WHERE p.id = a.signer_person_id),
         (SELECT NULLIF(btrim(concat_ws(' ', p.first_name, p.last_name)), '')
          FROM public.people p WHERE p.auth_user_id = a.recorded_by LIMIT 1),
         a.accepted_at
  FROM public.entry_agreement_acceptances a
  WHERE a.show_id = p_show_id
    AND a.dog_id = ANY (COALESCE(p_dog_ids, '{}'::uuid[]))
  ORDER BY a.dog_id, a.accepted_at, a.id;
END;
$$;
REVOKE ALL ON FUNCTION public.get_show_entry_agreements(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_show_entry_agreements(uuid, uuid[]) TO authenticated, service_role;

COMMIT;
