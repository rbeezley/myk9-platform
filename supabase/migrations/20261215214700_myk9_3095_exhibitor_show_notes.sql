-- MYK9-3095: an optional note from an exhibitor to the show secretary, written at checkout
-- ("please run my dog first", "arriving late") and shown in Entry Management.
--
-- Why a table of its own, and not a column that already exists:
--   * entries.special_requests is per class, written by staff (the secretary's "reactive dog,
--     needs the ramp") and overwritten by move-up decisions ("Move-up denied: ..."). A note from
--     the exhibitor there would be repeated on every class and lost on a decision.
--   * entry_form_notes is the secretary's PRIVATE margin note (MYK9-1601): no exhibitor arm by
--     design.
--   * enrollments (the entry form) does not exist yet when a card checkout opens Stripe or when a
--     random-draw request is filed, so a note could not be saved on it at checkout time.
-- So: one note per exhibitor per show, keyed by the exhibitor's person record, which is the
-- person whose entry form (enrollments.handler_id) holds the entries. Written only through
-- set_show_exhibitor_note, by the signed-in exhibitor, for themselves.
--
-- Who reads it: the author (to see and change their own note) and that show's staff, by the
-- same rule that lets staff read the show's entries and entry forms
-- (entry_enrollment_select_show_ids: site admin, the show's club admin, the club's trial
-- secretary). No other exhibitor, no public read, no anon grant.
--
-- show_id carries no foreign key, like show_waivers (MYK9-3064): hard_delete_show refuses on any
-- FK into shows its reviewed manifest does not list. After a hard delete the note is readable by
-- its author alone.
--
-- No unique key on (show_id, person_id): a person merge re-points person_id ('moves'), and a
-- 'moves' column may not sit in a unique key. The save function keeps one row per person per
-- show; a reader takes the newest when a merge has left two.

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TABLE public.show_exhibitor_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  show_id uuid NOT NULL,
  person_id uuid NOT NULL REFERENCES public.people (id) ON DELETE CASCADE,
  note text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT show_exhibitor_notes_note_length CHECK (char_length(btrim(note)) BETWEEN 1 AND 500)
);
CREATE INDEX show_exhibitor_notes_show_person_idx
  ON public.show_exhibitor_notes (show_id, person_id, updated_at DESC);
CREATE INDEX show_exhibitor_notes_person_idx ON public.show_exhibitor_notes (person_id);

COMMENT ON TABLE public.show_exhibitor_notes IS
  'MYK9-3095: an exhibitor''s optional note to the show secretary, written at checkout. One per exhibitor (person_id) per show, written only through set_show_exhibitor_note. Read by its author and that show''s staff (entry_enrollment_select_show_ids). Never shown to another exhibitor.';

ALTER TABLE public.show_exhibitor_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.show_exhibitor_notes FORCE ROW LEVEL SECURITY;

-- Default privileges hand anon and authenticated full CRUD on a new table; revoke, then grant
-- exactly what is needed. Every write goes through set_show_exhibitor_note.
REVOKE ALL ON public.show_exhibitor_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.show_exhibitor_notes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.show_exhibitor_notes TO service_role;

CREATE POLICY show_exhibitor_notes_select ON public.show_exhibitor_notes
  FOR SELECT TO authenticated
  USING (
    person_id = (SELECT public.get_my_person_id())
    OR show_id IN (SELECT public.entry_enrollment_select_show_ids())
  );

INSERT INTO private.person_merge_column_map (table_name, column_name, refers_to, rule, note) VALUES
  ('show_exhibitor_notes', 'person_id', 'person', 'moves', 'the note follows the kept person')
ON CONFLICT (table_name, column_name) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Saving the caller's own note
-- ---------------------------------------------------------------------------
-- Blank (or NULL) removes the note. Otherwise the note is trimmed, capped at 500 characters, and
-- replaces any earlier note this person left for this show. Returns the saved text, or NULL when
-- the note was removed.
CREATE FUNCTION public.set_show_exhibitor_note(p_show_id uuid, p_note text)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_person uuid;
  v_note text := btrim(COALESCE(p_note, ''));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to leave a note for the secretary.' USING ERRCODE = '42501';
  END IF;
  v_person := public.get_my_person_id();
  IF v_person IS NULL THEN
    RAISE EXCEPTION 'Your account has no person record, so it cannot leave a note.'
      USING ERRCODE = '42501';
  END IF;
  IF p_show_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.shows s WHERE s.id = p_show_id) THEN
    RAISE EXCEPTION 'show % not found', p_show_id USING ERRCODE = '22023';
  END IF;
  IF char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'Keep the note to the secretary to 500 characters.' USING ERRCODE = '22023';
  END IF;

  -- One writer at a time per person and show, so two quick saves cannot both insert.
  PERFORM pg_advisory_xact_lock(hashtextextended('exhibitor-note:' || p_show_id::text || ':' || v_person::text, 0));

  DELETE FROM public.show_exhibitor_notes n
   WHERE n.show_id = p_show_id AND n.person_id = v_person;

  IF v_note = '' THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.show_exhibitor_notes (show_id, person_id, note)
  VALUES (p_show_id, v_person, v_note);
  RETURN v_note;
END;
$$;
REVOKE ALL ON FUNCTION public.set_show_exhibitor_note(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_show_exhibitor_note(uuid, text) TO authenticated, service_role;

COMMIT;
