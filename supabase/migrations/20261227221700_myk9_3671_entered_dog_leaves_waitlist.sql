-- MYK9-3671 (with MYK9-3666): a dog that is entered in a class is no longer waiting for it.
--
-- Staff can enter a dog in a full class over the limit, online or on a device with no internet
-- whose entry is sent later. Nothing looked at the waitlist when the entry was created, so the
-- dog's waiting row stayed: it held a place in the line, and an offer made on it would fail on
-- entries_dog_class_unique_idx, because the dog already has an entry in that class.
--
-- One AFTER INSERT trigger removes the row, so every way of creating an entry is covered. It runs
-- as its definer: a club or site admin may create the entry, but waitlist_entries_delete covers
-- only the show's secretaries.
--
-- An entry created as 'pending-payment' is left out. That is a waitlist offer
-- (promote_waitlist_entry_internal): it inserts the entry while its own row still says 'waiting',
-- then marks the row 'offered'. A row already 'offered' is never touched either; it has its own
-- entry and payment link.
--
-- Deploy order: push this before the front end of PR 6054.
-- Behavioral test: supabase/tests/myk9_3671_entered_dog_leaves_waitlist_test.sql.
-- Rollback: DROP TRIGGER trg_entries_leave_waitlist ON public.entries;
--           DROP FUNCTION private.entries_leave_waitlist();

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE FUNCTION private.entries_leave_waitlist()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM public.waitlist_entries w
  WHERE w.class_id = new.class_id
    AND w.dog_id = new.dog_id
    AND w.status = 'waiting';
  RETURN NULL;
END;
$$;

COMMENT ON FUNCTION private.entries_leave_waitlist() IS
  'MYK9-3671: removes the waiting row of a dog that now has an entry in the class.';

REVOKE ALL ON FUNCTION private.entries_leave_waitlist() FROM PUBLIC, anon, authenticated;

-- The status and deleted_at tests are entries_dog_class_unique_idx's: only an entry that would
-- block an offer ends the wait.
CREATE TRIGGER trg_entries_leave_waitlist
  AFTER INSERT ON public.entries
  FOR EACH ROW
  WHEN (new.deleted_at IS NULL
        AND new.entry_status <> ALL (ARRAY['withdrawn'::text, 'scratched'::text, 'pending-payment'::text]))
  EXECUTE FUNCTION private.entries_leave_waitlist();

COMMIT;
