-- MYK9-3225: drop seven unused indexes on public.entries.
--
-- WHY. entries carries 34 indexes. Every update that changes an indexed column (every score save
-- does) writes to all of them. These seven had zero scans on prod across the window since the
-- 2026-12-19 19:36Z restart, which included the Dec 19-20 show-day load runs, and no reader needs
-- them:
--
--   entries_class_run_order_idx  (class_id, run_order)   class_id reads use entries_active_class_idx
--   entries_class_result_idx     (class_id, result_status)   / entries_class_id_idx; one class is at
--   entries_class_status_idx     (class_id, entry_status)    most a few hundred rows to sort or filter.
--   entries_entry_status_idx     (entry_status)          low-cardinality; every reader also filters by
--   entries_result_status_idx    (result_status)         show, class, dog or handler (indexed, used).
--   idx_entries_time_qualified   partial search_time     myK9Q compat leftover (migration 116); the only
--                                                        search_time ordering is show-scoped and sorts
--                                                        by final_placement first.
--   entries_license_key_idx      (license_key)          no entries row has license_key set; nothing
--                                                        filters entries by it.
--
-- KEPT on purpose (also zero scans, see the MYK9-3225 comment):
--   entries_deleted_by_fk_idx          FK to auth.users (NO ACTION): deleting a user checks entries.
--   entries_stripe_payment_intent_idx  stripe-webhook refund/dispute/fulfillment lookups.
--
-- This does not make score writes HOT: they still change is_scored, final_placement and
-- entry_status, which used indexes cover. It removes 7 of 34 index inserts per non-HOT update.
--
-- Plain DROP INDEX, not CONCURRENTLY: migrations run in a transaction, and the table is small
-- (374 rows on 2026-12-21) so the brief lock is immaterial.

DROP INDEX IF EXISTS public.entries_class_run_order_idx;
DROP INDEX IF EXISTS public.entries_class_result_idx;
DROP INDEX IF EXISTS public.entries_class_status_idx;
DROP INDEX IF EXISTS public.entries_entry_status_idx;
DROP INDEX IF EXISTS public.entries_result_status_idx;
DROP INDEX IF EXISTS public.idx_entries_time_qualified;
DROP INDEX IF EXISTS public.entries_license_key_idx;
