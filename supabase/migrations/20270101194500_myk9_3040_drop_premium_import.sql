-- MYK9-3040: the owner shelved the premium upload on 2027-01-01, so this takes back everything
-- 20270101174300 added. That migration is on main and cannot be deleted, so a database that has
-- not applied it applies both and ends where it started.
--
-- Forward rollback: apply the body of 20270101174300 again under a new version.

BEGIN;

SELECT cron.unschedule('prune-premium-import-attempts')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'prune-premium-import-attempts');

DROP FUNCTION IF EXISTS public.prune_premium_import_attempts();
DROP FUNCTION IF EXISTS public.reserve_premium_import(uuid, uuid);
DROP TABLE IF EXISTS public.premium_import_attempts;

DELETE FROM private.person_merge_column_map WHERE table_name = 'premium_import_attempts';

-- As 20261208231900 created it.
CREATE OR REPLACE FUNCTION private.person_merge_report_skips()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT ARRAY['notifications', 'notification_queue', 'show_lifecycle_email_jobs',
               'premium_generation_attempts', 'announcement_reads', 'show_announcement_reads']
$$;

REVOKE ALL ON FUNCTION private.person_merge_report_skips() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
