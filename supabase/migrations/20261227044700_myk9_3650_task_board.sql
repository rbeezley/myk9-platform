-- MYK9-3650: the secretary's task board.
--   1. A third status, in_progress.
--   2. completed_at, so the board can hide tasks finished more than 14 days ago.
--      updated_at cannot say that: editing a finished task moves it.
--   3. list_task_assignees(): who a task may be assigned to. Step one is club
--      secretaries and club admins, the people secretary_tasks RLS already lets
--      see the task (chairs: MYK9-3651).

ALTER TABLE public.secretary_tasks DROP CONSTRAINT IF EXISTS secretary_tasks_status_check;
ALTER TABLE public.secretary_tasks
  ADD CONSTRAINT secretary_tasks_status_check CHECK (status IN ('todo', 'in_progress', 'done'));

ALTER TABLE public.secretary_tasks ADD COLUMN IF NOT EXISTS completed_at timestamptz;

-- Backfill before the trigger exists. updated_at is the closest record of when.
UPDATE public.secretary_tasks
   SET completed_at = updated_at
 WHERE status = 'done' AND completed_at IS NULL;

CREATE OR REPLACE FUNCTION public.set_secretary_task_completed_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.status <> 'done' THEN
    NEW.completed_at := NULL;
  ELSIF TG_OP = 'INSERT' THEN
    NEW.completed_at := now();
  ELSIF OLD.status <> 'done' THEN
    NEW.completed_at := now();
  ELSE
    NEW.completed_at := OLD.completed_at;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_secretary_task_completed_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS secretary_tasks_completed_at ON public.secretary_tasks;
CREATE TRIGGER secretary_tasks_completed_at
  BEFORE INSERT OR UPDATE ON public.secretary_tasks
  FOR EACH ROW EXECUTE FUNCTION public.set_secretary_task_completed_at();

-- Returns rows only for the requested clubs where the caller is a secretary or
-- club admin (every requested club for a site admin). Other clubs are silently
-- left out, so a caller learns nothing about them.
CREATE OR REPLACE FUNCTION public.list_task_assignees(p_club_ids uuid[])
RETURNS TABLE (
  club_id uuid,
  club_name text,
  person_id uuid,
  person_name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH allowed AS (
    SELECT c.id, c.name
    FROM public.clubs c
    WHERE c.id = ANY (p_club_ids)
      AND (
        public.is_site_admin()
        OR EXISTS (
          SELECT 1
          FROM public.people me
          JOIN public.user_roles ur ON ur.user_id = me.id
          JOIN public.roles r ON r.id = ur.role_id
          WHERE me.auth_user_id = (SELECT auth.uid())
            AND ur.club_id = c.id
            AND ur.is_active = true
            AND (ur.expires_at IS NULL OR ur.expires_at > now())
            AND r.name IN ('secretary', 'club_admin')
        )
      )
  )
  SELECT DISTINCT
    a.id,
    a.name::text,
    p.id,
    COALESCE(NULLIF(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), 'Unnamed person')
  FROM allowed a
  LEFT JOIN public.user_roles ur
    ON ur.club_id = a.id
   AND ur.is_active = true
   AND (ur.expires_at IS NULL OR ur.expires_at > now())
   AND ur.role_id IN (SELECT r.id FROM public.roles r WHERE r.name IN ('secretary', 'club_admin'))
  LEFT JOIN public.people p ON p.id = ur.user_id;
$$;

REVOKE ALL ON FUNCTION public.list_task_assignees(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_task_assignees(uuid[]) TO authenticated, service_role;
