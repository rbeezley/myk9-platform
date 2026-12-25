-- MYK9-3550: let a device keep its saved people directory instead of downloading it
-- again on every reload, but only when the server confirms both that the caller may
-- still read it and that nothing in it changed.
--
-- One call answers both. NULL: the caller may not read the directory
-- (can_read_dog_directory(), the gate people_select uses). Otherwise a content hash of
-- exactly what the app's directory download returns. A content hash rather than a
-- max(updated_at) stamp: it needs no write-side trigger and cannot miss a change that
-- commits late or leaves updated_at alone.
--
-- SECURITY INVOKER on purpose: the hash covers the rows THIS caller's RLS returns, so
-- it grants no new read and changes whenever what they may see changes.

CREATE OR REPLACE FUNCTION public.people_directory_stamp()
RETURNS text
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT CASE WHEN (SELECT public.can_read_dog_directory()) THEN
    pg_catalog.md5(
      COALESCE((
        SELECT pg_catalog.string_agg(pg_catalog.md5(person::text), '' ORDER BY person.id)
        FROM (
          -- PEOPLE_MAPPER_COLUMNS (services/database/users/peopleColumns.ts)
          SELECT id, first_name, last_name, email, phone, street_address, city, state,
                 zip_code, country, profile_image, judge_affiliation, auth_user_id,
                 status, created_at, updated_at, deleted_at, deleted_by
          FROM public.people
          WHERE deleted_at IS NULL
        ) AS person
      ), '')
      || '|' ||
      COALESCE((
        SELECT pg_catalog.string_agg(pg_catalog.md5(q::text), '' ORDER BY q.id)
        FROM (
          -- JUDGE_QUALIFICATIONS_SELECT (services/database/users/allPeoplePaged.ts)
          SELECT jq.person_id, jq.id, jq.organization, jq.qualification_level,
                 jq.disciplines, jq.judge_number, jq.date_obtained, jq.expiration_date,
                 jq.is_active
          FROM public.judge_qualifications AS jq
          JOIN public.people AS p ON p.id = jq.person_id AND p.deleted_at IS NULL
        ) AS q
      ), '')
    )
  END
$$;

COMMENT ON FUNCTION public.people_directory_stamp() IS
  'MYK9-3550: NULL when the caller may not read the people directory, else a content '
  'hash of the directory as the app downloads it. Its column list mirrors the app; '
  'peopleDirectoryStampColumns.test.ts fails when they drift.';

REVOKE ALL ON FUNCTION public.people_directory_stamp() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.people_directory_stamp() FROM anon;
GRANT EXECUTE ON FUNCTION public.people_directory_stamp() TO authenticated;
