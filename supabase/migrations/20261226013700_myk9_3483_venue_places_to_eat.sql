-- MYK9-3483: places to eat on a club's venue profile, beside the hotels and campgrounds, so the premium can
-- print them. Same shape and limit as the other contact lists: an array of at most 20 { name, address, phone }.
--
-- The table's existing grants and policy (20261216214300) are table-wide and cover the new column.
--
-- Shared-system change: `supabase db push` needs the owner's typed approval naming this migration. It must be
-- applied BEFORE generate-premium is deployed and before the front end is deployed: both name the column.
-- Behavioral test: supabase/tests/myk9_3128_club_venue_profiles_test.sql (V7).
-- Rollback: alter table public.club_venue_profiles drop column restaurants;

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE public.club_venue_profiles
  ADD COLUMN restaurants jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD CONSTRAINT club_venue_profiles_restaurants_is_array CHECK (
    jsonb_typeof(restaurants) = 'array' AND jsonb_array_length(restaurants) <= 20
  );

COMMENT ON TABLE public.club_venue_profiles IS
  'MYK9-3128: what a club knows about one venue (vets, hospitals, hotels, campgrounds, places to eat, directions). The premium reads the profile whose venue_key matches the show''s venue name.';

COMMIT;
