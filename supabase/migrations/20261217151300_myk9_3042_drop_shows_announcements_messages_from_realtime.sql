-- MYK9-3042: finish MYK9-3021. Find Shows, announcements and show messages now update through
-- Broadcast signals (shows:changes, show:<id>:announcements, user:<uid>:messages and
-- show:<id>:message-staff), so these three tables leave the supabase_realtime publication.
-- Once they are gone, Realtime stops reading the WAL for them and the change-feed poll
-- (labelled "Realtime change feed" on /admin/health) has nothing left to do.
--
-- Precondition, checked on production right before the push (the ticket records the result):
--   select entity::regclass, count(*) from realtime.subscription group by 1;
-- must show no row for shows, show_announcements or show_messages. A cached old tab that
-- still listens to postgres_changes simply stops hearing these tables until it reloads.
--
-- Idempotent: each DROP is guarded so a re-run, or a database where the dashboard already
-- removed a table, is a no-op.
--
-- Rollback (re-adds the tables; old clients hear them again):
--   ALTER PUBLICATION supabase_realtime ADD TABLE public.shows;
--   ALTER PUBLICATION supabase_realtime ADD TABLE public.show_announcements;
--   ALTER PUBLICATION supabase_realtime ADD TABLE public.show_messages;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'shows'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.shows;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'show_announcements'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.show_announcements;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'show_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.show_messages;
  END IF;
END;
$$;
