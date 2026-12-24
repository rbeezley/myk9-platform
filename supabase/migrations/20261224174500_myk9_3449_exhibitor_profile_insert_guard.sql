-- MYK9-3449: the exhibitor profile guard covers inserts as well as updates, and a
-- person has one profile.
--
-- restrict_subscription_column_updates() now runs BEFORE INSERT OR UPDATE:
--   * subscription columns stay writable by the service role and site admins only;
--   * a client (PostgREST role) may only create or re-point a profile for its own
--     person record. Server paths (sign-up trigger, person merge) are unaffected.
-- The update rules are unchanged from 20260725210000.

CREATE OR REPLACE FUNCTION public.restrict_subscription_column_updates()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $$
BEGIN
    -- Allow service_role (edge functions, webhooks) and site admins to bypass
    IF (SELECT current_setting('role', true)) = 'service_role' THEN
        RETURN NEW;
    END IF;

    IF (SELECT public.is_site_admin()) THEN
        RETURN NEW;
    END IF;

    -- A client may only tie a profile to its own person record
    IF (SELECT current_setting('role', true)) IN ('anon', 'authenticated') THEN
        IF TG_OP = 'INSERT' OR NEW.person_id IS DISTINCT FROM OLD.person_id THEN
            IF NOT EXISTS (
                SELECT 1 FROM public.people p
                 WHERE p.id = NEW.person_id
                   AND p.auth_user_id = (SELECT auth.uid())
            ) THEN
                RAISE EXCEPTION 'An exhibitor profile can only belong to your own person record'
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
        END IF;
    END IF;

    -- A new profile starts with no subscription
    IF TG_OP = 'INSERT' THEN
        IF COALESCE(NEW.subscription_tier, 'free') <> 'free'
           OR NEW.subscription_expires_at IS NOT NULL
           OR NEW.stripe_customer_id IS NOT NULL
        THEN
            RAISE EXCEPTION 'Subscription columns (subscription_tier, subscription_expires_at, stripe_customer_id) can only be set by the service role or a site admin'
                USING ERRCODE = 'insufficient_privilege';
        END IF;

        RETURN NEW;
    END IF;

    -- Block changes to protected columns
    IF NEW.subscription_tier IS DISTINCT FROM OLD.subscription_tier
       OR NEW.subscription_expires_at IS DISTINCT FROM OLD.subscription_expires_at
       OR NEW.stripe_customer_id IS DISTINCT FROM OLD.stripe_customer_id
    THEN
        RAISE EXCEPTION 'Subscription columns (subscription_tier, subscription_expires_at, stripe_customer_id) can only be modified by the service role or a site admin';
    END IF;

    RETURN NEW;
END;
$$;

-- Trigger-only: no client calls it directly.
REVOKE EXECUTE ON FUNCTION public.restrict_subscription_column_updates() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_restrict_subscription_columns ON public.exhibitor_profiles;

CREATE TRIGGER trg_restrict_subscription_columns
    BEFORE INSERT OR UPDATE ON public.exhibitor_profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.restrict_subscription_column_updates();

-- One profile per person. Live rows checked 2026-12-24: 136 rows, no duplicates.
-- The constraint itself fails the migration if that has changed.
ALTER TABLE public.exhibitor_profiles
    ADD CONSTRAINT exhibitor_profiles_person_id_key UNIQUE (person_id);

-- Covered by the unique index above
DROP INDEX IF EXISTS public.exhibitor_profiles_person_id_idx;
