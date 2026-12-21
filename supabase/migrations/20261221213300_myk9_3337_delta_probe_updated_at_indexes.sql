-- MYK9-3337: index updated_at where the change checks filter on it.
--
-- replication_changes_since (20261214152900), entry_results_changed_since (20261214004700) and
-- private.entry_results_delta_ids (20261220071300) all ask "did a row move after X?" with
-- `updated_at > X`, and none of these tables had an index on updated_at, so every quiet probe read
-- every row. entries is always probed for one show, so its index leads with show_id.
--
-- classes is deliberately NOT here: every score writes its class row, so an index on
-- classes.updated_at would end HOT updates there. It needs the HOT ratio measured first.
--
-- Plain CREATE INDEX, not CONCURRENTLY: migrations run in a transaction, and these tables are small
-- (hundreds of rows on 2026-12-21), so the write lock lasts milliseconds.
--
-- MIGRATION FILE ONLY. `supabase db push` is still required after merge.

CREATE INDEX IF NOT EXISTS entries_show_updated_at_idx ON public.entries (show_id, updated_at);
CREATE INDEX IF NOT EXISTS people_updated_at_idx ON public.people (updated_at);
CREATE INDEX IF NOT EXISTS exhibitor_profiles_updated_at_idx ON public.exhibitor_profiles (updated_at);
CREATE INDEX IF NOT EXISTS dogs_updated_at_idx ON public.dogs (updated_at);
CREATE INDEX IF NOT EXISTS trials_updated_at_idx ON public.trials (updated_at);
CREATE INDEX IF NOT EXISTS dog_registrations_updated_at_idx ON public.dog_registrations (updated_at);
CREATE INDEX IF NOT EXISTS armbands_updated_at_idx ON public.armbands (updated_at);
CREATE INDEX IF NOT EXISTS waitlist_entries_updated_at_idx ON public.waitlist_entries (updated_at);
