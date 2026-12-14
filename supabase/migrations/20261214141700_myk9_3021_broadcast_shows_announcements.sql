-- MYK9-3021 (PR 1 of 2): move Find Shows and announcements off the database change feed.
-- Signals only: `{ id, op }`, never row data. Receivers re-read through their normal RLS path.
--
-- * `shows:changes`           event `show_change`          payload { id, op }
-- * `show:<id>:announcements` event `announcement_change`  payload { id, op }
--
-- Known, accepted (same posture as show:<id>:changes): a signal reveals only that a row id
-- changed and when. A draft show's id and edit timing reach any subscriber to shows:changes,
-- and any signed-in account hears announcement activity for a show id it knows. No content
-- leaves: the receiver's re-read is RLS-gated.
--
-- Tables stay in the supabase_realtime publication until `realtime.subscription` shows no
-- subscriber (older cached clients); a later migration drops them.

DROP POLICY IF EXISTS "shows change signals are readable" ON realtime.messages;
CREATE POLICY "shows change signals are readable"
  ON realtime.messages
  FOR SELECT
  TO anon, authenticated
  USING (realtime.topic() = 'shows:changes');

DROP POLICY IF EXISTS "announcement change signals are readable" ON realtime.messages;
CREATE POLICY "announcement change signals are readable"
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (
    realtime.topic() ~
      '^show:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}:announcements$'
  );

CREATE OR REPLACE FUNCTION public.broadcast_show_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
BEGIN
  -- OLD is unassigned on INSERT and NEW on DELETE, so pick the row by operation.
  IF TG_OP = 'DELETE' THEN
    v_id := OLD.id;
  ELSE
    v_id := NEW.id;
  END IF;

  BEGIN
    PERFORM realtime.send(
      jsonb_build_object('id', v_id, 'op', TG_OP),
      'show_change',
      'shows:changes',
      true
    );
  EXCEPTION WHEN OTHERS THEN
    -- Realtime is advisory. A signaling failure must never abort a show write.
    RAISE WARNING 'Could not broadcast show change: %', SQLERRM;
  END;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.broadcast_announcement_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_show_id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_id := OLD.id;
    v_show_id := OLD.show_id;
  ELSE
    v_id := NEW.id;
    v_show_id := NEW.show_id;
  END IF;

  BEGIN
    PERFORM realtime.send(
      jsonb_build_object('id', v_id, 'op', TG_OP),
      'announcement_change',
      format('show:%s:announcements', v_show_id),
      true
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Could not broadcast announcement change: %', SQLERRM;
  END;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.broadcast_show_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.broadcast_announcement_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS broadcast_shows_change ON public.shows;
CREATE TRIGGER broadcast_shows_change
  AFTER INSERT OR UPDATE OR DELETE
  ON public.shows
  FOR EACH ROW
  EXECUTE FUNCTION public.broadcast_show_change();

DROP TRIGGER IF EXISTS broadcast_show_announcements_change ON public.show_announcements;
CREATE TRIGGER broadcast_show_announcements_change
  AFTER INSERT OR UPDATE OR DELETE
  ON public.show_announcements
  FOR EACH ROW
  EXECUTE FUNCTION public.broadcast_announcement_change();
