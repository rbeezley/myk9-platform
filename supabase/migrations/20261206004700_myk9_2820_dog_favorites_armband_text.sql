-- MYK9-2820: let a dog with a suffixed armband (12A) be favorited.
--
-- `dog_favorites.armband` held an integer, so a late entry issued `12A` could not be starred and a
-- watcher got no run-proximity alert for it. The column now holds the armband as issued (text,
-- the same shape as `entries.armband`). Existing integer rows keep their value as text; the
-- unique key (user_id, show_id, armband), RLS and grants are unchanged by a type change.

ALTER TABLE public.dog_favorites
  DROP CONSTRAINT dog_favorites_armband_check;

ALTER TABLE public.dog_favorites
  ALTER COLUMN armband TYPE text USING armband::text;

ALTER TABLE public.dog_favorites
  ADD CONSTRAINT dog_favorites_armband_check
  CHECK (armband = btrim(armband) AND armband <> '');

COMMENT ON COLUMN public.dog_favorites.armband IS
  'Armband as issued (12, 12A), trimmed, otherwise exactly entries.armband text.';
