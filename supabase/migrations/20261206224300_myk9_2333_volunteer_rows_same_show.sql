-- MYK9-2333: a steward/volunteer class assignment must tie a volunteer and a class of
-- the SAME show, and only a manager of that show may write it.
--
-- Before: the volunteer_class_assignments write policies checked only
-- can_manage_show(volunteer_show_id(volunteer_id)). Nothing checked the class, so a
-- secretary could tie her own volunteer to a class of another club's show (class UUID
-- required). That show's secretary could not see or delete the row, and a reader who
-- saw both sides got it in that show's lunch roster and hospitality headcount.
-- volunteers' own policies already scope every write to can_manage_show(show_id), so
-- they are unchanged.
--
-- 1. Insert and update now also require that the class is in the volunteer's show.
--    The class lookup is an inline subquery that runs with the CALLER's rights, so
--    classes_select / trials_select apply to it: a class the caller cannot see fails
--    the check closed, and there is no SECURITY DEFINER helper that answers "which show
--    is this class in?" for an arbitrary UUID (Codex finding 2 on the plan, PR 4339).
--    A manager of the volunteer's show always sees that show's live classes
--    (can_manage_show's three arms are all arms of classes_select), so a legitimate
--    write is never refused for visibility. A soft-deleted class is refused, which is
--    intended: the app never assigns a steward to a deleted class.
--    DELETE is unchanged: the volunteer's show manager may remove her own rows, and
--    with this check no cross-show row can be created any more.
--
-- 2. The same-show rule cannot be bypassed by moving a row afterwards (Codex finding 1:
--    a secretary manages every show of her club, so she could assign a volunteer on
--    show A1, then move the volunteer to A2). Three AFTER UPDATE triggers refuse a move
--    of a volunteer (show_id), a class (trial_id) or a trial (show_id) that would leave
--    an assignment whose volunteer and class are in different shows. A move with no
--    assignment attached is unaffected. No app path moves any of these rows today.
--    The triggers are SECURITY DEFINER because the check must see every assignment and
--    volunteer, which the writer's RLS view may not; they are AFTER triggers, so RLS has
--    already admitted the write and the refusal cannot probe rows the caller could not
--    write. EXECUTE is revoked from every API role (a trigger needs none).
--
-- Live state checked 2026-12-06 before writing this: volunteer_class_assignments held
-- 0 rows and no volunteer had a NULL show_id, so no existing row violates the rule.
-- volunteer_show_id's ACL is already postgres/service_role/authenticated (no anon).

BEGIN;

-- 1. Assignment write policies -------------------------------------------------------

DROP POLICY IF EXISTS "volunteer_class_assignments_manage_insert"
  ON public.volunteer_class_assignments;

CREATE POLICY "volunteer_class_assignments_manage_insert"
  ON public.volunteer_class_assignments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT public.can_manage_show(public.volunteer_show_id(volunteer_id)))
    AND EXISTS (
      SELECT 1
      FROM public.classes c
      JOIN public.trials t ON t.id = c.trial_id
      WHERE c.id = volunteer_class_assignments.class_id
        AND t.show_id = public.volunteer_show_id(volunteer_class_assignments.volunteer_id)
    )
  );

DROP POLICY IF EXISTS "volunteer_class_assignments_manage_update"
  ON public.volunteer_class_assignments;

CREATE POLICY "volunteer_class_assignments_manage_update"
  ON public.volunteer_class_assignments
  FOR UPDATE
  TO authenticated
  USING (
    (SELECT public.can_manage_show(public.volunteer_show_id(volunteer_id)))
  )
  WITH CHECK (
    (SELECT public.can_manage_show(public.volunteer_show_id(volunteer_id)))
    AND EXISTS (
      SELECT 1
      FROM public.classes c
      JOIN public.trials t ON t.id = c.trial_id
      WHERE c.id = volunteer_class_assignments.class_id
        AND t.show_id = public.volunteer_show_id(volunteer_class_assignments.volunteer_id)
    )
  );

-- 2. Moves that would split an assignment across shows -------------------------------

CREATE OR REPLACE FUNCTION private.volunteers_refuse_cross_show_move()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  IF NEW.show_id IS NOT DISTINCT FROM OLD.show_id THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.volunteer_class_assignments vca
    JOIN public.classes c ON c.id = vca.class_id
    JOIN public.trials t ON t.id = c.trial_id
    WHERE vca.volunteer_id = NEW.id
      AND t.show_id IS DISTINCT FROM NEW.show_id
  ) THEN
    RAISE EXCEPTION 'This volunteer is assigned to classes in their current show. Remove those assignments before moving the volunteer to another show.'
      USING ERRCODE = '23514', HINT = 'volunteer_assignment_cross_show';
  END IF;

  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION private.volunteers_refuse_cross_show_move() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_volunteers_refuse_cross_show_move ON public.volunteers;
CREATE TRIGGER trg_volunteers_refuse_cross_show_move
  AFTER UPDATE OF show_id ON public.volunteers
  FOR EACH ROW
  EXECUTE FUNCTION private.volunteers_refuse_cross_show_move();

CREATE OR REPLACE FUNCTION private.classes_refuse_cross_show_volunteer_move()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  IF NEW.trial_id IS NOT DISTINCT FROM OLD.trial_id THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.volunteer_class_assignments vca
    JOIN public.volunteers v ON v.id = vca.volunteer_id
    WHERE vca.class_id = NEW.id
      AND v.show_id IS DISTINCT FROM (
        SELECT t.show_id FROM public.trials t WHERE t.id = NEW.trial_id
      )
  ) THEN
    RAISE EXCEPTION 'This class has volunteers assigned from its show. Remove them before moving the class to another show.'
      USING ERRCODE = '23514', HINT = 'volunteer_assignment_cross_show';
  END IF;

  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION private.classes_refuse_cross_show_volunteer_move() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_classes_refuse_cross_show_volunteer_move ON public.classes;
CREATE TRIGGER trg_classes_refuse_cross_show_volunteer_move
  AFTER UPDATE OF trial_id ON public.classes
  FOR EACH ROW
  EXECUTE FUNCTION private.classes_refuse_cross_show_volunteer_move();

CREATE OR REPLACE FUNCTION private.trials_refuse_cross_show_volunteer_move()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  IF NEW.show_id IS NOT DISTINCT FROM OLD.show_id THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.classes c
    JOIN public.volunteer_class_assignments vca ON vca.class_id = c.id
    JOIN public.volunteers v ON v.id = vca.volunteer_id
    WHERE c.trial_id = NEW.id
      AND v.show_id IS DISTINCT FROM NEW.show_id
  ) THEN
    RAISE EXCEPTION 'This trial has classes with volunteers assigned from its show. Remove them before moving the trial to another show.'
      USING ERRCODE = '23514', HINT = 'volunteer_assignment_cross_show';
  END IF;

  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION private.trials_refuse_cross_show_volunteer_move() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_trials_refuse_cross_show_volunteer_move ON public.trials;
CREATE TRIGGER trg_trials_refuse_cross_show_volunteer_move
  AFTER UPDATE OF show_id ON public.trials
  FOR EACH ROW
  EXECUTE FUNCTION private.trials_refuse_cross_show_volunteer_move();

COMMIT;
