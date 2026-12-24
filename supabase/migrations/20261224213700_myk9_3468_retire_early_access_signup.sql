-- MYK9-3468: retire the database half of the early-access signup.
--
-- The form that wrote to platform_waitlist was removed in MYK9-1141, so nothing in the
-- product inserts here any more. Drop the invite trigger and its function, and take the
-- insert policy and grants away. The stored rows stay, readable by site admins only.

DROP TRIGGER IF EXISTS trg_notify_waitlist_invite ON public.platform_waitlist;
DROP FUNCTION IF EXISTS public.notify_waitlist_invite();

DROP POLICY IF EXISTS anon_can_insert_waitlist ON public.platform_waitlist;
REVOKE INSERT ON TABLE public.platform_waitlist FROM anon, authenticated;
