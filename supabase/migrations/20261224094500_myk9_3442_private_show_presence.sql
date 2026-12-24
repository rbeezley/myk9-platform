-- MYK9-3442: show presence joins a private Realtime channel, `presence:show:<showId>`.
--
-- Only staff of that show may join it: managers, show officials and stewards, assigned judges,
-- and a current staff ringside passcode session for the show. Exhibitors and signed-out clients
-- have no policy and are refused. Every arm calls an existing predicate.
--
-- Read covers `broadcast` as well as `presence` because Realtime checks broadcast read access
-- when a private channel joins. Nothing sends a broadcast on this topic, and no INSERT policy
-- allows one; the only write is a presence track.

DROP POLICY IF EXISTS "show presence: show staff can read" ON realtime.messages;
CREATE POLICY "show presence: show staff can read"
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (
    realtime.messages.extension IN ('broadcast', 'presence')
    AND CASE
      WHEN realtime.topic() ~
        '^presence:show:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      THEN
        public.can_manage_show(split_part(realtime.topic(), ':', 3)::uuid)
        OR public.is_show_official(split_part(realtime.topic(), ':', 3)::uuid)
        OR private.can_judge_score_show(split_part(realtime.topic(), ':', 3)::uuid)
        OR split_part(realtime.topic(), ':', 3)
          = (SELECT private.get_current_ringside_staff_show_id())
      ELSE false
    END
  );

DROP POLICY IF EXISTS "show presence: show staff can track" ON realtime.messages;
CREATE POLICY "show presence: show staff can track"
  ON realtime.messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    realtime.messages.extension = 'presence'
    AND CASE
      WHEN realtime.topic() ~
        '^presence:show:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      THEN
        public.can_manage_show(split_part(realtime.topic(), ':', 3)::uuid)
        OR public.is_show_official(split_part(realtime.topic(), ':', 3)::uuid)
        OR private.can_judge_score_show(split_part(realtime.topic(), ':', 3)::uuid)
        OR split_part(realtime.topic(), ':', 3)
          = (SELECT private.get_current_ringside_staff_show_id())
      ELSE false
    END
  );
