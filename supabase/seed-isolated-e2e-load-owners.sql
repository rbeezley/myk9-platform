-- Local-only load-dog owners for the isolated Playwright lifecycle (MYK9-3922).
--
-- supabase/seed-load-fixture.sql hands each load dog to load-exhibitor-NN@myk9t.com and falls
-- back to exhibitor@myk9t.com when that person is missing. The fallback gave the demo exhibitor
-- all 1,260 load entries, which no real account has and which pushed My Entries past the route
-- health walk's settle budget. Owners carry the demo address because an AKC entry is refused
-- when the dog's owner has none (MYK9-1010). A profile with no Auth user is enough to own a dog: nothing on
-- the isolated target signs in as a load exhibitor.
--
-- The load rehearsal never runs this file; it provisions real accounts with
-- apps/myk9show/scripts/setup-e2e-test-users.ts.

INSERT INTO public.people (first_name, last_name, email, street_address, city, state, zip_code)
SELECT 'Load', format('Exhibitor %s', o.number), o.email, '101 Demo Lane', 'Demoville', 'KS', '99999'
FROM (
  SELECT
    lpad(ordinal::text, 2, '0') AS number,
    format('load-exhibitor-%s@myk9t.com', lpad(ordinal::text, 2, '0')) AS email
  FROM generate_series(1, 95) AS ordinal
) AS o
WHERE NOT EXISTS (
  SELECT 1 FROM public.people AS person WHERE lower(person.email) = o.email
);
