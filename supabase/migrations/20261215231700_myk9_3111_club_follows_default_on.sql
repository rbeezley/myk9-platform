-- MYK9-3111: club following is on by default (Richard, 2026-12-15).
--   * every existing club without a setting row gets one, enabled
--   * new clubs get an enabled row from a trigger on public.clubs
--   * the column default is now true
-- A club that already switched following off keeps its row untouched. Turning it off still sticks:
-- set_club_follow_enabled writes the row, and the trigger only fires on insert.
-- Nobody is emailed by this change: alerts go only to people who follow, and following stays opt-in
-- (a visible, pre-ticked box on the exhibitor's payment step, or the Follow button).
-- Rollback: ALTER COLUMN ... SET DEFAULT false; DROP TRIGGER trg_clubs_follow_settings_default.

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.club_follow_settings ALTER COLUMN enabled SET DEFAULT true;
COMMENT ON TABLE public.club_follow_settings IS
  'MYK9-3069/3111: whether a club lets exhibitors follow it. On by default (a row per club); a club turns it off with set_club_follow_enabled. Written only by that function and the clubs insert trigger.';

CREATE FUNCTION private.club_follow_settings_default_row()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.club_follow_settings (club_id, enabled)
  VALUES (NEW.id, true)
  ON CONFLICT (club_id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.club_follow_settings_default_row() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.club_follow_settings_default_row() TO service_role;

CREATE TRIGGER trg_clubs_follow_settings_default
  AFTER INSERT ON public.clubs
  FOR EACH ROW EXECUTE FUNCTION private.club_follow_settings_default_row();

-- Backfill AFTER the trigger exists, so a club created during the deploy cannot slip between the two.
INSERT INTO public.club_follow_settings (club_id, enabled)
SELECT c.id, true
FROM public.clubs c
WHERE NOT EXISTS (SELECT 1 FROM public.club_follow_settings s WHERE s.club_id = c.id)
ON CONFLICT (club_id) DO NOTHING;

COMMIT;
