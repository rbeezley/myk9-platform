-- MYK9-2883: merge two records for the same person, phase 1 of 5 (schema and person-column map).
--
-- Plan: docs/plan-merge-duplicate-people.md (MYK9-2560). No behaviour change: nothing writes to
-- these objects yet. Phase 3 (MYK9-2885) adds the merge function, phase 4 (MYK9-2886) the undo.
--
-- 1. people.merged_into_id: the kept record a merged record was folded into. Only the merge and
--    undo functions (SECURITY DEFINER, phases 3-4) may write it; a guard trigger refuses anon and
--    authenticated, the same way private.block_direct_soft_delete_write guards deleted_at.
-- 2. public.person_merges: one row per merge (who, when, why, the preview counts, undo stamp).
-- 3. public.person_merge_moves: one row per changed row (the undo script).
--    Both: explicit grants, REVOKE ALL from anon, RLS with site-admin read only. No client role
--    writes them; the phase-3 SECURITY DEFINER function does.
-- 4. private.person_merge_column_map: every column that names a person, a sign-in or an exhibitor
--    profile, with what a merge does to it ('moves', 'dedupes', 'stays', or 'not_person' for a
--    column whose name only looks like one). The merge reads this map; it is never hand-written
--    into the merge function.
-- 5. private.person_merge_unmapped_columns(): every person column the map does not list, every
--    map row whose column no longer exists, and every 'moves' column that sits in a unique key
--    (primary keys included), which needs a 'dedupes' rule instead. supabase/tests/person_merge_column_map_test.sql fails
--    CI when it returns a row, so a new person column cannot ship without a merge rule. Phase 3's
--    merge refuses to run while it returns a row.
--
-- A "person column" is a column of an ordinary or partitioned table in public that either has a
-- foreign key to public.people, auth.users or public.exhibitor_profiles, or is a uuid / uuid[]
-- column whose name matches the person-name pattern in (5). Partitions are covered by their parent.

BEGIN;

-- ============================================================================
-- 1. people.merged_into_id
-- ============================================================================

ALTER TABLE public.people
  ADD COLUMN merged_into_id uuid REFERENCES public.people (id),
  ADD CONSTRAINT people_merged_into_not_self CHECK (merged_into_id IS NULL OR merged_into_id <> id);

CREATE INDEX people_merged_into_id_idx ON public.people (merged_into_id)
  WHERE merged_into_id IS NOT NULL;

COMMENT ON COLUMN public.people.merged_into_id IS
  'MYK9-2560: set on a merged (soft-deleted) record to the kept record it was folded into. Written only by the person-merge and undo functions.';

CREATE FUNCTION private.block_direct_merged_into_write()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION 'merged_into_id can only be changed by the person merge and undo functions'
      USING ERRCODE = '42501',
            HINT = 'A site admin merges people from the admin person page (MYK9-2560).';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.block_direct_merged_into_write() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_00_block_direct_merged_into_insert
  BEFORE INSERT ON public.people
  FOR EACH ROW
  WHEN (NEW.merged_into_id IS NOT NULL)
  EXECUTE FUNCTION private.block_direct_merged_into_write();

CREATE TRIGGER trg_00_block_direct_merged_into_update
  BEFORE UPDATE OF merged_into_id ON public.people
  FOR EACH ROW
  WHEN (OLD.merged_into_id IS DISTINCT FROM NEW.merged_into_id)
  EXECUTE FUNCTION private.block_direct_merged_into_write();

-- ============================================================================
-- 2. person_merges
-- ============================================================================

