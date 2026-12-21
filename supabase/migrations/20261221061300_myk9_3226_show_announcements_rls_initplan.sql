-- MYK9-3226: clear the auth_rls_initplan advisor warning on show_announcements_select.
--
-- The rule is unchanged from 20260801110000. Only the two claim reads change shape:
-- the JWT call now sits alone inside its own SELECT, and the JSON path is applied
-- outside it. Both shapes read the JWT once per statement, but the advisor only
-- recognises the bare-call shape, so the old one kept the warning on the most-read
-- table in the 50-user test (46 requests).
--
-- Who can read is identical: real accounts, plus a current, server-stamped
-- ringside passcode claim for the row's own show.

DROP POLICY IF EXISTS show_announcements_select ON public.show_announcements;

CREATE POLICY show_announcements_select ON public.show_announcements
  FOR SELECT
  TO authenticated
  -- Announcements are read-only show-participant communication. A current
  -- claim for any validated passcode role (including exhibitor) may read its
  -- own show's announcements; write policies remain account/author-gated.
  USING (
    (SELECT public.is_real_account())
    OR (
      (SELECT public.ringside_claim_generation_current()) IS TRUE
      AND ((SELECT auth.jwt()) -> 'app_metadata' ->> 'kind') = 'ringside_passcode'
      AND nullif(((SELECT auth.jwt()) -> 'app_metadata' ->> 'show_id'), '') = show_announcements.show_id::text
    )
  );
