-- Walkthrough clip 2 (approve entries, build the run order): puts Casey Morgan's three entries
-- on the Heartland demo show back to waiting for review, unpaid, as seed-demo.sql leaves them.
-- Idempotent. Throwaway databases only (the runner refuses any non-local database URL).
BEGIN;
SET LOCAL session_replication_role = replica;
DELETE FROM public.show_payments WHERE enrollment_id = 'dededede-0000-0000-0000-000000000070';
UPDATE public.entries
SET entry_status = 'submitted', payment_status = 'pending', payment_method = NULL,
    registration_id = 'dededede-0000-0000-0000-000000000070'
WHERE id IN (
  'dededede-0000-0000-0000-000000000053',
  'dededede-0000-0000-0000-000000000054',
  'dededede-0000-0000-0000-000000000057'
);
UPDATE public.enrollments
SET paid_amount = 0, payment_status = 'paid', payment_method = 'online', payment_date = NULL
WHERE id = 'dededede-0000-0000-0000-000000000070';
COMMIT;