CREATE TABLE public.person_merges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kept_person_id uuid NOT NULL REFERENCES public.people (id),
  merged_person_id uuid NOT NULL REFERENCES public.people (id),
  -- No foreign keys to auth.users: the other sign-in is banned, never deleted, and a key would
  -- block the admin delete-user path for an audit row.
  kept_auth_user_id uuid,
  other_auth_user_id uuid,
  merged_by_person_id uuid NOT NULL REFERENCES public.people (id),
  merged_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL,
  preview jsonb NOT NULL DEFAULT '{}'::jsonb,
  undone_at timestamptz,
  undone_by_person_id uuid REFERENCES public.people (id),
  undo_reason text,
  CONSTRAINT person_merges_two_records CHECK (kept_person_id <> merged_person_id),
  CONSTRAINT person_merges_two_sign_ins CHECK (
    kept_auth_user_id IS NULL OR other_auth_user_id IS NULL OR kept_auth_user_id <> other_auth_user_id
  ),
  CONSTRAINT person_merges_reason_check CHECK (char_length(btrim(reason)) BETWEEN 1 AND 1000),
  CONSTRAINT person_merges_undo_reason_check CHECK (undo_reason IS NULL OR char_length(undo_reason) <= 1000),
  CONSTRAINT person_merges_undo_pair CHECK ((undone_at IS NULL) = (undone_by_person_id IS NULL))
);

CREATE INDEX person_merges_kept_idx ON public.person_merges (kept_person_id);
CREATE INDEX person_merges_merged_idx ON public.person_merges (merged_person_id);
-- One live (not undone) merge per merged record.
CREATE UNIQUE INDEX person_merges_one_live_per_merged
  ON public.person_merges (merged_person_id) WHERE undone_at IS NULL;

COMMENT ON TABLE public.person_merges IS
  'MYK9-2560: one row per merge of two people records. Written only by the person-merge and undo functions; site admins read.';

ALTER TABLE public.person_merges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.person_merges FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.person_merges FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.person_merges TO authenticated;
GRANT ALL ON public.person_merges TO service_role;

CREATE POLICY person_merges_site_admin_read
  ON public.person_merges
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_site_admin()));

-- ============================================================================
-- 3. person_merge_moves
-- ============================================================================

CREATE TABLE public.person_merge_moves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merge_id uuid NOT NULL REFERENCES public.person_merges (id),
  seq integer NOT NULL,
  table_name text NOT NULL,
  -- Text, not uuid: some primary keys are text (cart_fulfillments.stripe_checkout_session_id).
  row_id text NOT NULL,
  -- NULL for a whole-row action (a dedupe that retires a row).
  column_name text,
  action text NOT NULL,
  old_value text,
  new_value text,
  -- md5 of the whole row's JSON as the merge left it; undo puts a row back only when it still
  -- matches, so a later edit to the row is detected on every table.
  row_hash text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  undone_at timestamptz,
  undo_result text,
  CONSTRAINT person_merge_moves_seq_key UNIQUE (merge_id, seq),
  CONSTRAINT person_merge_moves_action_check
    CHECK (action IN ('move', 'dedupe', 'fill', 'sign_in')),
  CONSTRAINT person_merge_moves_undo_result_check
    CHECK (undo_result IS NULL OR undo_result IN ('restored', 'left_in_place')),
  CONSTRAINT person_merge_moves_row_hash_check CHECK (row_hash ~ '^[0-9a-f]{32}$')
);

CREATE INDEX person_merge_moves_table_row_idx ON public.person_merge_moves (table_name, row_id);

COMMENT ON TABLE public.person_merge_moves IS
  'MYK9-2560: one row per row a person merge changed: old and new value and the row hash after the merge. Undo replays it backwards. Site admins read.';

ALTER TABLE public.person_merge_moves ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.person_merge_moves FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.person_merge_moves FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.person_merge_moves TO authenticated;
GRANT ALL ON public.person_merge_moves TO service_role;

CREATE POLICY person_merge_moves_site_admin_read
  ON public.person_merge_moves
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_site_admin()));

-- ============================================================================
-- 4. The person-column map
-- ============================================================================

