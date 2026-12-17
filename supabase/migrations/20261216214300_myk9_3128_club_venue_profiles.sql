-- MYK9-3128 (premium PR 4a): club venue profiles. What depends on WHERE a trial is held (the show vet, after-hours
-- vet and hospitals, an emergency line, hotels that take dogs, campgrounds, directions) is saved once per venue on
-- the club, so moving a show to another venue changes what the premium prints. Until now it lived on the club's
-- premium template, which does not change when the trial moves.
--
-- Owner decision 2026-12-16 (thread "Improve the premium using Laura's example", card): "Club venue profiles
-- (new table)". Venues are not otherwise stored, only a name and address on each show, so a profile is matched to a
-- show by its venue name (case and spacing ignored). generate-premium (next step) reads the profile for the show's
-- venue and falls back to the template's own vet and hotels where no profile exists.
--
-- Access mirrors club_premium_templates: the club's secretary, a club admin or a site admin manages its profiles.
-- No foreign key from shows (a profile is looked up by name, never required). Plain REFERENCES clubs, no cascade:
-- the demo reseed's reviewed list of clubs' cascade children is not widened by this table.
-- anon is revoked explicitly (default privileges grant anon full CRUD on new tables, MYK9-93).
--
-- Shared-system change: `supabase db push` needs the owner's typed approval naming this migration.
-- Behavioral test: supabase/tests/myk9_3128_club_venue_profiles_test.sql.
-- Rollback: drop table public.club_venue_profiles;

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TABLE public.club_venue_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  club_id uuid NOT NULL REFERENCES public.clubs (id),
  venue_name text NOT NULL,
  -- The lookup key: the venue name with case and runs of spaces ignored, so "Heartland  Park" matches
  -- "heartland park". Stored, so the unique index and the edge function's lookup agree.
  venue_key text GENERATED ALWAYS AS (lower(regexp_replace(btrim(venue_name), '\s+', ' ', 'g'))) STORED,
  vet_clinic_name text,
  vet_clinic_address text,
  vet_clinic_phone text,
  emergency_line text,
  -- Each list is an array of { name, address, phone }; hospitals and after-hours clinics share one list.
  hospitals jsonb NOT NULL DEFAULT '[]'::jsonb,
  accommodations jsonb NOT NULL DEFAULT '[]'::jsonb,
  campgrounds jsonb NOT NULL DEFAULT '[]'::jsonb,
  directions text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT club_venue_profiles_name_length CHECK (char_length(btrim(venue_name)) BETWEEN 1 AND 200),
  CONSTRAINT club_venue_profiles_text_length CHECK (
    char_length(coalesce(vet_clinic_name, '')) <= 200
    AND char_length(coalesce(vet_clinic_address, '')) <= 400
    AND char_length(coalesce(vet_clinic_phone, '')) <= 60
    AND char_length(coalesce(emergency_line, '')) <= 200
    AND char_length(coalesce(directions, '')) <= 4000
  ),
  CONSTRAINT club_venue_profiles_lists_are_arrays CHECK (
    jsonb_typeof(hospitals) = 'array' AND jsonb_array_length(hospitals) <= 20
    AND jsonb_typeof(accommodations) = 'array' AND jsonb_array_length(accommodations) <= 20
    AND jsonb_typeof(campgrounds) = 'array' AND jsonb_array_length(campgrounds) <= 20
  )
);

CREATE UNIQUE INDEX club_venue_profiles_club_venue_key ON public.club_venue_profiles (club_id, venue_key);

COMMENT ON TABLE public.club_venue_profiles IS
  'MYK9-3128: what a club knows about one venue (vets, hospitals, hotels, campgrounds, directions). The premium reads the profile whose venue_key matches the show''s venue name.';

CREATE TRIGGER club_venue_profiles_updated_at
  BEFORE UPDATE ON public.club_venue_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.club_venue_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_venue_profiles FORCE ROW LEVEL SECURITY;

CREATE POLICY "club members can manage venue profiles"
  ON public.club_venue_profiles FOR ALL
  USING (
    public.is_site_admin()
    OR public.is_trial_secretary(club_id)
    OR public.is_club_admin(club_id)
  )
  WITH CHECK (
    public.is_site_admin()
    OR public.is_trial_secretary(club_id)
    OR public.is_club_admin(club_id)
  );

REVOKE ALL ON public.club_venue_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.club_venue_profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.club_venue_profiles TO service_role;

COMMIT;
