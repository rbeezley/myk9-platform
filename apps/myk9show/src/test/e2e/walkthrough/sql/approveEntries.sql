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
-- A seed without the load fixture leaves one waiting dog in Interior Advanced (the other is
-- checked in), and one dog cannot be sorted. Everyone in the class waits, so the sort has work to do.
UPDATE public.entries e
SET check_in_status = 'no-status'
FROM public.classes c, public.trials t
WHERE c.id = e.class_id AND t.id = c.trial_id
  AND t.show_id = 'dededede-0000-0000-0000-000000000010' AND c.name = 'Interior Advanced'
  AND e.check_in_status = 'checked-in';
-- Interior Advanced starts in the reverse of armband order, so a sort has to change something.
UPDATE public.entries e
SET run_order = r.place
FROM (
  SELECT e2.id, row_number() OVER (ORDER BY e2.armband::text::int DESC, e2.id) AS place
  FROM public.entries e2
  JOIN public.classes c ON c.id = e2.class_id
  JOIN public.trials t ON t.id = c.trial_id
  WHERE t.show_id = 'dededede-0000-0000-0000-000000000010' AND c.name = 'Interior Advanced'
    AND e2.armband::text ~ '^[0-9]+$'
) r
WHERE e.id = r.id;
COMMIT;