CREATE TABLE private.person_merge_column_map (
  table_name text NOT NULL,
  column_name text NOT NULL,
  -- What the column names.
  refers_to text NOT NULL,
  -- What a merge does with it.
  rule text NOT NULL,
  note text NOT NULL DEFAULT '',
  PRIMARY KEY (table_name, column_name),
  CONSTRAINT person_merge_column_map_refers_to_check
    CHECK (refers_to IN ('person', 'sign_in', 'exhibitor_profile', 'none')),
  CONSTRAINT person_merge_column_map_rule_check
    CHECK (rule IN ('moves', 'dedupes', 'stays', 'not_person')),
  CONSTRAINT person_merge_column_map_not_person_check
    CHECK ((rule = 'not_person') = (refers_to = 'none'))
);

COMMENT ON TABLE private.person_merge_column_map IS
  'MYK9-2560: every public column that names a person, sign-in or exhibitor profile, and what a merge does with it. moves = re-pointed to the kept record; dedupes = re-pointed, but a unique rule can collide and the merge keeps one row (rule in the plan); stays = history or per-record data, not touched; not_person = the name matches the person pattern but the column is something else. supabase/tests/person_merge_column_map_test.sql fails on an unmapped column.';

REVOKE ALL ON private.person_merge_column_map FROM PUBLIC, anon, authenticated;
GRANT ALL ON private.person_merge_column_map TO service_role;

