-- MYK9-3245: an exhibitor sees "Unknown" as the sender of a secretary's reply.
--
-- The thread view names each sender from public.people by auth_user_id, but an exhibitor
-- cannot read the secretary's people row (RLS), so the name never arrives. This RPC returns
-- ONLY a display name per sender, and only for senders of messages in threads the caller may
-- already read. It mirrors the show_messages SELECT policy (messages_select): the thread's
-- participant, a platform admin, or a secretary / admin of the thread's show club. A thread the
-- caller cannot read yields no rows, not an error, so the client can pass any id it holds.
--
-- No new access to people: nothing is returned but (sender_id, sender_name), no email, phone
-- or person id, and the people table's own policies are untouched.

BEGIN;

CREATE OR REPLACE FUNCTION public.get_message_sender_names(p_thread_ids uuid[])
RETURNS TABLE (
  sender_id uuid,
  sender_name text
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
  SELECT p.auth_user_id AS sender_id,
         NULLIF(BTRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), '') AS sender_name
  FROM public.people p
  WHERE p.auth_user_id IN (
    SELECT m.sender_id
    FROM public.show_messages m
    JOIN public.show_message_threads t ON t.id = m.thread_id
    WHERE t.id = ANY (p_thread_ids[1:200])
      AND (
        t.participant_id = (SELECT auth.uid())
        OR public.is_platform_admin()
        OR EXISTS (
          SELECT 1
          FROM public.shows s
          WHERE s.id = t.show_id
            AND s.club_id IS NOT NULL
            AND (public.is_trial_secretary(s.club_id) OR public.is_club_admin(s.club_id))
        )
      )
  );
$$;

COMMENT ON FUNCTION public.get_message_sender_names(uuid[]) IS
  'MYK9-3245: display names of the senders in message threads the caller may read (same rule as messages_select). Names only; at most 200 threads per call; zero rows for threads the caller cannot read.';

REVOKE ALL ON FUNCTION public.get_message_sender_names(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_message_sender_names(uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
