-- MYK9-3021 (PR 2 of 2): move show messages off the database change feed.
-- Signals only: `{ id, thread_id, show_id, sender_id, op }`, never message text. The receiver
-- fetches the one row through its normal RLS path, so a signal sent to the wrong person only
-- ever costs that person one empty read.
--
-- * `user:<auth uid>:messages`      the thread participant (exhibitor), own topic only
-- * `show:<id>:message-staff`       staff who may read the show's threads; the join policy
--                                   calls the same predicates as `threads_select`
--                                   (is_trial_secretary / is_club_admin / is_platform_admin)
--
-- Two topics instead of one per show keeps an exhibitor from hearing every other exhibitor's
-- messages, which would make every client re-read on every message.
--
-- The tables stay in the supabase_realtime publication until `realtime.subscription` shows no
-- subscriber (older cached clients); a later migration drops them.

DROP POLICY IF EXISTS "message signals: own topic" ON realtime.messages;
CREATE POLICY "message signals: own topic"
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (realtime.topic() = 'user:' || (SELECT auth.uid())::text || ':messages');

DROP POLICY IF EXISTS "message signals: show staff" ON realtime.messages;
CREATE POLICY "message signals: show staff"
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (
    realtime.topic() ~
      '^show:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}:message-staff$'
    AND EXISTS (
      SELECT 1
      FROM public.shows s
      WHERE s.id::text = split_part(realtime.topic(), ':', 2)
        AND (
          (
            s.club_id IS NOT NULL
            AND (public.is_trial_secretary(s.club_id) OR public.is_club_admin(s.club_id))
          )
          OR public.is_platform_admin()
        )
    )
  );

CREATE OR REPLACE FUNCTION public.broadcast_show_message_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_participant_id uuid;
  v_show_id uuid;
  v_payload jsonb;
BEGIN
  -- NEW only: this trigger fires on INSERT and UPDATE, never DELETE.
  -- The thread is the authority for who may read a message (messages_select checks the thread),
  -- so route by the thread's show, not the message row's own show_id column.
  SELECT t.participant_id, t.show_id
  INTO v_participant_id, v_show_id
  FROM public.show_message_threads t
  WHERE t.id = NEW.thread_id;

  IF v_show_id IS NULL THEN
    RETURN NULL;
  END IF;

  v_payload := jsonb_build_object(
    'id', NEW.id,
    'thread_id', NEW.thread_id,
    'show_id', v_show_id,
    'sender_id', NEW.sender_id,
    'op', TG_OP
  );

  BEGIN
    PERFORM realtime.send(
      v_payload,
      'message_change',
      format('show:%s:message-staff', v_show_id),
      true
    );
    IF v_participant_id IS NOT NULL THEN
      PERFORM realtime.send(
        v_payload,
        'message_change',
        format('user:%s:messages', v_participant_id),
        true
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Realtime is advisory. A signaling failure must never abort a message write.
    RAISE WARNING 'Could not broadcast message change: %', SQLERRM;
  END;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Could not prepare message change broadcast: %', SQLERRM;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.broadcast_show_message_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS broadcast_show_messages_insert ON public.show_messages;
CREATE TRIGGER broadcast_show_messages_insert
  AFTER INSERT
  ON public.show_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.broadcast_show_message_change();

-- Read receipts are the only routine UPDATE; signal only when something a reader shows changed.
DROP TRIGGER IF EXISTS broadcast_show_messages_update ON public.show_messages;
CREATE TRIGGER broadcast_show_messages_update
  AFTER UPDATE
  ON public.show_messages
  FOR EACH ROW
  WHEN (OLD.read_at IS DISTINCT FROM NEW.read_at OR OLD.body IS DISTINCT FROM NEW.body)
  EXECUTE FUNCTION public.broadcast_show_message_change();