INSERT INTO private.person_merge_column_map (table_name, column_name, refers_to, rule, note) VALUES
  -- Dogs
  ('dogs', 'owner_id', 'person', 'moves', ''),
  ('dogs', 'co_owner_id', 'person', 'moves', ''),
  ('dogs', 'breeder_id', 'person', 'moves', ''),
  ('dogs', 'created_by', 'sign_in', 'stays', 'history'),
  ('dogs', 'deleted_by', 'sign_in', 'stays', 'history'),
  -- Entries, enrollments, carts
  ('entries', 'handler_id', 'person', 'moves', 'armband, scores and payment fields are not touched'),
  ('entries', 'deleted_by', 'sign_in', 'stays', 'history'),
  ('entries', 'refund_decided_by', 'sign_in', 'stays', 'history'),
  ('entries', 'junior_fee_override_by', 'sign_in', 'stays', 'history'),
  ('enrollments', 'handler_id', 'person', 'dedupes', '(show_id, handler_id): keep the kept record''s enrollment, re-point the other''s entries to it'),
  ('waitlist_entries', 'handler_id', 'person', 'moves', ''),
  ('waitlist_entries', 'exhibitor_id', 'exhibitor_profile', 'moves', 'to the kept exhibitor profile'),
  ('waitlist_entries', 'refilled_by_offer_id', 'none', 'not_person', 'a waitlist offer id'),
  ('entry_cart_items', 'handler_id', 'person', 'moves', ''),
  ('entry_carts', 'exhibitor_id', 'exhibitor_profile', 'dedupes', 'to the kept exhibitor profile; one active cart per show and profile, and an active cart on either side blocks the merge, so it never collides'),
  ('cart_fulfillments', 'exhibitor_id', 'exhibitor_profile', 'moves', 'no foreign key; the table is immutable, phase 3 (MYK9-2885) settles how it follows the kept profile'),
  ('cart_fulfillment_lines', 'handler_id', 'person', 'stays', 'immutable fulfillment record of who was entered'),
  ('entry_payment_links', 'created_by', 'sign_in', 'stays', 'history'),
  ('entry_status_history', 'changed_by', 'person', 'stays', 'history'),
  ('entry_form_notes', 'created_by', 'person', 'stays', 'history'),
  ('entry_score_audit', 'actor_person_id', 'person', 'stays', 'history'),
  ('entry_score_audit', 'actor_user_id', 'sign_in', 'stays', 'history'),
  ('entry_score_audit', 'passcode_person_id', 'person', 'stays', 'history'),
  -- Exhibitor profiles and sign-in (handled by the merge's sign-in step, not the generic move)
  ('exhibitor_profiles', 'person_id', 'person', 'stays', 'sign-in step: the profile follows the kept sign-in (plan, Exhibitor profiles)'),
  ('exhibitor_profiles', 'auth_user_id', 'sign_in', 'stays', 'sign-in step: unique per sign-in (plan, Exhibitor profiles)'),
  ('exhibitor_profiles', 'default_handler_id', 'person', 'moves', ''),
  ('people', 'auth_user_id', 'sign_in', 'stays', 'sign-in step: moves to the kept record only when the kept record has none (plan, Sign-in)'),
  ('people', 'merged_into_id', 'person', 'stays', 'set by the merge itself'),
  ('people', 'created_by', 'sign_in', 'stays', 'history'),
  ('people', 'deleted_by', 'sign_in', 'stays', 'history'),
  ('people_private', 'person_id', 'person', 'stays', 'kept record''s contact details win; blank fields are filled (plan, What the admin sees)'),
  -- Roles and access
  ('user_roles', 'user_id', 'person', 'dedupes', '(user_id, role_id, club_id, show_id): keep the active row, else the earliest granted'),
  ('user_roles', 'auth_user_id', 'sign_in', 'moves', 'set to the kept sign-in with user_id'),
  ('user_roles', 'granted_by', 'person', 'stays', 'history'),
  ('permission_audit_log', 'user_id', 'person', 'stays', 'history'),
  ('club_members', 'person_id', 'person', 'dedupes', '(club_id, person_id): keep the kept record''s row'),
  ('club_officers', 'person_id', 'person', 'dedupes', '(club_id, person_id, position): keep the kept record''s row'),
  ('club_committee_members', 'person_id', 'person', 'dedupes', '(club_id, person_id): keep the kept record''s row'),
  ('show_committee_members', 'person_id', 'person', 'dedupes', '(show_id, person_id): keep the kept record''s row'),
  ('show_officials', 'person_id', 'person', 'dedupes', '(show_id, person_id, role): keep the kept record''s row'),
  ('show_officials', 'created_by', 'person', 'stays', 'history'),
  ('volunteers', 'person_id', 'person', 'dedupes', 'one self-offer per (show_id, person_id): keep the kept record''s row'),
  ('secretary_tasks', 'assignee_id', 'person', 'moves', ''),
  ('secretary_tasks', 'created_by', 'person', 'stays', 'history'),
  ('clubs', 'authorized_by', 'person', 'stays', 'history'),
  ('clubs', 'created_by', 'sign_in', 'stays', 'history'),
  ('clubs', 'deleted_by', 'sign_in', 'stays', 'history'),
  ('subscription_entitlement_grants', 'person_id', 'person', 'moves', 'both grants stay; the later end date applies'),
  ('subscription_entitlement_grants', 'granted_by_person_id', 'person', 'stays', 'history'),
  ('subscription_entitlement_grants', 'revoked_by_person_id', 'person', 'stays', 'history'),
  ('subscription_entitlement_grants', 'superseded_by_grant_id', 'none', 'not_person', 'a grant id'),
  -- Judge records
  ('judge_qualifications', 'person_id', 'person', 'moves', ''),
  ('judge_certifications', 'person_id', 'person', 'moves', ''),
  ('judge_assignments', 'person_id', 'person', 'moves', ''),
  ('judge_availability', 'person_id', 'person', 'dedupes', 'one per person: keep the kept record''s row'),
  ('show_passcodes', 'person_id', 'person', 'dedupes', 'one code per judge per show: keep the kept record''s code, retire the other'),
  ('show_judge_supplies', 'person_id', 'person', 'dedupes', '(show_id, person_id, item): keep the kept record''s row'),
  ('class_judge_departures', 'resolved_judge_id', 'person', 'stays', 'history'),
  ('class_judge_departures', 'left_person_id', 'person', 'stays', 'history'),
  ('class_judge_departures', 'notified_person_ids', 'person', 'stays', 'history'),
  ('trial_lunch_orders', 'person_id', 'person', 'dedupes', '(trial_id, person_id): keep the kept record''s order'),
  -- Requests and messages
  ('role_requests', 'person_id', 'person', 'dedupes', 'one pending request per scope: keep the kept record''s'),
  ('role_requests', 'auth_user_id', 'sign_in', 'moves', ''),
  ('role_requests', 'reviewed_by', 'person', 'stays', 'history'),
  ('club_access_requests', 'requester_person_id', 'person', 'dedupes', 'one pending request per club name: keep the kept record''s'),
  ('club_access_requests', 'requester_auth_user_id', 'sign_in', 'moves', ''),
  ('club_access_requests', 'reviewed_by', 'person', 'stays', 'history'),
  ('club_membership_requests', 'person_id', 'person', 'dedupes', 'one pending request per club: keep the kept record''s'),
  ('club_membership_requests', 'auth_user_id', 'sign_in', 'moves', ''),
  ('club_membership_requests', 'reviewed_by', 'person', 'stays', 'history'),
  ('onboarding_requests', 'auth_user_id', 'sign_in', 'dedupes', 'one active request per sign-in: keep the kept sign-in''s'),
  ('show_message_threads', 'participant_id', 'sign_in', 'dedupes', '(show_id, participant_id): move the messages into the kept thread, retire the other'),
  ('show_messages', 'sender_id', 'sign_in', 'moves', ''),
  ('support_tickets', 'owner_id', 'sign_in', 'moves', ''),
  ('support_ticket_messages', 'sender_id', 'sign_in', 'moves', ''),
  ('notifications', 'user_id', 'sign_in', 'moves', ''),
  ('notification_queue', 'user_id', 'person', 'moves', ''),
  ('show_lifecycle_email_jobs', 'recipient_person_id', 'person', 'dedupes', 'one unsent job per show and step: keep the kept record''s'),
  ('show_lifecycle_email_jobs', 'created_by', 'sign_in', 'stays', 'history'),
  ('show_lifecycle_email_jobs', 'updated_by', 'sign_in', 'stays', 'history'),
  ('show_lifecycle_email_attempts', 'attempted_by', 'sign_in', 'stays', 'history'),
  ('show_announcements', 'author_id', 'sign_in', 'stays', 'history'),
  ('show_announcement_reads', 'user_id', 'sign_in', 'dedupes', '(announcement_id, user_id): keep the kept sign-in''s'),
  ('announcement_reads', 'user_id', 'sign_in', 'dedupes', '(announcement_id, user_id): keep the kept sign-in''s'),
  -- Personal data keyed by sign-in
  ('training_journal_entries', 'owner_id', 'sign_in', 'moves', ''),
  ('training_milestones', 'owner_id', 'sign_in', 'moves', ''),
  ('training_goals', 'owner_id', 'sign_in', 'moves', ''),
  ('manual_results', 'owner_id', 'sign_in', 'moves', ''),
  ('pedigree_ancestors', 'owner_id', 'sign_in', 'moves', ''),
  ('ofa_screenings', 'owner_id', 'sign_in', 'moves', ''),
  ('genetic_screenings', 'owner_id', 'sign_in', 'moves', ''),
  ('user_milestones', 'user_id', 'sign_in', 'dedupes', 'primary key (user_id, milestone_key): keep one row per milestone, the earliest achieved, and keep it dismissed if either was'),
  ('dog_favorites', 'user_id', 'sign_in', 'dedupes', '(user_id, show_id, armband): keep the kept sign-in''s'),
  ('calendar_feed_tokens', 'user_id', 'sign_in', 'dedupes', '(user_id, show_id): keep the kept sign-in''s token'),
  ('premium_generation_attempts', 'auth_user_id', 'sign_in', 'moves', 'so quota counts follow the kept sign-in'),
  -- Contact and preferences: the kept record wins; the merged record's rows stay with it
  ('notification_preferences', 'user_id', 'person', 'stays', 'kept record wins'),
  ('notification_preferences', 'auth_user_id', 'sign_in', 'stays', 'kept record wins'),
  ('fcm_tokens', 'user_id', 'person', 'stays', 'kept record wins'),
  ('fcm_tokens', 'auth_user_id', 'sign_in', 'stays', 'kept record wins'),
  ('push_subscriptions', 'user_id', 'sign_in', 'stays', 'kept record wins'),
  ('user_preferences', 'user_id', 'sign_in', 'stays', 'kept record wins'),
  ('user_preferences', 'auth_user_id', 'sign_in', 'stays', 'kept record wins'),
  ('stripe_customers', 'person_id', 'person', 'stays', 'the kept record''s customer stays; saved cards are not carried over'),
  -- Incidents
  ('show_incidents', 'handler_id', 'person', 'moves', ''),
  ('show_incidents', 'judge_id', 'person', 'moves', ''),
  ('show_incidents', 'created_by', 'sign_in', 'stays', 'history'),
  -- History: who acted at the time
  ('activity_log', 'actor_id', 'sign_in', 'stays', 'history'),
  ('analytics_events', 'user_id', 'sign_in', 'stays', 'history'),
  ('chatbot_query_log', 'user_id', 'sign_in', 'stays', 'history'),
  ('chatbot_feedback', 'user_id', 'sign_in', 'stays', 'history'),
  ('rules_query_log', 'user_id', 'sign_in', 'stays', 'history'),
  ('frontend_logs', 'user_id', 'sign_in', 'stays', 'history'),
  ('performance_metrics', 'auth_user_id', 'sign_in', 'stays', 'history'),
  ('operator_page_tests', 'user_id', 'sign_in', 'stays', 'history'),
  ('operator_alerts', 'resolved_by', 'sign_in', 'stays', 'history'),
  ('sms_proximity_sends', 'auth_user_id', 'sign_in', 'stays', 'history'),
  ('sms_opt_in_attempts', 'auth_user_id', 'sign_in', 'stays', 'history'),
  ('show_eve_nudge_log', 'auth_user_id', 'sign_in', 'stays', 'history'),
  ('sync_conflicts', 'resolved_by', 'person', 'stays', 'history'),
  ('result_submissions', 'submitted_by', 'person', 'stays', 'history'),
  ('result_submissions', 'withdrawn_by', 'person', 'stays', 'history'),
  ('show_templates', 'created_by', 'person', 'stays', 'history'),
  ('platform_settings', 'updated_by', 'person', 'stays', 'history'),
  ('platform_settings', 'payouts_require_approval_changed_by', 'person', 'stays', 'history'),
  ('shows', 'deleted_by', 'sign_in', 'stays', 'history'),
  ('trials', 'deleted_by', 'sign_in', 'stays', 'history'),
  ('classes', 'deleted_by', 'sign_in', 'stays', 'history'),
  ('classes', 'judge_signed_off_by', 'sign_in', 'stays', 'history'),
  ('classes', 'results_released_by', 'sign_in', 'stays', 'history'),
  ('classes', 'results_verified_by', 'sign_in', 'stays', 'history'),
  ('trial_checklist_state', 'completed_by', 'sign_in', 'stays', 'history'),
  ('show_visibility_settings', 'updated_by', 'sign_in', 'stays', 'history'),
  ('trial_visibility_overrides', 'updated_by', 'sign_in', 'stays', 'history'),
  ('class_visibility_overrides', 'updated_by', 'sign_in', 'stays', 'history'),
  ('paperwork_prints', 'printed_by', 'sign_in', 'stays', 'history'),
  ('paperwork_prints', 'voided_by', 'sign_in', 'stays', 'history'),
  ('trial_packet_snapshots', 'generated_by', 'sign_in', 'stays', 'history'),
  ('show_payments', 'recorded_by', 'sign_in', 'stays', 'history'),
  ('show_payouts', 'approved_by', 'sign_in', 'stays', 'history'),
  ('refund_requests', 'resolved_by_auth_user_id', 'sign_in', 'stays', 'history'),
  ('refund_request_attempts', 'approved_by_auth_user_id', 'sign_in', 'stays', 'history'),
  ('ringside_containment_audit', 'actor', 'sign_in', 'stays', 'history'),
  ('ringside_refused_scores', 'handled_by', 'sign_in', 'stays', 'history'),
  ('ringside_refused_scores', 'reporter_user_id', 'sign_in', 'stays', 'history'),
  ('ringside_refused_scores', 'reporter_person_id', 'person', 'stays', 'history'),
  -- The merge's own audit
  ('person_merges', 'kept_person_id', 'person', 'stays', 'merge audit'),
  ('person_merges', 'merged_person_id', 'person', 'stays', 'merge audit'),
  ('person_merges', 'kept_auth_user_id', 'sign_in', 'stays', 'merge audit'),
  ('person_merges', 'other_auth_user_id', 'sign_in', 'stays', 'merge audit'),
  ('person_merges', 'merged_by_person_id', 'person', 'stays', 'merge audit'),
  ('person_merges', 'undone_by_person_id', 'person', 'stays', 'merge audit');

-- ============================================================================
-- 5. Unmapped person columns
-- ============================================================================

CREATE FUNCTION private.person_merge_unmapped_columns()
RETURNS TABLE (table_name text, column_name text, problem text)
LANGUAGE sql
STABLE
SET search_path TO ''
AS $$
  WITH live AS (
    -- Columns with a foreign key to a person, a sign-in or an exhibitor profile.
    SELECT t.relname::text AS table_name, a.attname::text AS column_name
    FROM pg_catalog.pg_constraint k
    JOIN pg_catalog.pg_class t ON t.oid = k.conrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey)
    WHERE k.contype = 'f'
      AND k.conparentid = 0
      AND n.nspname = 'public'
      AND NOT t.relispartition
      AND k.confrelid IN ('public.people'::regclass, 'auth.users'::regclass,
                          'public.exhibitor_profiles'::regclass)
    UNION
    -- uuid columns with no key whose name says they hold a person or a sign-in.
    SELECT t.relname::text, a.attname::text
    FROM pg_catalog.pg_attribute a
    JOIN pg_catalog.pg_class t ON t.oid = a.attrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relkind IN ('r', 'p')
      AND NOT t.relispartition
      AND a.attnum > 0
      AND NOT a.attisdropped
      AND a.atttypid IN ('uuid'::regtype, 'uuid[]'::regtype)
      AND (a.attname ~ '(person|people|handler|owner|user|judge|exhibitor|actor|participant|sender|recipient|assignee|author|reviewer|member|steward|secretary|breeder|_by)(_id|_ids)?$'
           OR a.attname ~ '_by_')
  )
  SELECT l.table_name, l.column_name, 'unmapped'::text
  FROM live l
  WHERE NOT EXISTS (
    SELECT 1 FROM private.person_merge_column_map m
    WHERE m.table_name = l.table_name AND m.column_name = l.column_name
  )
  UNION ALL
  -- A column that 'moves' must not be part of a unique key (primary keys included): moving
  -- it could collide with the kept side's row, so it needs a 'dedupes' rule instead.
  SELECT m.table_name, m.column_name, 'moves but is in a unique key: make it dedupes'::text
  FROM private.person_merge_column_map m
  WHERE m.rule = 'moves'
    AND EXISTS (
      SELECT 1
      FROM pg_catalog.pg_index i
      JOIN pg_catalog.pg_class t ON t.oid = i.indrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
      JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
      WHERE n.nspname = 'public'
        AND t.relname = m.table_name
        AND a.attname = m.column_name
        AND i.indisunique
    )
  UNION ALL
  SELECT m.table_name, m.column_name, 'stale: no such person column'::text
  FROM private.person_merge_column_map m
  WHERE NOT EXISTS (
    SELECT 1 FROM live l
    WHERE l.table_name = m.table_name AND l.column_name = m.column_name
  )
  ORDER BY 1, 2;
$$;

COMMENT ON FUNCTION private.person_merge_unmapped_columns() IS
  'MYK9-2560: person columns missing from private.person_merge_column_map, and map rows naming a column that is gone. Empty means every person column has a merge rule.';

REVOKE ALL ON FUNCTION private.person_merge_unmapped_columns() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.person_merge_unmapped_columns() TO service_role;

COMMIT;
