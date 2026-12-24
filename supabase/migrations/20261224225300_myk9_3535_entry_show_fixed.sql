-- MYK9-3535: an entry stays in the show it was made for; a site admin can
-- still move one.
--
-- No app path changes entries.show_id: a class change stays inside the show,
-- and a class or trial with entries already cannot move to another show
-- (MYK9-3438). So an API caller other than a site admin is refused any change
-- of show_id, with or without money recorded. service_role and direct
-- sessions are not gated, as in shows_refuse_club_move_after_money (MYK9-3441).

BEGIN;

CREATE OR REPLACE FUNCTION private.entries_refuse_show_move()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(current_setting('role', true), 'none') NOT IN ('authenticated', 'anon')
     OR (SELECT public.is_site_admin()) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'An entry can''t be moved to another show. Withdraw it and enter the other show instead.'
    USING ERRCODE = 'MK020';
END;
$$;

COMMENT ON FUNCTION private.entries_refuse_show_move() IS
  'MYK9-3535: refuses (MK020) a change of entries.show_id by an API caller other than a site admin.';

REVOKE ALL ON FUNCTION private.entries_refuse_show_move()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_00_entries_refuse_show_move ON public.entries;
CREATE TRIGGER trg_00_entries_refuse_show_move
  BEFORE UPDATE OF show_id ON public.entries
  FOR EACH ROW
  WHEN (OLD.show_id IS DISTINCT FROM NEW.show_id)
  EXECUTE FUNCTION private.entries_refuse_show_move();

COMMIT;
